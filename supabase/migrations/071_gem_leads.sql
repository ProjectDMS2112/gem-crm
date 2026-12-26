-- ============================================================
-- 071_gem_leads  (gemstone layer on top of wacrm)
--
-- A lead IS a deal. Every enquiry becomes one contact + one deal
-- straight away, so nothing has to be "converted" later.
--
--   contacts          who they are (one row per phone number)
--   deals             what they want, how hot they are, what's next
--   lead_attribution  which ad / page brought them (one per deal)
--   deal_events       everything that happened, in order (append-only)
--
-- All writes that must happen together live in functions, so a lead
-- can never be half-saved. The functions check membership themselves.
-- ============================================================

-- 1) Mark our pipeline and its stages, so code never depends on the
--    display names (which the owner may rename).
ALTER TABLE pipelines       ADD COLUMN IF NOT EXISTS kind TEXT;
ALTER TABLE pipeline_stages ADD COLUMN IF NOT EXISTS key  TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_pipelines_one_gem_per_account
  ON pipelines(account_id) WHERE kind = 'gem_leads';
CREATE UNIQUE INDEX IF NOT EXISTS idx_pipeline_stages_key
  ON pipeline_stages(pipeline_id, key) WHERE key IS NOT NULL;

-- 2) Lead fields on deals
ALTER TABLE deals
  ADD COLUMN IF NOT EXISTS stone_interest     TEXT,
  ADD COLUMN IF NOT EXISTS budget_band        TEXT,
  ADD COLUMN IF NOT EXISTS weight_requirement TEXT,
  ADD COLUMN IF NOT EXISTS rec_source         TEXT,
  ADD COLUMN IF NOT EXISTS lead_source        TEXT,
  ADD COLUMN IF NOT EXISTS quality_score      SMALLINT,
  ADD COLUMN IF NOT EXISTS quality_scored_at  TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS next_follow_up_at  TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS next_follow_up     TEXT,
  ADD COLUMN IF NOT EXISTS first_response_at  TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS no_answer_count    SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS lost_reason        TEXT;

ALTER TABLE deals DROP CONSTRAINT IF EXISTS deals_quality_score_range;
ALTER TABLE deals ADD  CONSTRAINT deals_quality_score_range
  CHECK (quality_score IS NULL OR quality_score BETWEEN 0 AND 5);
ALTER TABLE deals DROP CONSTRAINT IF EXISTS deals_budget_band_known;
ALTER TABLE deals ADD  CONSTRAINT deals_budget_band_known
  CHECK (budget_band IS NULL OR budget_band IN ('under_20k','20k_35k','35k_60k','60k_1l','over_1l'));

-- The To-do screen asks: open leads, soonest follow-up first.
CREATE INDEX IF NOT EXISTS idx_deals_follow_up
  ON deals(account_id, next_follow_up_at) WHERE status = 'open';

-- 3) Where the lead came from
CREATE TABLE IF NOT EXISTS lead_attribution (
  deal_id      UUID PRIMARY KEY REFERENCES deals(id) ON DELETE CASCADE,
  account_id   UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  entry_point  TEXT NOT NULL,
  landing_page TEXT,
  page_url     TEXT,
  product_ref  TEXT,
  utm_source   TEXT,
  utm_medium   TEXT,
  utm_campaign TEXT,
  utm_content  TEXT,
  utm_term     TEXT,
  gclid        TEXT,
  fbclid       TEXT,
  fbc          TEXT,
  fbp          TEXT,
  consent_at   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lead_attribution_account ON lead_attribution(account_id);
ALTER TABLE lead_attribution ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lead_attribution_select ON lead_attribution;
CREATE POLICY lead_attribution_select ON lead_attribution
  FOR SELECT USING (is_account_member(account_id));

-- 4) The timeline. Members can read it; only the functions and the
--    trigger below write it, so history can't be edited by hand.
CREATE TABLE IF NOT EXISTS deal_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id     UUID NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  account_id  UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  event_name  TEXT NOT NULL,
  note        TEXT,
  metadata    JSONB NOT NULL DEFAULT '{}'::jsonb,
  actor_id    UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS idx_deal_events_deal ON deal_events(deal_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_deal_events_account_name
  ON deal_events(account_id, event_name, occurred_at);
ALTER TABLE deal_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS deal_events_select ON deal_events;
CREATE POLICY deal_events_select ON deal_events
  FOR SELECT USING (is_account_member(account_id));

-- 5) Create the gemstone pipeline the first time it is needed
CREATE OR REPLACE FUNCTION public.ensure_gem_pipeline(p_account UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID;
BEGIN
  SELECT id INTO v_id FROM pipelines WHERE account_id = p_account AND kind = 'gem_leads';
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;

  -- Two leads arriving together must not create two pipelines.
  PERFORM pg_advisory_xact_lock(hashtext('gem_pipeline'), hashtext(p_account::text));
  SELECT id INTO v_id FROM pipelines WHERE account_id = p_account AND kind = 'gem_leads';
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;

  INSERT INTO pipelines(user_id, account_id, name, kind)
  SELECT owner_user_id, id, 'Gemstone leads', 'gem_leads' FROM accounts WHERE id = p_account
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'account % not found', p_account; END IF;

  INSERT INTO pipeline_stages(pipeline_id, key, name, position, color) VALUES
    (v_id, 'new',          'New',                 0, '#3b82f6'),
    (v_id, 'contacted',    'Contacted',           1, '#eab308'),
    (v_id, 'consultation', 'Consultation booked', 2, '#8b5cf6'),
    (v_id, 'shown',        'Stones shown',        3, '#f97316'),
    (v_id, 'payment',      'Payment link sent',   4, '#22c55e');
  RETURN v_id;
END $$;

-- 6) Log important changes no matter which screen made them
--    (lead page, pipeline board, or SQL).
CREATE OR REPLACE FUNCTION public.log_gem_deal_changes()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_from TEXT; v_to TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pipelines WHERE id = NEW.pipeline_id AND kind = 'gem_leads') THEN
    RETURN NEW;
  END IF;

  IF NEW.stage_id IS DISTINCT FROM OLD.stage_id THEN
    SELECT name INTO v_from FROM pipeline_stages WHERE id = OLD.stage_id;
    SELECT name INTO v_to   FROM pipeline_stages WHERE id = NEW.stage_id;
    INSERT INTO deal_events(deal_id, account_id, event_name, metadata, actor_id)
    VALUES (NEW.id, NEW.account_id, 'stage_changed',
            jsonb_build_object('from', v_from, 'to', v_to), auth.uid());
  END IF;

  IF NEW.quality_score IS DISTINCT FROM OLD.quality_score AND NEW.quality_score IS NOT NULL THEN
    INSERT INTO deal_events(deal_id, account_id, event_name, metadata, actor_id)
    VALUES (NEW.id, NEW.account_id, 'score_set',
            jsonb_build_object('from', OLD.quality_score, 'to', NEW.quality_score), auth.uid());
    -- The event Google and Meta ads will bid on later: once per lead.
    IF NEW.quality_score >= 3 AND NOT EXISTS (
      SELECT 1 FROM deal_events WHERE deal_id = NEW.id AND event_name = 'lead_qualified'
    ) THEN
      INSERT INTO deal_events(deal_id, account_id, event_name, metadata, actor_id)
      VALUES (NEW.id, NEW.account_id, 'lead_qualified',
              jsonb_build_object('score', NEW.quality_score, 'budget_band', NEW.budget_band), auth.uid());
    END IF;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO deal_events(deal_id, account_id, event_name, metadata, actor_id)
    VALUES (NEW.id, NEW.account_id,
            CASE NEW.status WHEN 'won' THEN 'order_won' WHEN 'lost' THEN 'deal_lost' ELSE 'reopened' END,
            jsonb_strip_nulls(jsonb_build_object(
              'value', CASE WHEN NEW.status = 'won' THEN NEW.value END,
              'reason', CASE WHEN NEW.status = 'lost' THEN NEW.lost_reason END)),
            auth.uid());
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS deals_log_gem_changes ON deals;
CREATE TRIGGER deals_log_gem_changes
  AFTER UPDATE OF stage_id, quality_score, status ON deals
  FOR EACH ROW EXECUTE FUNCTION public.log_gem_deal_changes();

-- 7) Create a lead (shared by the website form and "Add lead").
--    p keys: phone, name, email, stone_interest, budget_band, message,
--            lead_source, next_follow_up_at, attribution{...}
CREATE OR REPLACE FUNCTION public.gem_create_lead_internal(p_account UUID, p_actor UUID, p JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_pipeline UUID := ensure_gem_pipeline(p_account);
  v_owner    UUID;
  v_contact  UUID;
  v_deal     UUID;
  v_assignee UUID;
  v_phone    TEXT := regexp_replace(COALESCE(p->>'phone', ''), '\D', '', 'g');
  v_name     TEXT := NULLIF(btrim(p->>'name'), '');
  v_a        JSONB := COALESCE(p->'attribution', '{}'::jsonb);
BEGIN
  IF length(v_phone) NOT BETWEEN 8 AND 15 THEN
    RAISE EXCEPTION 'invalid phone' USING ERRCODE = '22023';
  END IF;
  SELECT owner_user_id INTO v_owner FROM accounts WHERE id = p_account;

  -- One contact per phone number. Never overwrite a name we already have.
  INSERT INTO contacts AS c (user_id, account_id, phone, name, email)
  VALUES (COALESCE(p_actor, v_owner), p_account, v_phone, v_name, NULLIF(btrim(p->>'email'), ''))
  ON CONFLICT (account_id, phone_normalized) WHERE phone_normalized <> ''
  DO UPDATE SET name  = COALESCE(NULLIF(c.name, ''), EXCLUDED.name),
                email = COALESCE(NULLIF(c.email, ''), EXCLUDED.email)
  RETURNING c.id INTO v_contact;
  -- The row is now locked, so two quick form submits queue up here
  -- and the second one finds the first one's deal.

  SELECT id INTO v_deal FROM deals
  WHERE contact_id = v_contact AND pipeline_id = v_pipeline AND status = 'open'
  ORDER BY created_at DESC LIMIT 1;

  IF v_deal IS NOT NULL THEN
    -- Same person again while their lead is open: bring it to the top.
    UPDATE deals SET
      stone_interest    = COALESCE(stone_interest, p->>'stone_interest'),
      budget_band       = COALESCE(budget_band, p->>'budget_band'),
      next_follow_up_at = LEAST(COALESCE(next_follow_up_at, now()), now()),
      next_follow_up    = 'Enquired again'
    WHERE id = v_deal;
    INSERT INTO deal_events(deal_id, account_id, event_name, note, metadata, actor_id)
    VALUES (v_deal, p_account, 'lead_repeat', NULLIF(btrim(p->>'message'), ''),
            jsonb_strip_nulls(jsonb_build_object('source', p->>'lead_source') || v_a), p_actor);
    RETURN jsonb_build_object('deal_id', v_deal, 'created', false);
  END IF;

  -- Added by hand: it belongs to whoever added it. From the website:
  -- the agent with the fewest open leads, or the owner if no agents yet.
  SELECT pr.id INTO v_assignee FROM profiles pr
  WHERE pr.account_id = p_account AND pr.user_id = p_actor;
  IF v_assignee IS NULL THEN
    SELECT pr.id INTO v_assignee FROM profiles pr
    WHERE pr.account_id = p_account AND pr.account_role IN ('agent', 'owner')
    ORDER BY (pr.account_role = 'agent') DESC,
             (SELECT count(*) FROM deals d WHERE d.assigned_to = pr.id AND d.status = 'open'),
             pr.id
    LIMIT 1;
  END IF;

  INSERT INTO deals(user_id, account_id, pipeline_id, stage_id, contact_id, title, value, currency,
                    status, assigned_to, stone_interest, budget_band, lead_source,
                    next_follow_up_at, next_follow_up)
  SELECT COALESCE(p_actor, v_owner), p_account, v_pipeline, s.id, v_contact,
         COALESCE(v_name, '+' || v_phone), 0, 'INR', 'open', v_assignee,
         p->>'stone_interest', p->>'budget_band', COALESCE(p->>'lead_source', 'website'),
         COALESCE((p->>'next_follow_up_at')::timestamptz, now()), 'First call'
  FROM pipeline_stages s WHERE s.pipeline_id = v_pipeline AND s.key = 'new'
  RETURNING id INTO v_deal;
  IF v_deal IS NULL THEN RAISE EXCEPTION 'the New stage is missing'; END IF;

  INSERT INTO lead_attribution(deal_id, account_id, entry_point, landing_page, page_url, product_ref,
    utm_source, utm_medium, utm_campaign, utm_content, utm_term, gclid, fbclid, fbc, fbp, consent_at)
  VALUES (v_deal, p_account, COALESCE(v_a->>'entry_point', 'manual'), v_a->>'landing_page',
    v_a->>'page_url', v_a->>'product_ref', v_a->>'utm_source', v_a->>'utm_medium',
    v_a->>'utm_campaign', v_a->>'utm_content', v_a->>'utm_term', v_a->>'gclid',
    v_a->>'fbclid', v_a->>'fbc', v_a->>'fbp', (v_a->>'consent_at')::timestamptz);

  INSERT INTO deal_events(deal_id, account_id, event_name, note, metadata, actor_id)
  VALUES (v_deal, p_account, 'lead_created', NULLIF(btrim(p->>'message'), ''),
          jsonb_build_object('source', COALESCE(p->>'lead_source', 'website')), p_actor);
  RETURN jsonb_build_object('deal_id', v_deal, 'created', true);
END $$;

-- Website form: only our server (service role) may call this one.
CREATE OR REPLACE FUNCTION public.create_web_lead(p_account UUID, p JSONB)
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT gem_create_lead_internal(p_account, NULL, p)
$$;

-- "Add lead" button: a signed-in agent, always into their own account.
CREATE OR REPLACE FUNCTION public.create_lead(p JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_account UUID;
BEGIN
  SELECT account_id INTO v_account FROM profiles WHERE user_id = auth.uid();
  IF v_account IS NULL OR NOT is_account_member(v_account, 'agent') THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN gem_create_lead_internal(v_account, auth.uid(), p);
END $$;

-- 8) Log what happened and set what's next, in one step.
CREATE OR REPLACE FUNCTION public.log_lead_activity(
  p_deal UUID, p_kind TEXT, p_note TEXT DEFAULT NULL,
  p_next_at TIMESTAMPTZ DEFAULT NULL, p_next TEXT DEFAULT NULL,
  p_value NUMERIC DEFAULT NULL, p_lost_reason TEXT DEFAULT NULL
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  d          deals%ROWTYPE;
  v_goal     TEXT;
  v_stage    UUID;
  v_status   TEXT := 'open';
  v_reason   TEXT;
  v_tries    SMALLINT;
  v_floor    SMALLINT;
  v_next_at  TIMESTAMPTZ := p_next_at;
BEGIN
  SELECT * INTO d FROM deals WHERE id = p_deal FOR UPDATE;
  IF NOT FOUND OR NOT is_account_member(d.account_id, 'agent') THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pipelines WHERE id = d.pipeline_id AND kind = 'gem_leads') THEN
    RAISE EXCEPTION 'not a gemstone lead' USING ERRCODE = '22023';
  END IF;
  IF p_kind NOT IN ('spoke','whatsapp','no_answer','busy','wrong_number','consultation_booked',
                    'stones_shown','payment_link_sent','won','lost','note','reopen') THEN
    RAISE EXCEPTION 'unknown activity %', p_kind USING ERRCODE = '22023';
  END IF;

  IF p_kind = 'note' THEN
    IF NULLIF(btrim(p_note), '') IS NULL THEN
      RAISE EXCEPTION 'a note needs some text' USING ERRCODE = '22023';
    END IF;
    INSERT INTO deal_events(deal_id, account_id, event_name, note, actor_id)
    VALUES (d.id, d.account_id, 'note', btrim(p_note), auth.uid());
    RETURN;
  END IF;

  IF (d.status = 'open') = (p_kind = 'reopen') THEN
    RAISE EXCEPTION 'this lead is %', d.status USING ERRCODE = '22023';
  END IF;

  v_tries := CASE WHEN p_kind IN ('no_answer', 'busy') THEN d.no_answer_count + 1
                  WHEN p_kind = 'whatsapp' THEN d.no_answer_count ELSE 0 END;
  v_goal  := CASE p_kind WHEN 'spoke' THEN 'contacted'
                         WHEN 'consultation_booked' THEN 'consultation'
                         WHEN 'stones_shown' THEN 'shown'
                         WHEN 'payment_link_sent' THEN 'payment' END;
  v_floor := CASE p_kind WHEN 'stones_shown' THEN 4 WHEN 'payment_link_sent' THEN 5 END;

  IF p_kind = 'won' THEN
    IF COALESCE(p_value, 0) <= 0 THEN
      RAISE EXCEPTION 'a won deal needs the order amount' USING ERRCODE = '22023';
    END IF;
    v_status := 'won';
  ELSIF p_kind = 'lost' THEN
    IF NULLIF(btrim(p_lost_reason), '') IS NULL THEN
      RAISE EXCEPTION 'a lost deal needs a reason' USING ERRCODE = '22023';
    END IF;
    v_status := 'lost'; v_reason := btrim(p_lost_reason);
  ELSIF p_kind = 'wrong_number' THEN
    v_status := 'lost'; v_reason := 'wrong_number'; v_floor := NULL;
  ELSIF p_kind IN ('no_answer', 'busy') AND v_tries >= 3 THEN
    v_status := 'lost'; v_reason := 'unreachable';
  ELSIF v_next_at IS NULL THEN
    IF p_kind IN ('no_answer', 'busy') THEN
      v_next_at := now() + interval '3 hours';       -- retry is automatic
    ELSE
      RAISE EXCEPTION 'every open lead needs a next step' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Stages only ever move forward from here; the board can move them back.
  SELECT goal.id INTO v_stage
  FROM pipeline_stages goal JOIN pipeline_stages cur ON cur.id = d.stage_id
  WHERE goal.pipeline_id = d.pipeline_id AND goal.key = v_goal AND goal.position > cur.position;

  -- The activity goes in first so the timeline reads: called, then moved.
  INSERT INTO deal_events(deal_id, account_id, event_name, note, metadata, actor_id)
  VALUES (d.id, d.account_id, p_kind, NULLIF(btrim(p_note), ''),
          jsonb_strip_nulls(jsonb_build_object(
            'attempt', CASE WHEN p_kind IN ('no_answer','busy') THEN v_tries END)), auth.uid());

  UPDATE deals SET
    stage_id          = COALESCE(v_stage, stage_id),
    status            = v_status,
    lost_reason       = v_reason,
    value             = CASE WHEN p_kind = 'won' THEN p_value ELSE value END,
    no_answer_count   = v_tries,
    quality_score     = CASE WHEN p_kind = 'wrong_number' THEN 0
                             WHEN v_floor IS NULL THEN quality_score
                             ELSE GREATEST(COALESCE(quality_score, 0), v_floor) END,
    quality_scored_at = CASE WHEN p_kind = 'wrong_number' OR v_floor > COALESCE(quality_score, -1)
                             THEN now() ELSE quality_scored_at END,
    first_response_at = COALESCE(first_response_at,
                          CASE WHEN p_kind NOT IN ('lost', 'reopen') THEN now() END),
    next_follow_up_at = CASE WHEN v_status = 'open' THEN v_next_at END,
    next_follow_up    = CASE WHEN v_status = 'open'
                             THEN COALESCE(NULLIF(btrim(p_next), ''),
                                           CASE WHEN p_kind IN ('no_answer','busy') THEN 'Try again' ELSE 'Follow up' END)
                        END
  WHERE id = d.id;
END $$;

-- 9) Who may call what
REVOKE ALL ON FUNCTION public.ensure_gem_pipeline(UUID)                      FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gem_create_lead_internal(UUID, UUID, JSONB)    FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.log_gem_deal_changes()                         FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_web_lead(UUID, JSONB)                   FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_lead(JSONB)                             FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.log_lead_activity(UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT, NUMERIC, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_web_lead(UUID, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.create_lead(JSONB)           TO authenticated;
GRANT EXECUTE ON FUNCTION public.log_lead_activity(UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT, NUMERIC, TEXT) TO authenticated;
