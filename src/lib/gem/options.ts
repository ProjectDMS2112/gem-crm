// The choices agents pick from. Change the wording here; keep the ids,
// because the database stores them.

export interface Option {
  id: string;
  label: string;
}

export const STONES: Option[] = [
  { id: 'neelam', label: 'Neelam (Blue sapphire)' },
  { id: 'pukhraj', label: 'Pukhraj (Yellow sapphire)' },
  { id: 'panna', label: 'Panna (Emerald)' },
  { id: 'manik', label: 'Manik (Ruby)' },
  { id: 'moti', label: 'Moti (Pearl)' },
  { id: 'moonga', label: 'Moonga (Red coral)' },
  { id: 'heera', label: 'Heera (Diamond)' },
  { id: 'gomed', label: 'Gomed (Hessonite)' },
  { id: 'lehsunia', label: "Lehsunia (Cat's eye)" },
  { id: 'not_sure', label: 'Not sure yet' },
];

// Keep in step with deals_budget_band_known in migration 071.
export const BUDGETS: Option[] = [
  { id: 'under_20k', label: 'Under ₹20,000' },
  { id: '20k_35k', label: '₹20,000 to ₹35,000' },
  { id: '35k_60k', label: '₹35,000 to ₹60,000' },
  { id: '60k_1l', label: '₹60,000 to ₹1 lakh' },
  { id: 'over_1l', label: 'Above ₹1 lakh' },
];

export const SCORES: Option[] = [
  { id: '0', label: '0 · Junk' },
  { id: '1', label: '1 · Just browsing' },
  { id: '2', label: '2 · Named a stone' },
  { id: '3', label: '3 · Stone, weight and budget' },
  { id: '4', label: '4 · Hot, has a date' },
  { id: '5', label: '5 · Ready to pay' },
];

export const REC_SOURCES: Option[] = [
  { id: 'own_astrologer', label: 'Their own astrologer' },
  { id: 'our_consultation', label: 'Our consultation' },
  { id: 'self', label: 'Read about it' },
  { id: 'gift', label: 'Buying a gift' },
  { id: 'exploring', label: 'Just exploring' },
];

export const LEAD_SOURCES: Option[] = [
  { id: 'website', label: 'Website form' },
  { id: 'consultation', label: 'Consultation booking' },
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'instagram', label: 'Instagram or Facebook' },
  { id: 'google', label: 'Google' },
  { id: 'phone_call', label: 'They called us' },
  { id: 'referral', label: 'Referral' },
  { id: 'other', label: 'Other' },
];

export const LOST_REASONS: Option[] = [
  { id: 'price', label: 'Price too high' },
  { id: 'trust', label: "Didn't trust the certificate or us" },
  { id: 'bought_elsewhere', label: 'Bought elsewhere' },
  { id: 'wants_cod', label: 'Wanted cash on delivery' },
  { id: 'no_stock', label: "We didn't have the stone" },
  { id: 'not_now', label: 'Not buying now' },
  { id: 'free_advice', label: 'Only wanted free advice' },
  { id: 'unreachable', label: 'Unreachable after 3 tries' },
  { id: 'wrong_number', label: 'Wrong number' },
];

export type ActivityKind =
  | 'spoke'
  | 'whatsapp'
  | 'no_answer'
  | 'busy'
  | 'wrong_number'
  | 'consultation_booked'
  | 'stones_shown'
  | 'payment_link_sent'
  | 'won'
  | 'lost'
  | 'note'
  | 'reopen';

export const ACTIVITIES: { id: ActivityKind; label: string }[] = [
  { id: 'spoke', label: 'Spoke' },
  { id: 'no_answer', label: 'No answer' },
  { id: 'busy', label: 'Busy' },
  { id: 'whatsapp', label: 'Messaged' },
  { id: 'consultation_booked', label: 'Consultation booked' },
  { id: 'stones_shown', label: 'Showed stones' },
  { id: 'payment_link_sent', label: 'Sent payment link' },
  { id: 'won', label: 'Paid' },
  { id: 'lost', label: 'Lost' },
  { id: 'wrong_number', label: 'Wrong number' },
];

/** Outcomes that close the lead, so no next step is asked for. */
export const CLOSING: ActivityKind[] = ['won', 'lost', 'wrong_number'];

const EVENT_LABELS: Record<string, string> = {
  lead_created: 'Enquiry received',
  lead_repeat: 'Enquired again',
  spoke: 'Spoke',
  whatsapp: 'Messaged on WhatsApp',
  no_answer: 'No answer',
  busy: 'Busy',
  wrong_number: 'Wrong number',
  consultation_booked: 'Consultation booked',
  stones_shown: 'Showed stones',
  payment_link_sent: 'Payment link sent',
  won: 'Payment received',
  lost: 'Marked lost',
  note: 'Note',
  reopen: 'Reopened',
};

/** Bookkeeping events that repeat what the line above already says. */
export const HIDDEN_EVENTS = ['lead_qualified', 'reopened', 'deal_lost', 'order_won'];

export function optionLabel(options: Option[], id: string | null | undefined) {
  if (!id) return null;
  return options.find((o) => o.id === id)?.label ?? id;
}

export function eventLabel(name: string, meta: Record<string, unknown>) {
  if (name === 'stage_changed') return `Moved to ${meta.to}`;
  if (name === 'score_set') return `Score set to ${meta.to}`;
  const base = EVENT_LABELS[name] ?? name;
  return meta.attempt ? `${base}, try ${meta.attempt} of 3` : base;
}
