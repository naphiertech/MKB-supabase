import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

const TURNSTILE_TEST_SECRET = '1x0000000000000000000000000000000AA';

let supabaseInstance: ReturnType<typeof createClient> | null = null;
function getSupabase() {
  if (!supabaseInstance) {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
    if (!supabaseUrl || !supabaseAnonKey) {
      throw new Error('Supabase URL and Anon Key must be configured.');
    }
    supabaseInstance = createClient(supabaseUrl, supabaseAnonKey);
  }
  return supabaseInstance;
}

export async function POST(request: Request) {
  try {
    const isProduction = process.env.NODE_ENV === 'production';
    const configuredSecret = process.env.TURNSTILE_SECRET_KEY?.trim() || '';

    if (isProduction && !configuredSecret) {
      console.error('[Reviews API] TURNSTILE_SECRET_KEY is not configured in production.');
      return NextResponse.json(
        { error: 'Review verification is temporarily unavailable.' },
        { status: 503 }
      );
    }

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const roleTitle =
      typeof body.role_title === 'string' && body.role_title.trim().length > 0
        ? body.role_title.trim()
        : null;
    const comment = typeof body.comment === 'string' ? body.comment.trim() : '';
    const ratingValue = typeof body.rating === 'number' ? body.rating : Number(body.rating);
    const turnstileToken = typeof body.turnstileToken === 'string' ? body.turnstileToken.trim() : '';

    if (name.length < 2 || name.length > 120) {
      return NextResponse.json(
        { error: 'Name must be between 2 and 120 characters.' },
        { status: 400 }
      );
    }
    if (roleTitle && roleTitle.length > 120) {
      return NextResponse.json(
        { error: 'Role or hub label must be 120 characters or fewer.' },
        { status: 400 }
      );
    }
    if (!Number.isInteger(ratingValue) || ratingValue < 1 || ratingValue > 5) {
      return NextResponse.json(
        { error: 'Rating must be a whole number from 1 to 5.' },
        { status: 400 }
      );
    }
    if (comment.length < 10 || comment.length > 2000) {
      return NextResponse.json(
        { error: 'Review comment must be between 10 and 2000 characters.' },
        { status: 400 }
      );
    }
    if (!turnstileToken || turnstileToken.length > 4096) {
      return NextResponse.json(
        { error: 'Captcha verification is required.' },
        { status: 400 }
      );
    }

    // Allow Cloudflare's test secret only outside production builds.
    const effectiveSecret = isProduction
      ? configuredSecret
      : configuredSecret || TURNSTILE_TEST_SECRET;

    const verificationUrl = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
    const response = await fetch(verificationUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        secret: effectiveSecret,
        response: turnstileToken,
      }).toString(),
    });

    const verificationResult = (await response.json()) as { success?: boolean; ['error-codes']?: unknown };
    if (!verificationResult.success) {
      console.warn('[Turnstile] Verification failed:', verificationResult['error-codes'] || 'unknown');
      return NextResponse.json(
        { error: 'Captcha validation failed. Please try again.' },
        { status: 400 }
      );
    }

    // Insert reviews into Supabase
    const { error } = await (getSupabase()
      .from('reviews') as any)
      .insert({
        name,
        role_title: roleTitle,
        rating: ratingValue,
        comment,
        status: 'pending', // Forced to pending moderation
      });

    if (error) {
      console.error('[Reviews API] Supabase insert error:', error);
      return NextResponse.json(
        { error: 'Failed to submit review. Please try again.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error('[Reviews API] POST server error:', err);
    return NextResponse.json(
      { error: 'An unexpected server error occurred.' },
      { status: 500 }
    );
  }
}

export async function GET() {
  try {
    const { data, error } = await (getSupabase()
      .from('reviews') as any)
      .select('id, name, role_title, rating, comment, created_at')
      .eq('status', 'approved')
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      console.error('[Reviews API] Fetch error:', error);
      return NextResponse.json(
        { error: 'Failed to load reviews.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, data });
  } catch (err: any) {
    console.error('[Reviews API] GET server error:', err);
    return NextResponse.json(
      { error: 'An unexpected server error occurred.' },
      { status: 500 }
    );
  }
}
