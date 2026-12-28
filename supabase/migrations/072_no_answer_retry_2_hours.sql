-- 072: retry a lead 2 hours after "No answer" or "Busy" (it was 3 hours).
--
-- Postgres can't edit one line of a function, so this saves the whole of
-- log_lead_activity again. Only the retry time differs from 071.
-- Who may call it stays the same: CREATE OR REPLACE keeps the permissions.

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
      v_next_at := now() + interval '2 hours';       -- retry is automatic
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
