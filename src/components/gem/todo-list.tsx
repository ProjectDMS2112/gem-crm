'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/hooks/use-auth';
import { STONES, optionLabel } from '@/lib/gem/options';
import { bucketOf } from '@/lib/gem/todo';
import { leadName, useLeads, type Lead } from '@/lib/gem/use-leads';
import { DueTag, ScoreTag } from './ui';

export function TodoList() {
  const { profile, isAgent } = useAuth();
  const { leads, loading, failed, now } = useLeads('open');
  const [mineChoice, setMine] = useState<boolean | null>(null);
  const mine = mineChoice ?? isAgent;

  const list = mine ? leads.filter((l) => l.assigned_to === profile?.id) : leads;
  const late = list.filter((l) => bucketOf(l, now) === 'late');
  const groups: { title: string; hint?: string; leads: Lead[] }[] = [
    { title: 'New, call first', hint: 'Aim to call within 15 minutes.', leads: late.filter((l) => !l.first_response_at) },
    { title: 'Late', leads: late.filter((l) => l.first_response_at) },
    { title: 'Later today', leads: list.filter((l) => bucketOf(l, now) === 'today') },
    { title: 'Coming up', leads: list.filter((l) => bucketOf(l, now) === 'later').slice(0, 20) },
  ].filter((g) => g.leads.length);

  return (
    <div className="mx-auto grid max-w-3xl gap-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-foreground">To-do</h1>
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input type="checkbox" className="size-4 accent-primary" checked={mine} onChange={(e) => setMine(e.target.checked)} />
          Only my leads
        </label>
      </div>

      {!groups.length && (
        <p className="text-muted-foreground">
          {loading
            ? 'Loading your to-dos'
            : failed
              ? 'To-dos could not load. Check your internet; this page keeps trying.'
              : 'All clear. New enquiries and follow-ups will show up here.'}
        </p>
      )}

      {groups.map((g) => (
        <section key={g.title}>
          <h2 className="font-semibold text-foreground">
            {g.title} ({g.leads.length})
          </h2>
          {g.hint && <p className="text-sm text-muted-foreground">{g.hint}</p>}
          <ul className="mt-2 overflow-hidden rounded-xl border border-border bg-card">
            {g.leads.map((l) => (
              <li key={l.id} className="border-b border-border last:border-b-0">
                <Link
                  href={`/leads?id=${l.id}`}
                  className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3 outline-none hover:bg-muted/60 focus-visible:bg-muted sm:grid-cols-[1fr_1.4fr_auto]"
                >
                  <span className="truncate font-medium text-foreground">{leadName(l)}</span>
                  <span className="order-3 col-span-2 flex items-center gap-2 text-sm text-muted-foreground sm:order-none sm:col-span-1">
                    {[l.next_follow_up, optionLabel(STONES, l.stone_interest)?.split(' (')[0]].filter(Boolean).join(', ')}
                    <ScoreTag score={l.quality_score} />
                  </span>
                  <DueTag lead={l} now={now} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
