// ============================================================
// POST /api/leads — the store website's callback form lands here.
//
// Public on purpose (shoppers aren't logged in), so it is guarded by:
//   - an allow-list of websites (LEADS_ALLOWED_ORIGINS)
//   - a per-visitor rate limit
//   - a hidden "website" field that only bots fill in
//   - strict parsing: unknown fields are dropped
// It never returns anything about existing customers.
// ============================================================
import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { parseWebLead } from '@/lib/gem/lead-input';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';

const MAX_BODY = 10_000;
const LIMIT = { limit: 10, windowMs: 10 * 60_000 };

function allowedOrigin(request: Request): string | null {
  const origin = request.headers.get('origin');
  const list = (process.env.LEADS_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean);
  return origin && list.includes(origin) ? origin : null;
}

function cors(origin: string): HeadersInit {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export async function OPTIONS(request: Request) {
  const origin = allowedOrigin(request);
  return new Response(null, origin ? { status: 204, headers: cors(origin) } : { status: 403 });
}

export async function POST(request: Request) {
  const origin = allowedOrigin(request);
  if (!origin) return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  const reply = (body: object, status = 200) =>
    NextResponse.json(body, { status, headers: cors(origin) });

  const accountId = process.env.LEADS_ACCOUNT_ID;
  if (!accountId) {
    console.error('[api/leads] LEADS_ACCOUNT_ID is not set');
    return reply({ error: 'The form is not set up yet' }, 503);
  }

  if (!checkRateLimit(`leads:${getClientIp(request)}`, LIMIT).success) {
    return reply({ error: 'Too many tries. Please wait a few minutes or message us on WhatsApp.' }, 429);
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY) return reply({ error: 'Too long' }, 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    body = null;
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return reply({ error: 'Invalid request' }, 400);
  }
  const fields = body as Record<string, unknown>;

  // A bot filled the hidden field. Say thanks and save nothing.
  if (fields.website) return reply({ ok: true });

  const parsed = parseWebLead(fields);
  if (!parsed.ok) {
    const error =
      parsed.field === 'phone'
        ? 'Enter a 10-digit mobile number, or start with + and your country code.'
        : 'Tick the box so we may contact you.';
    return reply({ error, field: parsed.field }, 400);
  }

  const { error } = await supabaseAdmin().rpc('create_web_lead', {
    p_account: accountId,
    p: parsed.lead,
  });
  if (error) {
    // No phone number in the log.
    console.error('[api/leads] could not save lead:', error.code, error.message);
    return reply({ error: "That didn't save. Please try again or message us on WhatsApp." }, 500);
  }
  return reply({ ok: true });
}
