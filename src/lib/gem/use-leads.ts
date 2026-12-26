'use client';

import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

export interface Attribution {
  entry_point: string;
  landing_page: string | null;
  page_url: string | null;
  product_ref: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  gclid: string | null;
  fbclid: string | null;
}

export interface Lead {
  id: string;
  title: string;
  status: 'open' | 'won' | 'lost';
  value: number;
  created_at: string;
  closed_at: string | null;
  assigned_to: string | null;
  stone_interest: string | null;
  budget_band: string | null;
  weight_requirement: string | null;
  rec_source: string | null;
  lead_source: string | null;
  quality_score: number | null;
  next_follow_up_at: string | null;
  next_follow_up: string | null;
  first_response_at: string | null;
  no_answer_count: number;
  lost_reason: string | null;
  contact: { id: string; name: string | null; phone: string } | null;
  stage: { key: string | null; name: string; position: number } | null;
  assignee: { id: string; full_name: string | null } | null;
  attribution: Attribution | null;
}

export interface LeadEvent {
  id: string;
  event_name: string;
  note: string | null;
  metadata: Record<string, unknown>;
  actor_id: string | null;
  occurred_at: string;
}

const LEAD_SELECT = `id, title, status, value, created_at, closed_at, assigned_to, stone_interest,
  budget_band, weight_requirement, rec_source, lead_source, quality_score, next_follow_up_at,
  next_follow_up, first_response_at, no_answer_count, lost_reason,
  contact:contacts(id, name, phone),
  stage:pipeline_stages(key, name, position),
  assignee:profiles!deals_assigned_to_fkey(id, full_name),
  attribution:lead_attribution(*),
  pipeline:pipelines!inner(kind)`;

const REFRESH_MS = 20_000;

/** Leads, soonest follow-up first. Refreshes itself so new enquiries appear. */
export function useLeads(view: 'open' | 'closed') {
  const [loaded, setLoaded] = useState<{ view: string; leads: Lead[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => new Date());

  const refresh = useCallback(async () => {
    const query = createClient()
      .from('deals')
      .select(LEAD_SELECT)
      .eq('pipeline.kind', 'gem_leads')
      .limit(500);
    const { data, error } = await (view === 'open'
      ? query.eq('status', 'open').order('next_follow_up_at', { ascending: true, nullsFirst: true })
      : query.neq('status', 'open').order('closed_at', { ascending: false }));
    setNow(new Date());
    setFailed(!!error);
    if (error) console.error('[leads] load failed:', error.message);
    else setLoaded({ view, leads: data as unknown as Lead[] });
  }, [view]);

  useEffect(() => {
    const onFocus = () => document.visibilityState === 'visible' && void refresh();
    const first = setTimeout(refresh, 0);
    const timer = setInterval(onFocus, REFRESH_MS);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [refresh]);

  const ready = loaded?.view === view;
  return { leads: ready ? loaded.leads : [], loading: !ready && !failed, failed, now, refresh };
}

export function leadName(lead: Lead) {
  return lead.contact?.name || (lead.contact ? `+${lead.contact.phone}` : lead.title);
}
