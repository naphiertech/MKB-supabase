import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { getAllRiders } from '../services/monitoring/monitoringService';
import { getZones } from '../services/geofencing/geofenceService';
import type { Rider, Zone } from '../services/types';
import { useAuth } from '../hooks/useAuth';
import { useHub } from './HubContext';

interface RiderZoneContextType {
  riders: Rider[];
  zones: Zone[];
  isLoading: boolean;
  refreshData: () => Promise<void>;
}

const RiderZoneContext = createContext<RiderZoneContextType | undefined>(undefined);

export const RiderZoneProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { session } = useAuth();
  const sessionId = session?.id ?? null;
  const { isReady: hubReady, workspaceKey } = useHub();
  const [riders, setRiders] = useState<Rider[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const latestRequestRef = useRef(0);

  const fetchData = useCallback(async () => {
    if (!sessionId || !hubReady) return;
    const requestId = ++latestRequestRef.current;
    setIsLoading(true);
    try {
      const [rData, zData] = await Promise.all([getAllRiders({ scope: 'active' }), getZones()]);
      if (requestId !== latestRequestRef.current) return;
      setRiders(rData);
      setZones(zData);
    } catch (err) {
      if (requestId === latestRequestRef.current) {
        console.error('[RiderZoneContext] Error fetching riders and zones:', err);
      }
    } finally {
      if (requestId === latestRequestRef.current) {
        setIsLoading(false);
      }
    }
  }, [hubReady, sessionId]);

  useEffect(() => {
    if (sessionId && hubReady) {
      fetchData();
    } else {
      latestRequestRef.current += 1;
      setRiders([]);
      setZones([]);
      setIsLoading(false);
    }
  }, [sessionId, hubReady, workspaceKey, fetchData]);

  const value = useMemo(() => ({
    riders,
    zones,
    isLoading,
    refreshData: fetchData
  }), [riders, zones, isLoading, fetchData]);

  return (
    <RiderZoneContext.Provider value={value}>
      {children}
    </RiderZoneContext.Provider>
  );
};

export const useRiderZone = () => {
  const context = useContext(RiderZoneContext);
  if (!context) {
    throw new Error('useRiderZone must be used within a RiderZoneProvider');
  }
  return context;
};
