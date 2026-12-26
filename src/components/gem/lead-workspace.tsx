'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import { cn } from '@/lib/utils';
import { createClient } from '@/lib/supabase/client';
import { STONES, optionLabel } from '@/lib/gem/options';
import { bucketOf } from '@/lib/gem/todo';
import { leadName, useLeads, type Lead } from '@/lib/gem/use-leads';
import { LeadDetail, type Member } from './lead-detail';
import { NewLeadDialog } from './new-lead-dialog';
import { Chip, DueTag, ScoreTag, fieldClass, rupees } from './ui';

type Filter = 'all' | 'new' | 'hot' | 'payment' | 'closed';

const MATCH: Record<Filter, (l: Lead) => boolean> = {
  all: () => true,
  new: (l) => !l.first_response_at,
  hot: (l) => (l.quality_score ?? 0) >= 4,
  payment: (l) => l.stage?.key === 'payment',
  closed: () => true,
};

export function LeadWorkspace() {
  const router = useRouter();
  const selectedId = useSearchParams().get('id');
  const { accountId, profile, isAgent } = useAuth();
  const canEdit = useCan('send-messages');
  const [filter, setFilter] = useState<Filter>('all');
  const [mineChoice, setMine] = useState<boolean | null>(null);
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const [members, setMembers] = useState<Member[]>([]);
  const { leads, loading, failed, now, refresh } = useLeads(filter === 'closed' ? 'closed' : 'open');

  // Agents start on their own leads, the owner starts on everyone's.
  const mine = mineChoice ?? isAgent;

  useEffect(() => {
    if (!accountId) return;
    createClient()
      .from('profiles')
      .select('id, user_id, full_name')
      .eq('account_id', accountId)
      .then(({ data }) => data && setMembers(data as Member[]));
  }, [accountId]);

  const scoped = useMemo(
    () => (mine ? leads.filter((l) => l.assigned_to === profile?.id) : leads),
    [leads, mine, profile?.id],
  );
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    // Searching looks at everyone's leads, so a caller is always found.
    return (q ? leads : scoped).filter(
      (l) =>
        MATCH[filter](l) &&
        (!q || leadName(l).toLowerCase().includes(q) || (!!digits && !!l.contact?.phone.includes(digits))),
    );
  }, [leads, scoped, filter, search]);

  const selected = leads.find((l) => l.id === selectedId) ?? null;
  const open = (id: string | null) => router.replace(id ? `/leads?id=${id}` : '/leads', { scroll: false });
  const count = (f: Filter) => scoped.filter(MATCH[f]).length;
  const late = scoped.filter((l) => bucketOf(l, now) === 'late').length;

  function openNext() {
    open(visible.find((l) => l.id !== selectedId && bucketOf(l, now) !== 'later')?.id ?? null);
  }

  return (
    <div className="-m-4 flex h-[calc(100dvh-3.5rem)] overflow-hidden sm:-m-6">
      <section
        aria-label="Leads"
        className={cn(
          'flex w-full shrink-0 flex-col border-r border-border bg-card lg:w-[360px]',
          selected && 'hidden lg:flex',
        )}
      >
        <div className="grid gap-3 border-b border-border p-3">
          <div className="flex gap-2">
            <input
              type="search"
              aria-label="Search name or phone"
              placeholder="Search name or phone"
              className={fieldClass}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {canEdit && (
              <Button size="lg" onClick={() => setAdding(true)}>
                <Plus /> Add
              </Button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', 'All'],
                ['new', 'New'],
                ['hot', 'Hot'],
                ['payment', 'Payment'],
                ['closed', 'Closed'],
              ] as const
            ).map(([id, label]) => (
              <Chip key={id} className="px-2.5" active={filter === id} onClick={() => setFilter(id)}>
                {label}
                {filter !== 'closed' && id !== 'all' && id !== 'closed' && count(id) > 0 && ` ${count(id)}`}
              </Chip>
            ))}
          </div>
          <div className="flex items-center justify-between text-sm">
            <label className="flex min-h-6 items-center gap-2 text-foreground">
              <input type="checkbox" className="size-4 accent-primary" checked={mine} onChange={(e) => setMine(e.target.checked)} />
              Only my leads
            </label>
            {filter !== 'closed' && late > 0 && (
              <Link href="/todo" className="font-medium text-foreground underline underline-offset-4">
                {late} waiting now
              </Link>
            )}
          </div>
        </div>

        <ul className="min-h-0 flex-1 overflow-y-auto">
          {visible.map((l) => (
            <li key={l.id}>
              <button
                type="button"
                aria-current={l.id === selectedId}
                onClick={() => open(l.id)}
                className={cn(
                  'grid w-full gap-1 border-b border-border px-4 py-3 text-left outline-none hover:bg-muted/60 focus-visible:bg-muted',
                  l.id === selectedId && 'bg-muted',
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-foreground">{leadName(l)}</span>
                  {l.status === 'open' ? (
                    <DueTag lead={l} now={now} />
                  ) : (
                    <span className="text-sm text-muted-foreground">
                      {l.status === 'won' ? `Won ${rupees(l.value)}` : 'Lost'}
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-2 text-sm text-muted-foreground">
                  <span className="truncate">
                    {[optionLabel(STONES, l.stone_interest)?.split(' (')[0], l.next_follow_up].filter(Boolean).join(', ')}
                  </span>
                  <span className="ml-auto">
                    <ScoreTag score={l.quality_score} />
                  </span>
                </span>
              </button>
            </li>
          ))}
          {!visible.length && (
            <li className="p-6 text-sm text-muted-foreground">
              {loading
                ? 'Loading leads'
                : failed
                  ? 'Leads could not load. Check your internet; this page keeps trying.'
                  : search
                    ? 'No lead matches that name or number.'
                    : filter === 'all'
                      ? 'No open leads yet. Website enquiries appear here on their own, or add one yourself.'
                      : 'Nothing here right now.'}
            </li>
          )}
        </ul>
      </section>

      <main className={cn('min-w-0 flex-1 bg-background', !selected && 'hidden lg:block')}>
        {selected ? (
          <LeadDetail
            key={selected.id}
            lead={selected}
            members={members}
            now={now}
            onBack={() => open(null)}
            onChanged={refresh}
            onNext={openNext}
          />
        ) : (
          <p className="grid h-full place-items-center text-muted-foreground">Pick a lead to see it here.</p>
        )}
      </main>

      <NewLeadDialog
        open={adding}
        onOpenChange={setAdding}
        onCreated={async (id) => {
          setFilter('all');
          await refresh();
          open(id);
        }}
      />
    </div>
  );
}
