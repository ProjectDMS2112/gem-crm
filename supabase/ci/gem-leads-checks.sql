-- Checks for 071_gem_leads. Everything rolls back at the end.
-- psql -v ON_ERROR_STOP=1 -f supabase/ci/gem-leads-checks.sql
BEGIN;
INSERT INTO auth.users(id, email, raw_user_meta_data) VALUES
  ('00000000-0000-4000-8000-0000000000a1', 'owner@ci.test',    '{"full_name":"Owner"}'),
  ('00000000-0000-4000-8000-0000000000a2', 'riya@ci.test',     '{"full_name":"Riya"}'),
  ('00000000-0000-4000-8000-0000000000b1', 'outsider@ci.test', '{"full_name":"Outsider"}');

DO $$
DECLARE
  acc UUID; riya_profile UUID; r JSONB; r2 JSONB; d UUID; row_ deals%ROWTYPE; n INT;
BEGIN
  SELECT account_id INTO acc FROM profiles WHERE user_id = '00000000-0000-4000-8000-0000000000a1';
  UPDATE profiles SET account_id = acc, account_role = 'agent'
    WHERE user_id = '00000000-0000-4000-8000-0000000000a2' RETURNING id INTO riya_profile;

  -- The website creates a lead: assigned to the agent, due now, source kept
  r := create_web_lead(acc, '{"phone":"919812345210","name":"Rahul M","stone_interest":"neelam","budget_band":"35k_60k","message":"5 ratti","attribution":{"entry_point":"callback_form","gclid":"G1","utm_campaign":"neelam"}}');
  d := (r->>'deal_id')::uuid;
  SELECT * INTO row_ FROM deals WHERE id = d;
  ASSERT (r->>'created')::boolean, 'first enquiry creates a lead';
  ASSERT row_.assigned_to = riya_profile, 'web lead goes to the agent';
  ASSERT row_.next_follow_up_at <= now() AND row_.currency = 'INR', 'new lead is due immediately, in INR';
  ASSERT (SELECT gclid = 'G1' AND utm_campaign = 'neelam' FROM lead_attribution WHERE deal_id = d), 'ad click saved';

  -- Same phone again: no duplicate, first ad source kept, missing facts filled
  r2 := create_web_lead(acc, '{"phone":"+91 98123 45210","name":"Someone Else","budget_band":"over_1l","attribution":{"gclid":"G2"}}');
  ASSERT (r2->>'deal_id')::uuid = d AND NOT (r2->>'created')::boolean, 'repeat enquiry reuses the open lead';
  ASSERT (SELECT count(*) FROM contacts WHERE account_id = acc) = 1, 'no duplicate contact';
  ASSERT (SELECT name FROM contacts WHERE account_id = acc) = 'Rahul M', 'name is not overwritten';
  ASSERT (SELECT gclid FROM lead_attribution WHERE deal_id = d) = 'G1', 'first ad keeps the credit';
  ASSERT (SELECT budget_band FROM deals WHERE id = d) = '35k_60k', 'known budget is not overwritten';

  BEGIN PERFORM create_web_lead(acc, '{"phone":"123"}'); RAISE EXCEPTION 'bad phone accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;

  -- Now act as Riya
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000a2', true);

  BEGIN PERFORM log_lead_activity(d, 'spoke', 'talked'); RAISE EXCEPTION 'open lead saved with no next step';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;

  PERFORM log_lead_activity(d, 'no_answer');
  SELECT * INTO row_ FROM deals WHERE id = d;
  ASSERT row_.no_answer_count = 1 AND row_.next_follow_up_at = now() + interval '2 hours', 'no answer retries in 2 hours';
  ASSERT row_.first_response_at IS NOT NULL, 'first response stamped';

  PERFORM log_lead_activity(d, 'spoke', 'Wants Ceylon', now() + interval '1 day', 'Send video');
  SELECT * INTO row_ FROM deals WHERE id = d;
  ASSERT (SELECT key FROM pipeline_stages WHERE id = row_.stage_id) = 'contacted', 'speaking moves the stage';
  ASSERT row_.no_answer_count = 0, 'speaking resets the tries';

  PERFORM log_lead_activity(d, 'stones_shown', NULL, now() + interval '1 day');
  SELECT * INTO row_ FROM deals WHERE id = d;
  ASSERT row_.quality_score = 4, 'stones shown lifts the score to 4';
  ASSERT (SELECT count(*) FROM deal_events WHERE deal_id = d AND event_name = 'lead_qualified') = 1, 'qualified once';

  PERFORM log_lead_activity(d, 'spoke', NULL, now() + interval '1 day');
  ASSERT (SELECT key FROM pipeline_stages s JOIN deals x ON x.stage_id = s.id WHERE x.id = d) = 'shown', 'stage never moves back';

  PERFORM log_lead_activity(d, 'payment_link_sent', NULL, now() + interval '1 hour');
  ASSERT (SELECT count(*) FROM deal_events WHERE deal_id = d AND event_name = 'lead_qualified') = 1, 'still qualified once';
  BEGIN PERFORM log_lead_activity(d, 'won'); RAISE EXCEPTION 'won without an amount';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM log_lead_activity(d, 'won', NULL, NULL, NULL, 76300);
  SELECT * INTO row_ FROM deals WHERE id = d;
  ASSERT row_.status = 'won' AND row_.value = 76300 AND row_.closed_at IS NOT NULL AND row_.next_follow_up_at IS NULL, 'won closes the lead';
  BEGIN PERFORM log_lead_activity(d, 'spoke', NULL, now()); RAISE EXCEPTION 'closed lead still accepts calls';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;

  -- Won customer comes back: a fresh lead on the same contact
  r := create_lead('{"phone":"919812345210","lead_source":"whatsapp"}');
  ASSERT (r->>'created')::boolean AND (SELECT count(*) FROM contacts WHERE account_id = acc) = 1, 'returning customer gets a new lead';
  d := (r->>'deal_id')::uuid;
  PERFORM log_lead_activity(d, 'no_answer'); PERFORM log_lead_activity(d, 'busy'); PERFORM log_lead_activity(d, 'no_answer');
  SELECT * INTO row_ FROM deals WHERE id = d;
  ASSERT row_.status = 'lost' AND row_.lost_reason = 'unreachable', 'three tries, then unreachable';
  PERFORM log_lead_activity(d, 'reopen', NULL, now());
  SELECT * INTO row_ FROM deals WHERE id = d;
  ASSERT row_.status = 'open' AND row_.lost_reason IS NULL AND row_.no_answer_count = 0, 'reopen gives a clean start';

  -- Someone from another account can't touch it
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b1', true);
  BEGIN PERFORM log_lead_activity(d, 'note', 'hi'); RAISE EXCEPTION 'outsider wrote to a lead';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM deals;            ASSERT n = 0, 'outsider sees no deals';
  SELECT count(*) INTO n FROM deal_events;      ASSERT n = 0, 'outsider sees no history';
  SELECT count(*) INTO n FROM lead_attribution; ASSERT n = 0, 'outsider sees no ad data';
  BEGIN PERFORM create_web_lead(acc, '{"phone":"919812345210"}'); RAISE EXCEPTION 'browser called the server-only function';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Even Riya can't rewrite history
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000a2', true);
  SELECT count(*) INTO n FROM deal_events; ASSERT n > 8, 'agent sees the history';
  DELETE FROM deal_events; GET DIAGNOSTICS n = ROW_COUNT; ASSERT n = 0, 'history cannot be deleted';
  RESET ROLE;
  RAISE NOTICE 'gem lead checks passed';
END $$;
ROLLBACK;
