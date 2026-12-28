'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';
import { ACTIVITIES, CLOSING, LOST_REASONS, type ActivityKind } from '@/lib/gem/options';
import { quickTimes } from '@/lib/gem/todo';
import type { Lead } from '@/lib/gem/use-leads';
import { Chip, Pick, fieldClass } from './ui';

const NEXT_STEPS = ['Call again', 'Send videos', 'Video call', 'Send quote', 'Wait for reply'];

/** What happened, and what's next. The database refuses one without the other. */
export function LogPanel({
  lead,
  kind,
  onKind,
  now,
  onSaved,
}: {
  lead: Lead;
  kind: ActivityKind | null;
  onKind: (kind: ActivityKind | null) => void;
  now: Date;
  onSaved: (openNext: boolean) => void;
}) {
  const [note, setNote] = useState('');
  const [next, setNext] = useState<string | null>(null);
  const [when, setWhen] = useState<{ label: string; at: Date } | null>(null);
  const [custom, setCustom] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const missed = kind === 'no_answer' || kind === 'busy';
  const lastTry = missed && lead.no_answer_count >= 2;
  const closes = !!kind && (CLOSING.includes(kind) || lastTry);
  const nextAt = custom ? new Date(custom) : when?.at;

  const problem = !kind
    ? 'Pick what happened'
    : kind === 'won' && !(Number(amount) > 0)
      ? 'Enter the order amount'
      : kind === 'lost' && !reason
        ? 'Pick why it was lost'
        : !closes && !missed && !nextAt
          ? 'Pick when to follow up'
          : null;

  async function save(openNext: boolean) {
    if (problem || !kind) return;
    setSaving(true);
    const { error } = await createClient().rpc('log_lead_activity', {
      p_deal: lead.id,
      p_kind: kind,
      p_note: note || null,
      p_next_at: closes ? null : (nextAt?.toISOString() ?? null),
      p_next: closes ? null : next,
      p_value: kind === 'won' ? Number(amount) : null,
      p_lost_reason: kind === 'lost' ? reason : null,
    });
    setSaving(false);
    if (error) {
      console.error('[leads] log failed:', error.message);
      toast.error("That didn't save. Your notes are still here, please try again.");
      return;
    }
    toast.success('Saved');
    onKind(null);
    onSaved(openNext);
  }

  return (
    <section className="grid gap-4 rounded-xl border border-border bg-card p-4" aria-label="Log what happened">
      <div>
        <h3 className="mb-2 font-semibold text-foreground">What happened?</h3>
        <div className="flex flex-wrap gap-2">
          {ACTIVITIES.map((a) => (
            <Chip key={a.id} active={kind === a.id} onClick={() => onKind(kind === a.id ? null : a.id)}>
              {a.label}
            </Chip>
          ))}
        </div>
      </div>

      {kind === 'won' && (
        <label className="grid max-w-60 gap-1 text-sm text-muted-foreground">
          Order amount in ₹
          <input
            className={fieldClass}
            type="number"
            min="1"
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
      )}
      {kind === 'lost' && (
        <div className="max-w-80">
          <Pick
            label="Why?"
            empty="Pick a reason"
            options={LOST_REASONS.filter((r) => !['unreachable', 'wrong_number'].includes(r.id))}
            value={reason}
            onChange={setReason}
          />
        </div>
      )}
      {lastTry && (
        <p className="text-sm text-foreground">
          This is try 3 of 3, so saving closes the lead as unreachable. You can reopen it later.
        </p>
      )}

      {kind && !closes && (
        <div className="grid gap-3 rounded-lg bg-amber-50 p-3 dark:bg-amber-950/40">
          <h3 className="font-semibold text-foreground">What’s next?</h3>
          <div className="flex flex-wrap gap-2">
            {NEXT_STEPS.map((s) => (
              <Chip key={s} active={next === s} onClick={() => setNext(next === s ? null : s)}>
                {s}
              </Chip>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {quickTimes(now).map((q) => (
              <Chip
                key={q.label}
                active={!custom && when?.label === q.label}
                onClick={() => {
                  setCustom('');
                  setWhen(q);
                }}
              >
                {q.label}
              </Chip>
            ))}
            <input
              type="datetime-local"
              aria-label="Pick a date and time"
              className={`${fieldClass} max-w-56`}
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
            />
          </div>
          {missed && !nextAt && (
            <p className="text-sm text-muted-foreground">Leave the time empty to try again in 2 hours.</p>
          )}
        </div>
      )}

      {kind && (
        <>
          <label className="grid gap-1 text-sm text-muted-foreground">
            Notes
            <textarea
              rows={3}
              className={`${fieldClass} h-auto py-2`}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="lg" disabled={!!problem || saving} onClick={() => save(false)}>
              {saving ? 'Saving' : 'Save'}
            </Button>
            <Button size="lg" variant="outline" disabled={!!problem || saving} onClick={() => save(true)}>
              Save and open next lead
            </Button>
            {problem && <span className="text-sm text-muted-foreground">{problem}</span>}
          </div>
        </>
      )}
    </section>
  );
}
