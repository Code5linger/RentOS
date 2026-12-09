-- CreateEnum
CREATE TYPE "Role" AS ENUM ('OWNER', 'HELPER');

-- CreateEnum
CREATE TYPE "MeterKind" AS ENUM ('MAIN', 'SUB');

-- CreateEnum
CREATE TYPE "ReadingKind" AS ENUM ('ACTUAL', 'ESTIMATED');

-- CreateEnum
CREATE TYPE "PolicyKind" AS ENUM ('FIXED', 'ACTUAL', 'CUSTOM');

-- CreateEnum
CREATE TYPE "Rounding" AS ENUM ('NEAREST_1', 'NEAREST_5', 'UP_1', 'NONE');

-- CreateEnum
CREATE TYPE "ChargeKind" AS ENUM ('RENT', 'ELECTRICITY', 'OTHER', 'ADJUSTMENT', 'OPENING');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'BKASH', 'NAGAD', 'BANK', 'DEPOSIT');

-- CreateEnum
CREATE TYPE "DepositKind" AS ENUM ('HELD', 'DEDUCTED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "ExpenseStatus" AS ENUM ('UNPAID', 'PAID');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'OWNER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Property" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL DEFAULT '',
    "currency" TEXT NOT NULL DEFAULT 'BDT',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Dhaka',
    "rentDueDay" INTEGER NOT NULL DEFAULT 10,
    "graceDays" INTEGER NOT NULL DEFAULT 0,
    "electricityDueDays" INTEGER NOT NULL DEFAULT 7,
    "breakEvenBandPct" DECIMAL(5,2) NOT NULL DEFAULT 5,
    "payToLine" TEXT NOT NULL DEFAULT 'Pay by bKash, Nagad or cash to the owner.',
    "mainMeterLabel" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Property_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Unit" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "floor" INTEGER NOT NULL,
    "defaultRent" DECIMAL(12,2) NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Unit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Meter" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "unitId" TEXT,
    "serial" TEXT NOT NULL,
    "kind" "MeterKind" NOT NULL,
    "installedOn" DATE NOT NULL,
    "openingReading" DECIMAL(12,2) NOT NULL,
    "firstPeriod" CHAR(7) NOT NULL,
    "retiredOn" DATE,

    CONSTRAINT "Meter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Tenant" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "nid" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "preferredMethod" "PaymentMethod" NOT NULL DEFAULT 'CASH',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Tenancy" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "leaseEnd" DATE,
    "billingFrom" CHAR(7) NOT NULL,
    "openingReading" DECIMAL(12,2),
    "closingReading" DECIMAL(12,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Tenancy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RentTerm" (
    "id" TEXT NOT NULL,
    "tenancyId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "effectiveFrom" CHAR(7) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RentTerm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MeterReading" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "meterId" TEXT NOT NULL,
    "period" CHAR(7) NOT NULL,
    "value" DECIMAL(12,2) NOT NULL,
    "readOn" DATE NOT NULL,
    "kind" "ReadingKind" NOT NULL DEFAULT 'ACTUAL',
    "supersededById" TEXT,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MeterReading_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UtilityBill" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "period" CHAR(7) NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "energy" DECIMAL(12,2),
    "demand" DECIMAL(12,2),
    "vat" DECIMAL(12,2),
    "other" DECIMAL(12,2),
    "issuedOn" DATE NOT NULL,
    "dueOn" DATE NOT NULL,
    "expenseId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UtilityBill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillingPolicy" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "kind" "PolicyKind" NOT NULL,
    "rate" DECIMAL(10,4) NOT NULL,
    "rounding" "Rounding" NOT NULL DEFAULT 'NEAREST_1',
    "effectiveFrom" CHAR(7) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ElectricityRun" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "period" CHAR(7) NOT NULL,
    "billPeriod" CHAR(7) NOT NULL,
    "policyKind" "PolicyKind" NOT NULL,
    "rate" DECIMAL(10,4) NOT NULL,
    "rounding" "Rounding" NOT NULL,
    "dueOn" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" TEXT,

    CONSTRAINT "ElectricityRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Charge" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "tenancyId" TEXT NOT NULL,
    "kind" "ChargeKind" NOT NULL,
    "period" CHAR(7) NOT NULL,
    "billPeriod" CHAR(7) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "dueOn" DATE NOT NULL,
    "issuedOn" DATE NOT NULL,
    "label" TEXT NOT NULL,
    "units" DECIMAL(12,2),
    "rate" DECIMAL(10,4),
    "rounding" "Rounding",
    "estimated" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT,
    "sourceId" TEXT,
    "reversesId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Charge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "receivedOn" DATE NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "reference" TEXT,
    "note" TEXT NOT NULL DEFAULT '',
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" TEXT,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentReversal" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" TEXT,

    CONSTRAINT "PaymentReversal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Allocation" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "chargeId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "auto" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Allocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DepositEntry" (
    "id" TEXT NOT NULL,
    "tenancyId" TEXT NOT NULL,
    "kind" "DepositKind" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "date" DATE NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DepositEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseCategory" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "archived" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ExpenseCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecurringExpense" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "dayOfMonth" INTEGER NOT NULL DEFAULT 1,
    "autoPaid" BOOLEAN NOT NULL DEFAULT true,
    "startPeriod" CHAR(7) NOT NULL,
    "endPeriod" CHAR(7),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecurringExpense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "date" DATE NOT NULL,
    "status" "ExpenseStatus" NOT NULL DEFAULT 'UNPAID',
    "paidOn" DATE,
    "dueOn" DATE,
    "recurringId" TEXT,
    "period" CHAR(7),
    "receiptName" TEXT,
    "receiptType" TEXT,
    "receipt" BYTEA,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT,
    "summary" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Unit_propertyId_label_key" ON "Unit"("propertyId", "label");

-- CreateIndex
CREATE INDEX "Meter_propertyId_idx" ON "Meter"("propertyId");

-- CreateIndex
CREATE INDEX "Tenant_propertyId_idx" ON "Tenant"("propertyId");

-- CreateIndex
CREATE INDEX "Tenancy_propertyId_idx" ON "Tenancy"("propertyId");

-- CreateIndex
CREATE INDEX "Tenancy_tenantId_idx" ON "Tenancy"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "RentTerm_tenancyId_effectiveFrom_key" ON "RentTerm"("tenancyId", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "MeterReading_supersededById_key" ON "MeterReading"("supersededById");

-- CreateIndex
CREATE INDEX "MeterReading_meterId_period_idx" ON "MeterReading"("meterId", "period");

-- CreateIndex
CREATE UNIQUE INDEX "UtilityBill_expenseId_key" ON "UtilityBill"("expenseId");

-- CreateIndex
CREATE UNIQUE INDEX "UtilityBill_propertyId_period_key" ON "UtilityBill"("propertyId", "period");

-- CreateIndex
CREATE INDEX "BillingPolicy_propertyId_effectiveFrom_idx" ON "BillingPolicy"("propertyId", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "ElectricityRun_propertyId_period_key" ON "ElectricityRun"("propertyId", "period");

-- CreateIndex
CREATE INDEX "Charge_propertyId_billPeriod_idx" ON "Charge"("propertyId", "billPeriod");

-- CreateIndex
CREATE INDEX "Charge_tenancyId_idx" ON "Charge"("tenancyId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_idempotencyKey_key" ON "Payment"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Payment_propertyId_receivedOn_idx" ON "Payment"("propertyId", "receivedOn");

-- CreateIndex
CREATE INDEX "Payment_tenantId_idx" ON "Payment"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentReversal_paymentId_key" ON "PaymentReversal"("paymentId");

-- CreateIndex
CREATE INDEX "Allocation_paymentId_idx" ON "Allocation"("paymentId");

-- CreateIndex
CREATE INDEX "Allocation_chargeId_idx" ON "Allocation"("chargeId");

-- CreateIndex
CREATE INDEX "DepositEntry_tenancyId_idx" ON "DepositEntry"("tenancyId");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseCategory_propertyId_name_key" ON "ExpenseCategory"("propertyId", "name");

-- CreateIndex
CREATE INDEX "Expense_propertyId_date_idx" ON "Expense"("propertyId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_recurringId_period_key" ON "Expense"("recurringId", "period");

-- CreateIndex
CREATE INDEX "AuditLog_propertyId_at_idx" ON "AuditLog"("propertyId", "at");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Unit" ADD CONSTRAINT "Unit_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Meter" ADD CONSTRAINT "Meter_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Meter" ADD CONSTRAINT "Meter_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tenancy" ADD CONSTRAINT "Tenancy_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tenancy" ADD CONSTRAINT "Tenancy_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tenancy" ADD CONSTRAINT "Tenancy_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RentTerm" ADD CONSTRAINT "RentTerm_tenancyId_fkey" FOREIGN KEY ("tenancyId") REFERENCES "Tenancy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeterReading" ADD CONSTRAINT "MeterReading_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeterReading" ADD CONSTRAINT "MeterReading_meterId_fkey" FOREIGN KEY ("meterId") REFERENCES "Meter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeterReading" ADD CONSTRAINT "MeterReading_supersededById_fkey" FOREIGN KEY ("supersededById") REFERENCES "MeterReading"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UtilityBill" ADD CONSTRAINT "UtilityBill_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UtilityBill" ADD CONSTRAINT "UtilityBill_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillingPolicy" ADD CONSTRAINT "BillingPolicy_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ElectricityRun" ADD CONSTRAINT "ElectricityRun_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Charge" ADD CONSTRAINT "Charge_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Charge" ADD CONSTRAINT "Charge_tenancyId_fkey" FOREIGN KEY ("tenancyId") REFERENCES "Tenancy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentReversal" ADD CONSTRAINT "PaymentReversal_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Allocation" ADD CONSTRAINT "Allocation_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Allocation" ADD CONSTRAINT "Allocation_chargeId_fkey" FOREIGN KEY ("chargeId") REFERENCES "Charge"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepositEntry" ADD CONSTRAINT "DepositEntry_tenancyId_fkey" FOREIGN KEY ("tenancyId") REFERENCES "Tenancy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseCategory" ADD CONSTRAINT "ExpenseCategory_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringExpense" ADD CONSTRAINT "RecurringExpense_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringExpense" ADD CONSTRAINT "RecurringExpense_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ExpenseCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ExpenseCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_recurringId_fkey" FOREIGN KEY ("recurringId") REFERENCES "RecurringExpense"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Rules the database enforces (hand-written; Prisma cannot express these).
-- ---------------------------------------------------------------------------

-- One rent charge and one electricity charge per tenancy per period.
CREATE UNIQUE INDEX "Charge_tenancy_kind_period_key" ON "Charge" ("tenancyId", "kind", "period")
  WHERE "kind" IN ('RENT', 'ELECTRICITY');

-- The same payment reference can never be recorded twice for a method.
CREATE UNIQUE INDEX "Payment_method_reference_key" ON "Payment" ("method", lower("reference"))
  WHERE "reference" IS NOT NULL AND "reference" <> '';

-- One active (not superseded) reading per meter per period.
CREATE UNIQUE INDEX "MeterReading_active_key" ON "MeterReading" ("meterId", "period")
  WHERE "supersededById" IS NULL;

ALTER TABLE "Payment" ADD CONSTRAINT "Payment_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "Allocation" ADD CONSTRAINT "Allocation_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "DepositEntry" ADD CONSTRAINT "DepositEntry_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "RecurringExpense" ADD CONSTRAINT "RecurringExpense_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "UtilityBill" ADD CONSTRAINT "UtilityBill_total_positive" CHECK ("total" > 0);
ALTER TABLE "RentTerm" ADD CONSTRAINT "RentTerm_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "BillingPolicy" ADD CONSTRAINT "BillingPolicy_rate_positive" CHECK ("rate" > 0);
ALTER TABLE "MeterReading" ADD CONSTRAINT "MeterReading_value_nonneg" CHECK ("value" >= 0);
-- Rent and electricity charges are never negative; adjustments and opening balances are never zero.
ALTER TABLE "Charge" ADD CONSTRAINT "Charge_amount_sign" CHECK (
  ("kind" IN ('ADJUSTMENT', 'OPENING') AND "amount" <> 0) OR ("kind" NOT IN ('ADJUSTMENT', 'OPENING') AND "amount" >= 0)
);
ALTER TABLE "Property" ADD CONSTRAINT "Property_due_day" CHECK ("rentDueDay" BETWEEN 1 AND 28);

-- Money rows are immutable: no UPDATE or DELETE on charges, payments or allocations.
CREATE OR REPLACE FUNCTION rentos_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% rows are immutable; record an adjustment or reversal instead', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Charge_immutable" BEFORE UPDATE OR DELETE ON "Charge"
  FOR EACH ROW EXECUTE FUNCTION rentos_immutable();
CREATE TRIGGER "Payment_immutable" BEFORE UPDATE OR DELETE ON "Payment"
  FOR EACH ROW EXECUTE FUNCTION rentos_immutable();
CREATE TRIGGER "Allocation_immutable" BEFORE UPDATE OR DELETE ON "Allocation"
  FOR EACH ROW EXECUTE FUNCTION rentos_immutable();
CREATE TRIGGER "PaymentReversal_immutable" BEFORE UPDATE OR DELETE ON "PaymentReversal"
  FOR EACH ROW EXECUTE FUNCTION rentos_immutable();

-- Allocation sums: Σ per payment ≤ payment amount; Σ per charge ≤ charge amount; same tenant;
-- never against a voided payment.
CREATE OR REPLACE FUNCTION rentos_check_allocation() RETURNS trigger AS $$
DECLARE
  pay_amount NUMERIC; pay_tenant TEXT; charge_amount NUMERIC; charge_tenant TEXT;
  pay_sum NUMERIC; charge_sum NUMERIC;
BEGIN
  SELECT p."amount", p."tenantId" INTO pay_amount, pay_tenant FROM "Payment" p WHERE p."id" = NEW."paymentId" FOR UPDATE;
  SELECT c."amount", t."tenantId" INTO charge_amount, charge_tenant
    FROM "Charge" c JOIN "Tenancy" t ON t."id" = c."tenancyId" WHERE c."id" = NEW."chargeId" FOR UPDATE OF c;
  IF pay_tenant IS DISTINCT FROM charge_tenant THEN
    RAISE EXCEPTION 'Allocation tenant mismatch';
  END IF;
  IF EXISTS (SELECT 1 FROM "PaymentReversal" r WHERE r."paymentId" = NEW."paymentId") THEN
    RAISE EXCEPTION 'Cannot allocate a voided payment';
  END IF;
  SELECT COALESCE(SUM(a."amount"), 0) INTO pay_sum FROM "Allocation" a
    WHERE a."paymentId" = NEW."paymentId";
  IF pay_sum + NEW."amount" > pay_amount THEN
    RAISE EXCEPTION 'Allocations exceed payment amount';
  END IF;
  SELECT COALESCE(SUM(a."amount"), 0) INTO charge_sum FROM "Allocation" a
    JOIN "Payment" p ON p."id" = a."paymentId"
    WHERE a."chargeId" = NEW."chargeId"
      AND NOT EXISTS (SELECT 1 FROM "PaymentReversal" r WHERE r."paymentId" = p."id");
  IF charge_sum + NEW."amount" > charge_amount THEN
    RAISE EXCEPTION 'Allocations exceed charge amount';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Allocation_sums" BEFORE INSERT ON "Allocation"
  FOR EACH ROW EXECUTE FUNCTION rentos_check_allocation();
