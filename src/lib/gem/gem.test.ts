import { describe, expect, it } from 'vitest';
import { parseIndianPhone, parseWebLead } from './lead-input';
import { bucketOf, dueText, quickTimes } from './todo';

describe('parseIndianPhone', () => {
  it.each([
    ['98123 45210', '919812345210'],
    ['098123-45210', '919812345210'],
    ['919812345210', '919812345210'],
    ['+91 98123 45210', '919812345210'],
    ['+971 50 123 4567', '971501234567'],
  ])('%s → %s', (raw, out) => expect(parseIndianPhone(raw)).toBe(out));

  it.each(['12345', '1234567890', '+91 12345 67890', 'call me', '', null, 9812345210])(
    'rejects %s',
    (raw) => expect(parseIndianPhone(raw)).toBeNull(),
  );
});

describe('parseWebLead', () => {
  const good = { phone: '9812345210', consent: true };

  it('needs a real phone and a ticked box', () => {
    expect(parseWebLead({ ...good, phone: '1' })).toEqual({ ok: false, field: 'phone' });
    expect(parseWebLead({ ...good, consent: 'false' })).toEqual({ ok: false, field: 'consent' });
  });

  it('drops unknown choices and extra fields, keeps ad details', () => {
    const r = parseWebLead({
      ...good, stone: 'neelam', budget: 'a million', quality_score: 5, gclid: ' G1 ', utm_source: 'x'.repeat(900),
    });
    if (!r.ok) throw new Error('should parse');
    expect(r.lead.stone_interest).toBe('neelam');
    expect(r.lead.budget_band).toBeUndefined();
    expect(r.lead).not.toHaveProperty('quality_score');
    const a = r.lead.attribution as Record<string, string>;
    expect(a.gclid).toBe('G1');
    expect(a.utm_source).toHaveLength(500);
    expect(a.entry_point).toBe('callback_form');
  });
});

describe('to-do timing', () => {
  const now = new Date(2026, 11, 26, 16, 0);
  const at = (d: number, h: number) => new Date(2026, 11, d, h).toISOString();

  it('sorts into late, today and later', () => {
    expect(bucketOf({ next_follow_up_at: at(26, 15) }, now)).toBe('late');
    expect(bucketOf({ next_follow_up_at: null }, now)).toBe('late');
    expect(bucketOf({ next_follow_up_at: at(26, 23) }, now)).toBe('today');
    expect(bucketOf({ next_follow_up_at: at(27, 0) }, now)).toBe('later');
  });

  it('says how late in plain words', () => {
    expect(dueText(at(26, 14), now)).toBe('2 h late');
    expect(dueText(at(25, 15), now)).toBe('1 day late');
    expect(dueText(null, now)).toBe('No next step');
  });

  it('never offers a time that has passed', () => {
    const evening = new Date(2026, 11, 26, 20, 0);
    expect(quickTimes(evening).map((q) => q.label)).not.toContain('Today 6 pm');
    expect(quickTimes(now).map((q) => q.label)).toContain('Today 6 pm');
  });
});
