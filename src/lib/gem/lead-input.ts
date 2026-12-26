import { parseInternationalPhone } from '@/lib/whatsapp/phone-utils';
import { BUDGETS, LEAD_SOURCES, STONES, type Option } from './options';

/**
 * Turn whatever a customer in India types into digits with a country code.
 *   98123 45210 / 098123 45210 / 91 98123 45210 / +91 98123 45210
 *     → 919812345210
 * Numbers from other countries need their + prefix. Returns null if unusable.
 */
export function parseIndianPhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const compact = raw.trim().replace(/[\s().-]/g, '');
  if (compact.startsWith('+')) {
    const digits = parseInternationalPhone(compact);
    if (digits?.startsWith('91') && !/^91[6-9]\d{9}$/.test(digits)) return null;
    return digits;
  }
  const local = compact.match(/^(?:0|91|0091)?([6-9]\d{9})$/);
  return local ? `91${local[1]}` : null;
}

const ATTRIBUTION_KEYS = [
  'entry_point', 'landing_page', 'page_url', 'product_ref',
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term',
  'gclid', 'fbclid', 'fbc', 'fbp',
] as const;

function text(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  return value.trim().slice(0, max) || undefined;
}

function known(options: Option[], value: unknown): string | undefined {
  return options.find((o) => o.id === value)?.id;
}

export type WebLead =
  | { ok: true; lead: Record<string, unknown> }
  | { ok: false; field: 'phone' | 'consent' };

/** Keep only fields we know, trimmed to sane lengths. */
export function parseWebLead(body: Record<string, unknown>, now = new Date()): WebLead {
  const phone = parseIndianPhone(body.phone);
  if (!phone) return { ok: false, field: 'phone' };
  if (body.consent !== true) return { ok: false, field: 'consent' };

  const attribution: Record<string, string> = { consent_at: now.toISOString() };
  for (const key of ATTRIBUTION_KEYS) {
    const value = text(body[key], 500);
    if (value) attribution[key] = value;
  }
  attribution.entry_point ??= 'callback_form';

  return {
    ok: true,
    lead: {
      phone,
      name: text(body.name, 120),
      email: text(body.email, 200),
      stone_interest: known(STONES, body.stone),
      budget_band: known(BUDGETS, body.budget),
      message: text(body.message, 1000),
      lead_source: known(LEAD_SOURCES, body.source) ?? 'website',
      attribution,
    },
  };
}
