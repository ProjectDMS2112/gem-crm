# Setting up the gemstone CRM

You need Node.js 22.12 or newer, Git, and a free Supabase project (choose the
Mumbai region).

1. **Get the code.** `git clone https://github.com/ProjectDMS2112/gem-crm`,
   `cd gem-crm`, `git switch gem/leads-launch-minimum`, then `npm ci`.
2. **Build the database.** `npx supabase login`, then
   `npx supabase link --project-ref YOUR_REF`, then `npx supabase db push`.
   This runs every file in `supabase/migrations` in order; ours start at `071_gem_leads.sql`.
3. **Fill in the settings.** Copy `.env.example` to `.env.local` and fill in the
   Supabase values and `ENCRYPTION_KEY`. Never share or commit `.env.local`.
4. **Start it.** `npm run dev`, open http://localhost:3000 and sign up. The first
   account you create is the owner.
5. **Connect the website form.** In Supabase's SQL editor run
   `select id, name from accounts;`, put the id in `LEADS_ACCOUNT_ID`, put the
   store's address in `LEADS_ALLOWED_ORIGINS`, and restart.
6. **Add a salesperson.** Settings, then Members, then invite them as Agent.

## How it works

| Table | Holds |
|---|---|
| `contacts` | One row per phone number |
| `deals` | One row per enquiry: stone, budget, score, stage, next step |
| `lead_attribution` | The ad and page that brought them |
| `deal_events` | Everything that happened, in order. Nobody can edit it |

- A second enquiry from the same number joins the open lead.
- Website leads go to the agent with the fewest open leads.
- An open lead can't be saved without a next step.
- "No answer" retries in 2 hours; after 3 tries the lead closes as unreachable.
- Showing stones lifts the score to at least 4, a payment link to 5.

## What the website form sends

`POST /api/leads` with JSON. Needed: `phone`, `consent: true`. Optional: `name`,
`email`, `stone`, `budget`, `message`, `source`, `entry_point`, `landing_page`,
`page_url`, `product_ref`, the `utm_` fields, `gclid`, `fbclid`, `fbc`, `fbp`.
Add a hidden `website` field that people never see: if it is filled in, it's a bot.
The allowed `stone` and `budget` values are in `src/lib/gem/options.ts`.

The visitor limit (10 tries in 10 minutes) is counted per server, so on a host
that runs many copies of the app it is looser than it looks.

## Check your changes

`npm run typecheck`, `npm test`, `npm run lint`. The database rules are tested by
`supabase/ci/gem-leads-checks.sql`, which undoes everything it creates.
