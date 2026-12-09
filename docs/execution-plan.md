# RentOS execution plan

**Status:** waiting for approval. No application code has been written.
**Date:** 09 Dec 2026
**Design source:** the RentOS prototype artifact (claude.ai artifact `faf753f4-d180-40bc-91af-b467deb078f8`). It holds the clickable demo, and its **Design** tab has the full spec: structure, workflows, screens, data model and rules. This plan turns that spec into ordered, checkable work. Where the two disagree, the prototype's behaviour and figures win.

---

## 1. Gate: before any code

Work starts only after the owner explicitly approves. Four questions are still open. Each has a default the plan will use unless the owner answers differently.

| # | Question | Default if unanswered | What changes if the answer differs |
|---|----------|----------------------|------------------------------------|
| Q1 | Is the main meter prepaid or postpaid? | **Postpaid**: one utility bill per month. | Prepaid: Phase 4 adds a recharge log, and the period's cost is the sum of recharges. Adds about 1 day. |
| Q2 | Who uses the app? | **Owner only**, one login. | A caretaker or family member: Phase 0 adds a `helper` role and a second login, and the audit log shows who did what. Adds about 1 day. |
| Q3 | Do tenants receive statements? | **Yes.** The bill slip is in the design, so the slip and "Copy message" ship in Phase 2–3, and the full PDF statement in Phase 6. | No: the slip moves to Phase 6. |
| Q4 | Fresh app, or revive the old Express API? | **Fresh** Next.js app. The old code stays in git history (`9a837b3^`). | Revive: re-plan Phases 0–2. Not recommended. |

**Gate checklist**
- [ ] Owner approves the prototype as the target design.
- [ ] Q1–Q4 answered, or defaults accepted.
- [ ] Hosting choice confirmed: Vercel + Neon Postgres (recommended) or Render.
- [ ] Real building data available for Phase 7: flats, tenants, rents, deposits, last meter readings, opening balances.

---

## 2. Ground rules for every phase

1. **Money lives in the domain layer.** All arithmetic is in `src/domain` as pure functions using `decimal.js`. UI components and server actions never add or subtract money themselves.
2. **Nothing is stored twice.** Balances, statuses, collected totals and recovery % are computed from four ledgers: charges, payments with allocations, meter readings and expenses.
3. **Money rows are immutable.** Charges, payments and allocations are never updated or deleted. A correction is an adjustment or reversal row with a reason, written in the same transaction as its audit entry.
4. **Round once.** A charge is rounded when it is created, and the rounded amount is stored with the rate and policy used.
5. **Everything is idempotent.** Unique keys on (tenancy, kind, period) and (method, reference), plus a form idempotency key. Running "ensure month" or "generate bills" twice changes nothing.
6. **Every row has `property_id`.** One building now; a second one later must not need a migration.
7. **Display conventions:** Taka with lakh grouping (৳1,64,500), dates as DD MMM YYYY, Asia/Dhaka time zone.
8. **The look follows the prototype:** top tab bar, grey background with white cards, Space Grotesk headings and figures, ৳ from Noto Sans Bengali, plain-language labels.

---

## 3. Stack and layout

Next.js (App Router, server actions) · TypeScript strict · PostgreSQL + Prisma 6 · Tailwind CSS + Radix primitives · decimal.js · zod · Vitest · Playwright · pnpm · GitHub Actions CI.

There is no Redis and no queue. Monthly rent charges come from an idempotent `ensureMonth()` that runs on page load, plus an optional daily cron.

```
src/
  domain/          pure business rules, no I/O, 100% unit-tested
    money.ts       decimal helpers, rounding modes, Taka formatting
    dates.ts       periods, due dates, proration by calendar days
    ledger.ts      balance, open amount, status, overdue
    allocation.ts  oldest-first, manual, overpayment → credit
    electricity.ts units, rate by policy, flags, estimates, break-even
    reconcile.ts   recovery %, net = rateEffect − commonCost
    statements.ts  monthly statement, tenant statement, comparison
  server/          Prisma queries + server actions (validate → domain → write + audit)
  app/             routes: overview, tenants, tenants/[id], electricity,
                   dues, expenses, reports, settings
  components/      design-system components (KpiCard, Pill, Table, Modal, Slip…)
prisma/
  schema.prisma
  seed.ts          Nirala Bhaban sample data from the prototype
tests/
  domain/          Vitest
  e2e/             Playwright
```

---

## 4. Phases

Size: **S** ≈ 1–2 days, **M** ≈ 3–4 days, **L** ≈ 5+ days. Each phase is one branch and one PR, merged only after tests pass and the owner has clicked through a preview deployment.

### Phase 0: Foundation (M)

**Goal:** an empty but deployed shell with the money core tested.

- [ ] Scaffold Next.js + TypeScript strict, Tailwind, ESLint and Prettier.
- [ ] Prisma schema for all entities in the spec's data model (Property, Unit, Meter, Tenant, Tenancy, RentTerm, MeterReading, UtilityBill, BillingPolicy, ElectricityRun, Charge, Payment, Allocation, DepositEntry, Expense, AuditLog, User). Money columns are `NUMERIC(12,2)`, rates `NUMERIC(10,4)`.
- [ ] DB constraints: the unique keys, `CHECK amount > 0`, and the allocation sums enforced in the transaction.
- [ ] Owner sign-in: a single user with a password or magic link, and sessions. Add the helper role if Q2 calls for it.
- [ ] `domain/money.ts`, `domain/dates.ts` with tests.
- [ ] Design tokens and base components copied from the prototype: KPI card, pill, table, modal, tabs, month chips, buttons.
- [ ] App shell: top tab bar, month pill, empty pages for all seven sections.
- [ ] Seed script with the prototype's sample building.
- [ ] CI runs typecheck, lint, Vitest and a Prisma migration check. Preview deploys on every PR.

**Done when:** the shell is deployed, sign-in works, and the money and date tests pass.

### Phase 1: Property and tenants (M)

- [ ] Settings: property details, flats (label, floor, default rent), meters, rent due day.
- [ ] Tenants list: search, Active/Former filter, List/Building toggle.
- [ ] Add tenant: only vacant flats offered, rent pre-filled, deposit = 2 × rent, prorated first-month preview, opening reading pre-filled.
- [ ] Edit tenant, move flat (ends one tenancy and starts another), move out (end date and closing reading).
- [ ] Deposits recorded as `DepositEntry` (held), never as income.
- [ ] Audit log written for every change.

**Done when:** the sample building can be entered and edited, including a flat move and a move-out, without losing history.

### Phase 2: Rent ledger and payments (L)

- [ ] `ensureMonth()`: creates rent charges for each active tenancy and is idempotent.
- [ ] Rent changes through `RentTerm` with an effective month.
- [ ] `domain/allocation.ts`: oldest-first, manual override, overpayment held as advance credit, credit applied automatically to new charges.
- [ ] Record payment modal: amount pre-filled, methods Cash / bKash / Nagad / Bank, reference, allocation preview.
- [ ] Duplicate guards: duplicate reference blocked; same tenant + same amount + same day asks once.
- [ ] Void a payment with a reversal row and a reason.
- [ ] Tenant detail page: figure strip, ledger with running balance, overdue lines marked.
- [ ] Rent & dues page: four KPI cards, one card per flat (overdue first) with earlier-month lines, payments list.
- [ ] Overview, first version: KPI cards, the every-flat table grouped by status with a Record button on each row, Needs your attention.
- [ ] Bill slip with "Copy message", for rent at this stage (Q3).

**Done when:** every partial, advance and arrears case in the sample data shows the same balance as the prototype. That includes Mahmudul ৳6,000 November rent open, Farhana partly paid ৳10,000, and Imran's ৳22,000 credit. The duplicate tests pass.

### Phase 3: Electricity readings and billing (L)

- [ ] Readings table: month chips, previous values pre-filled, Enter moves to the next row, live units and charge.
- [ ] Flags: missing, lower than previous (blocks billing), unusual against the 3-month average. Estimates are marked and replaced by the next actual reading.
- [ ] Billing policies, versioned: fixed rate, actual cost, custom for one month. Rounding mode is part of the policy.
- [ ] Generate: one `ElectricityRun` per period with charges per tenancy. A tenancy that starts or ends mid-period is split at its move-in or move-out reading.
- [ ] Credit applied automatically, and readings locked after generation. A correction creates an adjustment charge with an audit entry.
- [ ] Bill slip gains the electricity lines; the overview table gains the electricity column.

**Done when:** a month's bills are generated from one screen in under two minutes, and a rerun creates nothing. The sample November run reproduces the prototype: **৳23,772 billed**, Imran's electricity paid from credit.

### Phase 4: Utility bill reconciliation (M)

- [ ] Main meter reading and utility bill entry (total, plus optional energy / demand / VAT / other). For a prepaid meter (Q1), a recharge log instead.
- [ ] The utility bill creates its unpaid Expense automatically, with its due date.
- [ ] `domain/reconcile.ts`: units split into tenants / vacant / unallocated, cost per unit, recovery %, net position, net = rateEffect − commonCost.
- [ ] Bill card: real cost per unit, rate charged, break-even rate (`ceil(cost × 4) ÷ 4`), plain-language verdict.
- [ ] Month history table.

**Done when:** the figures match a hand calculation for six sample months. November must show 2,365 kWh, ৳28,940 bill (৳12.24/kWh), **82.1% recovery**, **net −৳5,168** and **break-even ৳12.25**.

### Phase 5: Expenses (S)

- [ ] Expenses list with month chips, total / paid / unpaid strip, and category totals.
- [ ] Editable categories, recurring rules, receipt upload, and one-click Mark paid.
- [ ] Utility bill rows link back to Electricity.

**Done when:** monthly recurring costs appear on their own and the totals match the prototype.

### Phase 6: Reports (M)

- [ ] Monthly statement: billed vs collected, net income vs net cash flow.
- [ ] Electricity analysis, tenant statement and six-month comparison.
- [ ] Copy CSV and Download PDF on every report.

**Done when:** a tenant statement PDF can be sent to a tenant without editing.

### Phase 7: Go-live (S)

- [ ] Import the real building: flats, tenants, deposits, last readings, and an opening balance per tenant as one "opening" adjustment charge or credit.
- [ ] Production database with daily automated backups and a tested restore.
- [ ] Playwright end-to-end tests for the three main flows: record a partial payment, generate bills, add a tenant mid-month.
- [ ] Mobile check at 390px on the owner's phone.
- [ ] Run one real month side by side with the owner's current method before relying on RentOS alone.

**Done when:** one real month closes in RentOS with numbers that match the owner's own records.

---

## 5. Tests to write first

These domain tests are written before the code they cover, in Phases 0–4. The prototype's sample data is the golden fixture.

| Area | Cases |
|------|-------|
| Money | Rounding modes (nearest ৳1, nearest ৳5, up), lakh formatting, no float drift |
| Proration | Mid-month move-in by calendar days (the prototype's mid-December move-in gives **৳16,323**), move-out, 28/30/31-day months |
| Allocation | Oldest-first, manual, exact payment, partial payment, overpayment → credit, credit applied to a new charge |
| Duplicates | Same reference rejected, same-day same-amount warning, `ensureMonth` twice, generate twice |
| Readings | Lower than previous rejected, estimate replaced by actual, meter replacement, flags |
| Electricity | Rate by usage month (৳11.50 to Aug, ৳12.00 from Sep), policies, split at move-in reading |
| Reconciliation | Identity net = rateEffect − commonCost, recovery %, break-even, the November figures above |
| Statements | Monthly totals, tenant statement balance, the 2B slip = **৳10,376** |

---

## 6. Risks

| Risk | Mitigation |
|------|------------|
| Opening balances from the owner's records don't add up | Import each as one labelled opening adjustment and review it with the owner before go-live. |
| Electricity rules differ from the assumptions (billing month, due date, rounding) | All are settings; confirm them with the owner during Phase 3 using a real month. |
| Prepaid meter (Q1) | Recharge log design is ready; the reconciliation identity is unchanged. |
| Scope creep: tenant portal, SMS sending, multiple buildings | Out of scope for v1. The data model already allows multiple properties and a helper role later. |
| Data loss | Immutable money rows, audit log, daily backups and a restore test before go-live. |

---

## 7. Out of scope for v1

Tenant logins, automatic SMS/WhatsApp sending (v1 copies the message), online payment collection, multiple owners, a Bangla interface (slips may be Bangla later), and accounting exports beyond CSV.
