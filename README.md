# RentOS

Rent and electricity books for one building in Bangladesh, with 5 to 20 flats and one owner. It tracks:

- the rent ledger for each tenant (partial payments, advances, deposits, move-in and move-out)
- electricity sub-meter billing from monthly readings
- reconciliation against the main DESCO/DPDC meter bill
- expenses, including recurring ones
- reports, which export to CSV and PDF

The plan and the decisions behind it are in [docs/execution-plan.md](docs/execution-plan.md).

## Stack

| Part | Tools |
| --- | --- |
| App | Next.js 16 (App Router, server actions), React 19, TypeScript (strict) |
| Database | Postgres 17 through Prisma 6 |
| Money | `decimal.js` |
| PDF | `pdfkit` |
| Tests | Vitest, Playwright |

## How the money is kept

- **All money arithmetic is pure functions** in [src/domain/](src/domain/), using decimals and never floats. The server and the browser run the same code, so the live preview in a form matches what gets saved.
- **Nothing is stored twice.** Balances, credit, arrears and recovery rates are computed from the stored rows each time.
- **Charges, payments and allocations are never edited or deleted.** Postgres triggers enforce this. A mistake is fixed with an adjustment charge or by voiding the payment, and both stay on the record.
- **The database enforces the main safety rules:**
  - one rent or electricity charge per tenancy per month
  - one active reading per meter per month
  - a payment reference is used only once
  - a payment can't be allocated beyond its amount or to another tenant's charge
- **The monthly run (`ensureMonth`) can run any number of times safely.** It creates the month's rent charges and recurring expenses, and applies advances. It runs on page load, throttled to once a minute, and from a daily cron job.

## Run it locally

You need Node 24, Docker, and pnpm (via `corepack enable`).

```sh
pnpm install
cp .env.example .env
pnpm db:up          # Postgres 17 in Docker, port 5433
pnpm db:deploy      # apply migrations
pnpm db:seed        # sample building "Nirala Bhaban" with five months of history
pnpm dev            # http://localhost:3000
```

Sign in with `owner@rentos.local` / `rentos-demo`. Set `OWNER_EMAIL` / `OWNER_PASSWORD` before seeding to use your own login.

The sample data is written for 9 December 2026. To show it as of that day, add `RENTOS_TODAY="2026-12-09"` to `.env`.

### Starting with your own building instead of the sample

Skip the seed step and run:

```sh
pnpm owner:set --email you@example.com --password "a long passphrase" --building "Your building name"
```

Then add flats, meters and the electricity rate in **Settings**, and tenants in **Tenants**.

To change the password or email later, run `pnpm owner:set` again without `--building`. This also signs out every session.

## Checks

```sh
pnpm typecheck
pnpm lint
pnpm test   # money and date rules, including the figures from the design prototype
pnpm e2e    # browser tests, see below
```

`pnpm e2e` needs a database called `rentos_test`. Create it once:

```sh
docker compose exec db psql -U rentos -c "CREATE DATABASE rentos_test"
```

Each run wipes and reseeds that database. The setup refuses to run against any database with a different name.

The browser tests cover:

- a partial payment
- the duplicate-payment prompt
- generating a month's electricity bills
- adding a tenant mid-month
- the overview on a 390px phone

CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs all of these on every push and pull request. It also fails if the migrations don't match `prisma/schema.prisma`.

## Deploy (Vercel + Neon)

1. Create a Neon Postgres database in the Singapore region, which is closest to Dhaka. Copy its pooled connection string.
2. Import the repository into Vercel and set these environment variables:
   - `DATABASE_URL`: the Neon connection string
   - `CRON_SECRET`: a long random string
3. Apply the migrations once from your machine:

   ```sh
   DATABASE_URL="<neon url>" pnpm db:deploy
   ```

4. Create the owner and the building:

   ```sh
   DATABASE_URL="<neon url>" pnpm owner:set --email … --password … --building "…"
   ```

5. Deploy. [vercel.json](vercel.json) schedules `/api/cron/daily` at 00:30 Dhaka time to run the monthly run. Vercel sends `CRON_SECRET` as the bearer token.

## Backups

Every money row is permanent, so a backup is a complete history.

- **Neon:** point-in-time restore is built in. Check the retention window on your plan.
- **Your own copy as well:** run this weekly or monthly and keep the file somewhere other than Neon.

  ```sh
  pg_dump "<neon url>" --format=custom --file rentos-$(date +%F).dump
  ```

- **Test a restore before you rely on it.** Restore into a scratch database and open the app against it:

  ```sh
  pg_restore --clean --no-owner -d <scratch url> rentos-YYYY-MM-DD.dump
  ```

## Layout

| Path | Contents |
| --- | --- |
| `src/domain/` | Money, dates, ledger, allocation, electricity, reconciliation, statements, reports. Pure functions with no I/O. |
| `src/server/` | Database access, sign-in, the monthly run, server actions, PDF output |
| `src/app/` | Pages: Overview, Tenants, Electricity, Rent & dues, Expenses, Reports, Settings |
| `src/components/` | Forms, modals and the shared UI |
| `src/sample/` | The sample building, used by the seed and the tests |
| `prisma/` | Schema, migrations (including the hand-written triggers), seed |
| `scripts/` | `set-owner.ts` |
| `tests/domain/` | Unit tests for the money rules |
| `tests/e2e/` | Browser tests |
