package com.mkbcorp.ridertrack;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Log;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.UUID;

public class RiderForegroundService extends Service implements LocationListener {
    private static final String TAG = "RiderForegroundService";
    private static final String CHANNEL_ID = "mkb_foreground_tracking";
    private static final int NOTIFICATION_ID = 9901;
    private static final String OFFLINE_PREFS = "mkb_offline_gps_buffer";
    private static final String OFFLINE_QUEUE_KEY = "queued_breadcrumbs";
    private static final int MAX_OFFLINE_BUFFER = 200;

    public static final String ACTION_STOP = "STOP";
    public static final String ACTION_UPDATE_TOKEN = "UPDATE_TOKEN";

    private static final int POST_OK = 1;
    private static final int POST_TRANSIENT_FAILURE = 0;
    private static final int POST_AUTH_ERROR = -1;

    private static volatile boolean sIsRunning = false;
    private final Object bufferLock = new Object();

    private LocationManager locationManager;
    private PowerManager.WakeLock wakeLock;

    private String riderId = null;
    private String hubName = "Assigned Hub";
    private String supabaseUrl = null;
    private String supabaseAnonKey = null;
    private String authToken = null;
    private volatile boolean authExpired = false;

    public static boolean isRunning() {
        return sIsRunning;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
    }

    @SuppressLint("WakelockTimeout")
    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null && (riderId == null || riderId.trim().isEmpty())) {
            stopTracking();
            stopSelf();
            return START_NOT_STICKY;
        }

        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopTracking();
            stopSelf();
            return START_NOT_STICKY;
        }

        if (intent != null && ACTION_UPDATE_TOKEN.equals(intent.getAction())) {
            String freshToken = intent.getStringExtra("authToken");
            if (freshToken != null && !freshToken.trim().isEmpty()) {
                this.authToken = freshToken;
                this.authExpired = false;
                if (sIsRunning && riderId != null && supabaseUrl != null) {
                    new Thread(() -> {
                        flushOfflineBuffer();
                        if (!authExpired) {
                            updateNotification("Active duty · GPS synced");
                        }
                    }).start();
                }
            }
            return START_NOT_STICKY;
        }

        if (intent != null) {
            String nextRiderId = intent.getStringExtra("riderId");
            if (nextRiderId != null && !nextRiderId.trim().isEmpty()) {
                riderId = nextRiderId;
            }
            String customHub = intent.getStringExtra("hubName");
            if (customHub != null && !customHub.trim().isEmpty()) {
                hubName = customHub;
            }
            String nextUrl = intent.getStringExtra("supabaseUrl");
            if (nextUrl != null && !nextUrl.trim().isEmpty()) {
                supabaseUrl = nextUrl;
            }
            String nextAnonKey = intent.getStringExtra("supabaseAnonKey");
            if (nextAnonKey != null && !nextAnonKey.trim().isEmpty()) {
                supabaseAnonKey = nextAnonKey;
            }
            String nextAuthToken = intent.getStringExtra("authToken");
            if (nextAuthToken != null && !nextAuthToken.trim().isEmpty()) {
                authToken = nextAuthToken;
                authExpired = false;
            }
        }

        if (riderId == null || riderId.trim().isEmpty()) {
            stopTracking();
            stopSelf();
            return START_NOT_STICKY;
        }

        Notification notification = buildNotification("Realtime GPS tracking is active for " + hubName);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }

        // Release any prior WakeLock before acquiring to prevent overlapping 12h locks
        if (wakeLock != null && wakeLock.isHeld()) {
            try {
                wakeLock.release();
            } catch (Exception ignored) {}
        }

        // Acquire WakeLock to keep CPU executing when screen is locked
        try {
            PowerManager powerManager = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (powerManager != null) {
                wakeLock = powerManager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MKB:RiderLocationWakeLock");
                wakeLock.acquire(12 * 60 * 60 * 1000L); // 12 hours max
            }
        } catch (Exception e) {
            Log.w(TAG, "Failed to acquire partial wake lock:", e);
        }

        startLocationTracking();
        sIsRunning = true;

        return START_NOT_STICKY;
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "Active Shift Location Tracking",
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Ongoing location synchronization during active rider duty shifts.");
            channel.setShowBadge(false);
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    private Notification buildNotification(String text) {
        Intent notificationIntent = new Intent(this, MainActivity.class);
        notificationIntent.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pendingIntent = PendingIntent.getActivity(
                this,
                0,
                notificationIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0)
        );

        int smallIcon = android.R.drawable.ic_menu_mylocation;
        try {
            int appIconRes = getResources().getIdentifier("ic_stat_icon", "drawable", getPackageName());
            if (appIconRes != 0) {
                smallIcon = appIconRes;
            }
        } catch (Exception ignored) {}

        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle("MKB RiderTrack · On Active Duty")
                .setContentText(text)
                .setSmallIcon(smallIcon)
                .setColor(0xFFB85A00)
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setContentIntent(pendingIntent)
                .build();
    }

    private void updateNotification(String text) {
        try {
            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null && sIsRunning) {
                manager.notify(NOTIFICATION_ID, buildNotification(text));
            }
        } catch (Exception e) {
            Log.w(TAG, "Failed to update notification text:", e);
        }
    }

    private void startLocationTracking() {
        locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        if (locationManager == null) return;

        boolean fineGranted = ContextCompat.checkSelfPermission(this, android.Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        boolean coarseGranted = ContextCompat.checkSelfPermission(this, android.Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;

        if (!fineGranted && !coarseGranted) {
            Log.e(TAG, "Location permissions not granted for background tracking.");
            return;
        }

        try {
            locationManager.removeUpdates(this);
            if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 15000L, 5f, this);
            }
            if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                locationManager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 15000L, 5f, this);
            }
        } catch (SecurityException se) {
            Log.e(TAG, "SecurityException requesting location updates:", se);
        } catch (Exception e) {
            Log.e(TAG, "Exception requesting location updates:", e);
        }
    }

    private void stopTracking() {
        sIsRunning = false;
        if (locationManager != null) {
            try {
                locationManager.removeUpdates(this);
            } catch (Exception ignored) {}
        }
        if (wakeLock != null && wakeLock.isHeld()) {
            try {
                wakeLock.release();
            } catch (Exception ignored) {}
        }
        stopForeground(true);
    }

    @Override
    public void onDestroy() {
        stopTracking();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onLocationChanged(Location location) {
        if (location == null) return;

        boolean isMock = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            isMock = location.isMock();
        } else {
            isMock = location.isFromMockProvider();
        }

        if (isMock) {
            Log.w(TAG, "Mock / spoofed location detected: " + location.getLatitude() + ", " + location.getLongitude());
            ForegroundTrackingPlugin.onMockLocationDetected(location.getLatitude(), location.getLongitude());
            updateNotification("Active duty · Fake GPS detected (blocked)");
            if (riderId != null && supabaseUrl != null && (authToken != null || supabaseAnonKey != null)) {
                final double mockLat = location.getLatitude();
                final double mockLng = location.getLongitude();
                new Thread(() -> reportMockLocationToSupabase(mockLat, mockLng)).start();
            }
            return;
        }

        final double lat = location.getLatitude();
        final double lng = location.getLongitude();
        final float accuracy = location.getAccuracy();
        final long time = location.getTime();

        SimpleDateFormat timeFormat = new SimpleDateFormat("HH:mm:ss", Locale.US);
        String formattedTime = timeFormat.format(new Date(time));
        updateNotification("Active duty · GPS synced at " + formattedTime);

        // Notify Capacitor Plugin listener
        ForegroundTrackingPlugin.onLocation(lat, lng, accuracy, time);

        // Post breadcrumb to Supabase (or queue offline for automatic replay when signal returns)
        if (riderId != null && supabaseUrl != null && (authToken != null || supabaseAnonKey != null)) {
            new Thread(() -> syncOrQueueLocation(lat, lng, formattedTime)).start();
        }
    }

    private void reportMockLocationToSupabase(double lat, double lng) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(supabaseUrl.replaceAll("/+$", "") + "/rest/v1/activity_logs");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("Prefer", "return=minimal");

            String key = (authToken != null && !authToken.isEmpty()) ? authToken : supabaseAnonKey;
            conn.setRequestProperty("apikey", supabaseAnonKey != null ? supabaseAnonKey : key);
            conn.setRequestProperty("Authorization", "Bearer " + key);

            conn.setDoOutput(true);
            conn.setConnectTimeout(6000);
            conn.setReadTimeout(6000);

            JSONObject payload = new JSONObject();
            if (riderId != null) {
                payload.put("rider_id", riderId);
            }
            payload.put("event_type", "spoofed_location_attempt");
            payload.put("description", "Mock / spoofed location detected by hardware GPS sensor");
            JSONObject meta = new JSONObject();
            meta.put("latitude", lat);
            meta.put("longitude", lng);
            meta.put("source", "android_is_mock");
            payload.put("metadata", meta);

            byte[] outputBytes = payload.toString().getBytes(StandardCharsets.UTF_8);
            conn.setFixedLengthStreamingMode(outputBytes.length);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(outputBytes);
            }
            int code = conn.getResponseCode();
            Log.d(TAG, "Reported spoofed location attempt to Supabase, response: " + code);
        } catch (Exception e) {
            Log.w(TAG, "Failed to report spoofed location to Supabase:", e);
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private void syncOrQueueLocation(double lat, double lng, String formattedTime) {
        SimpleDateFormat isoFormat = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        isoFormat.setTimeZone(TimeZone.getTimeZone("UTC"));
        String isoTimestamp = isoFormat.format(new Date());

        JSONObject payload = new JSONObject();
        try {
            payload.put("id", UUID.randomUUID().toString());
            payload.put("rider_id", riderId);
            payload.put("lat", lat);
            payload.put("lng", lng);
            payload.put("status", "active");
            payload.put("recorded_at", isoTimestamp);
        } catch (Exception e) {
            Log.w(TAG, "Failed to construct GPS payload:", e);
            return;
        }

        if (authExpired) {
            int queued = enqueueOfflineBreadcrumb(payload);
            updateNotification("Active duty · Session refresh required (" + queued + " GPS queued)");
            return;
        }

        int postStatus = postLocationPayload(payload);
        if (postStatus == POST_OK) {
            flushOfflineBuffer();
            updateNotification("Active duty · GPS synced at " + formattedTime);
        } else if (postStatus == POST_AUTH_ERROR) {
            int queued = enqueueOfflineBreadcrumb(payload);
            updateNotification("Active duty · Session refresh required (" + queued + " GPS queued)");
        } else {
            int queued = enqueueOfflineBreadcrumb(payload);
            updateNotification("Active duty · Offline (" + queued + " GPS queued)");
        }
    }

    private int enqueueOfflineBreadcrumb(JSONObject payload) {
        synchronized (bufferLock) {
            try {
                SharedPreferences prefs = getSharedPreferences(OFFLINE_PREFS, MODE_PRIVATE);
                JSONArray queue = new JSONArray(prefs.getString(OFFLINE_QUEUE_KEY, "[]"));
                queue.put(payload);
                while (queue.length() > MAX_OFFLINE_BUFFER) {
                    JSONArray trimmed = new JSONArray();
                    for (int i = 1; i < queue.length(); i++) {
                        trimmed.put(queue.get(i));
                    }
                    queue = trimmed;
                }
                prefs.edit().putString(OFFLINE_QUEUE_KEY, queue.toString()).apply();
                return queue.length();
            } catch (Exception e) {
                Log.w(TAG, "Failed to queue offline breadcrumb:", e);
                return 0;
            }
        }
    }

    private void flushOfflineBuffer() {
        synchronized (bufferLock) {
            try {
                SharedPreferences prefs = getSharedPreferences(OFFLINE_PREFS, MODE_PRIVATE);
                JSONArray queue = new JSONArray(prefs.getString(OFFLINE_QUEUE_KEY, "[]"));
                if (queue.length() == 0) return;

                JSONArray remaining = new JSONArray();
                boolean stopFlush = false;
                for (int i = 0; i < queue.length(); i++) {
                    JSONObject item = queue.optJSONObject(i);
                    if (item == null) continue;
                    if (stopFlush) {
                        remaining.put(item);
                        continue;
                    }
                    int status = postLocationPayload(item);
                    if (status != POST_OK) {
                        stopFlush = true;
                        remaining.put(item);
                    }
                }
                prefs.edit().putString(OFFLINE_QUEUE_KEY, remaining.toString()).apply();
                Log.d(TAG, "Flushed offline GPS buffer; remaining=" + remaining.length());
            } catch (Exception e) {
                Log.w(TAG, "Failed flushing offline GPS buffer:", e);
            }
        }
    }

    private int postLocationPayload(JSONObject payload) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(supabaseUrl.replaceAll("/$", "") + "/rest/v1/rider_locations");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("Prefer", "return=minimal");

            String key = (authToken != null && !authToken.isEmpty()) ? authToken : supabaseAnonKey;
            conn.setRequestProperty("apikey", supabaseAnonKey != null ? supabaseAnonKey : key);
            conn.setRequestProperty("Authorization", "Bearer " + key);

            conn.setDoOutput(true);
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(10000);

            byte[] outputBytes = payload.toString().getBytes(StandardCharsets.UTF_8);
            conn.setFixedLengthStreamingMode(outputBytes.length);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(outputBytes);
            }

            int responseCode = conn.getResponseCode();
            if (responseCode >= 200 && responseCode < 300) {
                Log.d(TAG, "Background GPS breadcrumb posted to Supabase successfully: " + responseCode);
                return POST_OK;
            }
            if (responseCode == 409) {
                // Already synced (idempotent duplicate UUID)
                return POST_OK;
            }
            if (responseCode == 401 || responseCode == 403) {
                authExpired = true;
                Log.w(TAG, "Supabase rejected breadcrumb auth (" + responseCode + "); waiting for token refresh.");
                return POST_AUTH_ERROR;
            }
            Log.w(TAG, "Supabase breadcrumb post returned code: " + responseCode);
            return POST_TRANSIENT_FAILURE;
        } catch (Exception e) {
            Log.w(TAG, "Failed to send background GPS breadcrumb to Supabase:", e);
            return POST_TRANSIENT_FAILURE;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    @Override
    public void onStatusChanged(String provider, int status, Bundle extras) {}

    @Override
    public void onProviderEnabled(String provider) {}

    @Override
    public void onProviderDisabled(String provider) {}
}
