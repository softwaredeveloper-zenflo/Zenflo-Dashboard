# Zenflo Solutions - Vehicle & Driver Management Platform

Next.js (App Router) + TypeScript + Tailwind + Supabase (Postgres, Auth) + Drizzle ORM + Resend.

## Status of this code

**Built:** authentication, Admin / Normal User permissions, dashboard, Vehicle Management (with Excel import and status history), Driver Management, Vehicle Assignment, Vehicle Movement with single-approver workflow and emails, Service Tickets (existing 578 tickets + Google Form sync + notification email), Settings, User Management, audit log, email log.

**Not built yet:** Expense Management (needs the real expense Google Form / response sheet first), Reports & Analytics, Excel/CSV exports. They appear in the sidebar as "Next phase".

**Verification so far:** the import, ticket-mapping, assignment, movement and permission logic was run against the real vehicle sheet and ticket responses (25 checks pass). Every file passes a syntax and local-import check. The app has **not** been compiled or run end to end, because that needs `npm install` and your Supabase project. Expect to fix a small number of type or runtime errors on the first `npm run build`; run `npm run typecheck` first.

## Setup

1. Create a Supabase project. Copy `.env.example` to `.env.local` and fill it in.
   - `DATABASE_URL`: Project Settings > Database > Connection string > **Transaction pooler**.
   - Generate two long random strings for `CRON_SECRET` and `SERVICE_FORM_WEBHOOK_SECRET`.
2. Install and create the database:
   ```bash
   npm install
   npm run typecheck
   npm run db:push        # creates all tables from src/db/schema.ts
   npm run db:rls         # locks the tables away from the public Supabase API
   npm run seed:admin     # first Admin, from ADMIN_EMAIL / ADMIN_PASSWORD
   npm run seed:vehicles  # 1,816 vehicles from the Nov 2026 master sheet
   npm run seed:tickets   # 578 existing service tickets (run after vehicles)
   npm run test
   npm run dev
   ```
3. Sign in as the Admin, then:
   - **User Management:** create the logins (Santosh Sir, Sanjay Sir, area managers) and tick each Normal User's permissions.
   - **Settings:** choose the movement approver account and enter the service manager email.
4. **Google Form sync:** follow the header of `docs/google-form-sync.gs` (paste into the response sheet's Apps Script, set two script properties, add the "On form submit" trigger).
5. **Deploy to Vercel:** add the same environment variables. `vercel.json` schedules a daily email retry; on a paid plan change it to every 5-10 minutes.

## Data loaded from your files

Vehicle master (`Zenflo Vehicle Master-NOV` sheet), 1,816 rows, all imported:

| | |
|---|---|
| Total vehicles | 1,816 (1,318 registered, 496 not registered, 2 need review) |
| Deployed | 1,080 = Renting 297 + Leasing 783 |
| Idle | 736 = Fit 61 + Unfit 675 |

How the sheet was mapped (nothing is invented; the full original row is kept in `vehicles.source_data`):

- `Variant` Box / Loader -> category **3-Wheeler**, variant kept as Box / Loader.
- `Business Model` Rental -> Renting, Lease -> Leasing, **"No Client" (448 vehicles, all Idle) -> blank**. A vehicle cannot be set to Deployed until a business model is chosen.
- `Vehicle No.` "Not Registered" -> registration status *Not registered*.
- Two vehicle numbers appear on two chassis each (**TG30T5117**, **HR55AU7563**). The second chassis of each pair is imported without a number and flagged *Needs review*.
- `Parking / Hub`: "Plant" -> hub type Plant, "Customer's own Parking" -> customer parking, "Parking not found" -> not identified. Movement types depend on this.
- The driver columns in the sheet are empty, so **no drivers are loaded**. Add them in Driver Management.
- One vehicle is Deployed + Unfit in the sheet; it is imported as it is.

Service tickets (`Form Responses 1`), 578 rows, all imported with their existing numbers (Zf-0001 to Zf-0578):

- Sheet status Pending -> **Open** (206), Closed -> **Resolved** (372). Technician name and closing date are kept.
- 559 tickets link to a vehicle by chassis number; 19 have a chassis that is not in the vehicle master and show as "Vehicle not in master".
- City and hub are shown exactly as submitted in the form (the form's hub names differ from the master sheet's, e.g. "GGN Sec- 11" vs "Sector -11"), so they are not force-matched.
- New form responses that arrive without a Ticket No. get the next number (Zf-0579 ...).

## Rules worth knowing

- **Dashboard** numbers are `count(*)` queries on the records at request time (`src/lib/stats.ts`). No stored counters.
- **Vehicle status:** Business Model, Deployment Status and Condition are three separate columns, changed only from the vehicle page with a reason; each change writes status history and audit rows. If the vehicle has an active assignment, the user must choose to keep or end it.
- **City / hub** of a vehicle changes when a movement is approved (recorded in the vehicle's status history). Confirming arrival completes the movement.
- **Movement:** raised by chassis number with type (Hub to Hub, Plant to Operation, Operation to Plant, Leasing to Plant), purpose and cost. Type rules are in `src/lib/rules.ts`: Plant movements must start/end at a hub of type Plant; Leasing to Plant needs a Leasing vehicle. One open movement per vehicle.
- **Approval:** only the account chosen in Settings can approve or reject, including over Admins. Email links open the request behind sign-in; nothing is approved by a link.
- **Emails** are written to `email_outbox` in the same transaction as the record and sent after commit, with retries and a log (Settings > Email log).
- **Tickets never touch vehicles.** `tests/ticket-separation.test.ts` fails if ticket code writes to vehicle, assignment or status tables. It is a static check; add a database-backed test once a test database exists.
- **Permissions** are checked in every Server Action and page on the server (`src/lib/auth.ts`); `sql/rls.sql` blocks direct table access through the public Supabase key.

## Layout

```
src/db/schema.ts        all tables
src/lib/                rules, permissions, stats, import, tickets, email, auth
src/actions/            Server Actions (every mutation)
src/app/(app)/          pages
src/app/api/            Google Form webhook, email retry cron
scripts/                seeds and RLS
data/                   your vehicle master and ticket responses as JSON
docs/google-form-sync.gs
```
