'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, MessageCircle, Phone, StickyNote } from 'lucide-react';
import { toast } from 'sonner';
import { Button, buttonVariants } from '@/components/ui/button';
import { useCan } from '@/hooks/use-can';
import { createClient } from '@/lib/supabase/client';
import {
  BUDGETS,
  HIDDEN_EVENTS,
  LEAD_SOURCES,
  LOST_REASONS,
  REC_SOURCES,
  SCORES,
  STONES,
  eventLabel,
  optionLabel,
  type ActivityKind,
  type Option,
} from '@/lib/gem/options';
import { leadName, type Lead, type LeadEvent } from '@/lib/gem/use-leads';
import { LogPanel } from './log-panel';
import { DueTag, Pick, ScoreTag, fieldClass, rupees } from './ui';

export interface Member {
  id: string;
  user_id: string;
  full_name: string | null;
}

function cameFrom(lead: Lead): string[] {
  const a = lead.attribution;
  const ad = a?.gclid ? 'Google ad' : a?.fbclid ? 'Facebook or Instagram ad' : null;
  return [
    optionLabel(LEAD_SOURCES, lead.lead_source),
    ad,
    a?.utm_campaign ? `Campaign: ${a.utm_campaign}` : null,
    !ad && a?.utm_source ? `From: ${a.utm_source}` : null,
    a?.product_ref ? `Stone page: ${a.product_ref}` : null,
  ].filter((x): x is string => !!x);
}

export function LeadDetail({
  lead,
  members,
  now,
  onBack,
  onChanged,
  onNext,
}: {
  lead: Lead;
  members: Member[];
  now: Date;
  onBack: () => void;
  onChanged: () => Promise<void>;
  onNext: () => void;
}) {
  const canEdit = useCan('send-messages');
  const [events, setEvents] = useState<LeadEvent[]>([]);
  const [kind, setKind] = useState<ActivityKind | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState('');
  const [formKey, setFormKey] = useState(0);

  const loadEvents = useCallback(async () => {
    const { data } = await createClient()
      .from('deal_events')
      .select('id, event_name, note, metadata, actor_id, occurred_at')
      .eq('deal_id', lead.id)
      .order('occurred_at', { ascending: false })
      .limit(100);
    if (data) setEvents(data as LeadEvent[]);
  }, [lead.id]);

  // Reload when the lead moves on, including when a teammate did it.
  useEffect(() => {
    const t = setTimeout(loadEvents, 0);
    return () => clearTimeout(t);
  }, [loadEvents, lead.next_follow_up_at, lead.quality_score, lead.status]);

  async function reload() {
    await Promise.all([onChanged(), loadEvents()]);
  }

  async function update(patch: Record<string, unknown>) {
    const { data, error } = await createClient().from('deals').update(patch).eq('id', lead.id).select('id');
    if (error || !data?.length) toast.error("That didn't save. Please try again.");
    await reload();
  }

  async function rpc(p_kind: ActivityKind, extra: Record<string, unknown> = {}) {
    const { error } = await createClient().rpc('log_lead_activity', { p_deal: lead.id, p_kind, ...extra });
    if (error) {
      console.error('[leads] log failed:', error.message);
      toast.error("That didn't save. Please try again.");
      return false;
    }
    await reload();
    return true;
  }

  const phone = lead.contact?.phone;
  const greeting = encodeURIComponent(
    `Namaste${lead.contact?.name ? ` ${lead.contact.name.split(' ')[0]}` : ''}, thank you for your enquiry.`,
  );
  const who = (id: string | null) =>
    id ? (members.find((m) => m.user_id === id)?.full_name ?? 'Teammate') : null;
  const memberOptions: Option[] = members.map((m) => ({ id: m.id, label: m.full_name || 'No name' }));

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-card px-4 py-3">
        <Button variant="ghost" size="icon-lg" className="lg:hidden" aria-label="Back to leads" onClick={onBack}>
          <ArrowLeft />
        </Button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-semibold text-foreground">{leadName(lead)}</h2>
          <p className="text-sm text-muted-foreground">
            {phone && `+${phone}`}
            {lead.assignee?.full_name && `, with ${lead.assignee.full_name}`}
          </p>
        </div>
        {phone && lead.status === 'open' && (
          <div className="flex gap-2">
            <a href={`tel:+${phone}`} className={buttonVariants({ size: 'lg' })}>
              <Phone /> Call
            </a>
            <a
              href={`https://wa.me/${phone}?text=${greeting}`}
              target="_blank"
              rel="noreferrer"
              className={buttonVariants({ size: 'lg', variant: 'outline' })}
              onClick={() => canEdit && setKind('whatsapp')}
            >
              <MessageCircle /> WhatsApp
            </a>
          </div>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="grid gap-6 p-4 xl:grid-cols-[minmax(0,1fr)_300px]">
          <div className="grid min-w-0 content-start gap-6">
            {lead.status === 'open' ? (
              <>
                <div className="flex flex-wrap items-center gap-2 text-sm text-foreground">
                  <DueTag lead={lead} now={now} />
                  <span className="font-medium">{lead.next_follow_up ?? 'No next step set'}</span>
                  <span className="text-muted-foreground">{lead.stage?.name}</span>
                  <ScoreTag score={lead.quality_score} />
                </div>
                {canEdit && (
                  <LogPanel
                    key={formKey}
                    lead={lead}
                    kind={kind}
                    onKind={setKind}
                    now={now}
                    onSaved={async (openNext) => {
                      setFormKey((k) => k + 1);
                      if (openNext) onNext();
                      await reload();
                    }}
                  />
                )}
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
                <p className="font-medium text-foreground">
                  {lead.status === 'won'
                    ? `Won, ${rupees(lead.value)}`
                    : `Lost: ${optionLabel(LOST_REASONS, lead.lost_reason) ?? 'no reason saved'}`}
                </p>
                {canEdit && (
                  <Button variant="outline" size="lg" onClick={() => rpc('reopen', { p_next_at: new Date().toISOString(), p_next: 'Call again' })}>
                    Reopen
                  </Button>
                )}
              </div>
            )}

            <section>
              <div className="mb-3 flex items-center justify-between">
                <h3 className="font-semibold text-foreground">History</h3>
                {canEdit && (
                  <Button variant="outline" onClick={() => setNoteOpen((o) => !o)} aria-expanded={noteOpen}>
                    <StickyNote /> Add note
                  </Button>
                )}
              </div>
              {noteOpen && (
                <form
                  className="mb-4 flex gap-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (note.trim() && (await rpc('note', { p_note: note }))) {
                      setNote('');
                      setNoteOpen(false);
                    }
                  }}
                >
                  <input
                    autoFocus
                    aria-label="Note"
                    className={fieldClass}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                  <Button type="submit" size="lg" disabled={!note.trim()}>
                    Save note
                  </Button>
                </form>
              )}
              <ol className="grid gap-3">
                {events
                  .filter((e) => !HIDDEN_EVENTS.includes(e.event_name))
                  .map((e) => (
                    <li key={e.id} className="border-t border-border pt-3 text-sm first:border-t-0 first:pt-0">
                      <div className="flex flex-wrap justify-between gap-x-4">
                        <span className="font-medium text-foreground">{eventLabel(e.event_name, e.metadata)}</span>
                        <span className="text-muted-foreground">
                          {who(e.actor_id) && `${who(e.actor_id)}, `}
                          {new Date(e.occurred_at).toLocaleString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            hour: 'numeric',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      {e.note && <p className="mt-1 whitespace-pre-wrap text-foreground">{e.note}</p>}
                    </li>
                  ))}
              </ol>
            </section>
          </div>

          <aside className="grid content-start gap-4" aria-label="Lead details">
            <h3 className="font-semibold text-foreground">What they want</h3>
            <Pick label="Stone" options={STONES} value={lead.stone_interest} disabled={!canEdit} onChange={(v) => update({ stone_interest: v })} />
            <label className="grid gap-1 text-sm text-muted-foreground">
              Weight
              <input
                key={lead.id + (lead.weight_requirement ?? '')}
                className={fieldClass}
                placeholder="e.g. 5 ratti"
                defaultValue={lead.weight_requirement ?? ''}
                disabled={!canEdit}
                onBlur={(e) => {
                  const v = e.target.value.trim() || null;
                  if (v !== lead.weight_requirement) void update({ weight_requirement: v });
                }}
              />
            </label>
            <Pick label="Budget" options={BUDGETS} value={lead.budget_band} disabled={!canEdit} onChange={(v) => update({ budget_band: v })} />
            <Pick label="Who suggested the stone" options={REC_SOURCES} value={lead.rec_source} disabled={!canEdit} onChange={(v) => update({ rec_source: v })} />
            <Pick
              label="Quality score"
              empty="Not scored yet"
              options={SCORES}
              value={lead.quality_score?.toString()}
              disabled={!canEdit}
              onChange={(v) =>
                update({ quality_score: v === null ? null : Number(v), quality_scored_at: v === null ? null : new Date().toISOString() })
              }
            />
            <Pick label="Lead owner" empty="Nobody" options={memberOptions} value={lead.assigned_to} disabled={!canEdit} onChange={(v) => update({ assigned_to: v })} />
            <div className="text-sm">
              <h3 className="mb-1 font-semibold text-foreground">Came from</h3>
              {cameFrom(lead).map((line) => (
                <p key={line} className="break-words text-muted-foreground">
                  {line}
                </p>
              ))}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
