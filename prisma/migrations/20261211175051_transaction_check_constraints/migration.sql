-- Enforces the transaction-type shape rules from docs/PRD.md section 6.3
-- and docs/DATA-MODEL.md section 4, at the database level, so a direct
-- SQL write can never produce a transaction a form would have rejected.

ALTER TABLE "Transaction" ADD CONSTRAINT "transaction_type_shape" CHECK (
  (type = 'OpeningBalance' AND "contributorId" IS NULL AND "earmarkId" IS NULL AND category IS NULL AND direction IS NULL)
  OR (type = 'Contribution' AND "contributorId" IS NOT NULL AND "earmarkId" IS NULL AND category IS NULL AND direction IS NULL)
  OR (type = 'Interest' AND "contributorId" IS NULL AND "earmarkId" IS NULL AND category IS NULL AND direction IS NULL)
  OR (type = 'Withdrawal' AND "earmarkId" IS NULL AND category IS NOT NULL AND direction IS NULL)
  OR (type = 'EarmarkDeposit' AND "contributorId" IS NOT NULL AND "earmarkId" IS NOT NULL AND category IS NULL AND direction IS NULL)
  OR (type = 'EarmarkRelease' AND "earmarkId" IS NOT NULL AND direction IS NULL)
  OR (type = 'Adjustment' AND direction IS NOT NULL)
);

ALTER TABLE "Transaction" ADD CONSTRAINT "transaction_amount_positive" CHECK (amount > 0);

ALTER TABLE "Transaction" ADD CONSTRAINT "transaction_value_date_not_future" CHECK ("valueDate" <= CURRENT_DATE);
