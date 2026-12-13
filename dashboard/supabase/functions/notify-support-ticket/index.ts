import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (request.method !== 'POST') {
    return json({ ok: false, error: 'Method not allowed.' }, 405);
  }

  const authorization = request.headers.get('Authorization');
  const accessToken = authorization?.replace(/^Bearer\s+/i, '').trim();
  if (!accessToken) {
    return json({ ok: false, error: 'Authentication is required.' }, 401);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !anonKey) {
    return json({ ok: false, error: 'Server configuration is incomplete.' }, 500);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: callerAuth, error: callerAuthError } = await userClient.auth.getUser(accessToken);
  if (callerAuthError || !callerAuth.user) {
    return json({ ok: false, error: 'Invalid or expired authentication token.' }, 401);
  }

  let body: {
    ticketId?: unknown;
    ticket?: { id?: unknown };
  };

  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'Invalid JSON payload.' }, 400);
  }

  const rawTicketId = typeof body.ticketId === 'string'
    ? body.ticketId
    : typeof body.ticket?.id === 'string'
      ? body.ticket.id
      : null;

  if (!rawTicketId || !UUID_REGEX.test(rawTicketId)) {
    return json({ ok: false, error: 'A valid ticket ID is required.' }, 400);
  }

  const { data: ticket, error: ticketError } = await userClient
    .from('support_tickets')
    .select('id, ticket_number, subject, category, description, creator:users!support_tickets_created_by_fkey(full_name, email, role)')
    .eq('id', rawTicketId)
    .single();

  if (ticketError || !ticket) {
    return json({ ok: false, error: 'Ticket not found or unauthorized.' }, 404);
  }

  const developerEmail = Deno.env.get('DEVELOPER_EMAIL')?.trim();
  const resendApiKey = Deno.env.get('RESEND_API_KEY')?.trim();

  const creator = Array.isArray(ticket.creator) ? ticket.creator[0] : ticket.creator;
  const senderName = creator?.full_name || 'System User';
  const senderEmail = creator?.email || 'N/A';
  const senderRole = creator?.role || 'N/A';
  const ticketNum = ticket.ticket_number || 'N/A';
  const category = ticket.category || 'technical_issue';

  if (!developerEmail) {
    console.warn(`[SupportTicket] DEVELOPER_EMAIL not configured; skipping alert for ${ticketNum}.`);
    return json({
      ok: true,
      delivered: false,
      reason: 'DEVELOPER_EMAIL_NOT_CONFIGURED',
      ticketNumber: ticketNum,
    });
  }

  if (!resendApiKey) {
    console.warn(`[SupportTicket] RESEND_API_KEY not configured; skipping alert for ${ticketNum}.`);
    return json({
      ok: true,
      delivered: false,
      reason: 'RESEND_API_KEY_NOT_CONFIGURED',
      ticketNumber: ticketNum,
    });
  }

  const cleanSubject = String(ticket.subject || '').replace(/[\r\n]+/g, ' ').trim();
  const emailSubject = `[MKB Bug / Support] ${ticketNum} (${category}): ${cleanSubject}`;
  const emailHtml = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
      <h2 style="color: #b85a00; margin-top: 0;">MKB Support Ticket Alert</h2>
      <p style="font-size: 14px; color: #475569;">A new system issue was reported and routed to engineering.</p>
      
      <div style="background-color: #f8fafc; border-left: 4px solid #b85a00; padding: 12px 16px; margin: 16px 0;">
        <p style="margin: 4px 0; font-size: 13px;"><strong>Ticket Number:</strong> ${escapeHtml(ticketNum)}</p>
        <p style="margin: 4px 0; font-size: 13px;"><strong>Category:</strong> ${escapeHtml(category)}</p>
        <p style="margin: 4px 0; font-size: 13px;"><strong>Subject:</strong> ${escapeHtml(cleanSubject)}</p>
        <p style="margin: 4px 0; font-size: 13px;"><strong>Reported By:</strong> ${escapeHtml(senderName)} (${escapeHtml(senderEmail)}) - <em>${escapeHtml(senderRole)}</em></p>
      </div>

      <div style="margin-top: 16px;">
        <h4 style="color: #1e293b; margin-bottom: 8px;">Description:</h4>
        <pre style="background: #f1f5f9; padding: 12px; border-radius: 6px; font-size: 13px; color: #334155; white-space: pre-wrap; font-family: monospace;">${escapeHtml(ticket.description)}</pre>
      </div>

      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0 16px 0;" />
      <p style="font-size: 11px; color: #94a3b8; margin: 0;">
        MKB Systems Operational Telemetry & Support Desk &bull; Lead Systems Developer: Naphier
      </p>
    </div>
  `;

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: 'MKB System Alert <onboarding@resend.dev>',
        to: [developerEmail],
        subject: emailSubject,
        html: emailHtml,
      }),
    });
    if (!res.ok) {
      console.error(`[SupportTicket] Resend API error (${res.status}) for ${ticketNum}.`);
    }

    return json({
      ok: res.ok,
      delivered: res.ok,
      provider: 'resend',
      ticketNumber: ticketNum,
    });
  } catch (err: unknown) {
    console.error('[SupportTicket] Resend dispatch error:', err);
    return json({ ok: false, error: 'Email dispatch failed.' }, 500);
  }
});
