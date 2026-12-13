/**
 * Seeds the two demo funds from docs/PRD.md section 10 / the build
 * prompt section 7. Expects a fresh, migrated, empty database: it does
 * not try to be idempotent against existing rows (a fresh Neon branch or
 * a fresh Testcontainers database, both described in docs/TESTING.md,
 * are the only cases this needs to handle).
 *
 * Runs as a one-off script, not through a route handler, so it writes
 * directly rather than going through lib/db/audit.ts's recordAudit():
 * there is no request, actor, or handler transaction to attach an audit
 * row to, and LOG-1's guarantee is about real user actions, not fixture
 * loading.
 */
import { fileURLToPath } from "node:url";
import { hash } from "@node-rs/argon2";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const SEED_RENT_EARMARK = process.env.SEED_RENT_EARMARK !== "false";

/** Axa's amounts are given in thousands of naira; this project's money unit is kobo. */
function kFromThousands(thousandsOfNaira: number): bigint {
  return BigInt(Math.round(thousandsOfNaira * 1000 * 100));
}

/** Providus's amounts are given in plain naira (confirmed directly, see docs/PRD.md section 10). */
function koboFromNaira(naira: number): bigint {
  return BigInt(Math.round(naira * 100));
}

function date(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

export async function seedAxaMansard(db: PrismaClient, adminId: string) {
  const fund = await db.fund.create({
    data: {
      name: "Axa Mansard Savings",
      institution: "Axa Mansard",
      currency: "NGN",
      style: "PooledSavings",
      startDate: date("2026-04-01"),
      settings: {
        allowEarmarks: true,
        allowObligations: true,
        attributeInterest: false,
        allowOverdraft: false,
        categories: [],
      },
      createdBy: adminId,
    },
  });

  const bunmi = await db.contributor.create({
    data: { fundId: fund.id, displayName: "Bunmi", color: "#2563eb", createdBy: adminId },
  });
  const usha = await db.contributor.create({
    data: { fundId: fund.id, displayName: "Usha", color: "#16a34a", createdBy: adminId },
  });

  // Monthly totals from docs/PRD.md section 10 / build prompt section 7,
  // entered as one Contribution row per person per month, dated the last
  // day of the month (dateApproximate: true), except December: the
  // sandbox's clock is genuinely 2026-12-11, and TXN-7 forbids a future
  // valueDate, so December's row and the reconciliation below use
  // 2026-12-10 instead of the 31st.
  const monthly: { month: string; bunmi?: number; usha?: number; interest?: number }[] = [
    { month: "2026-04-30", bunmi: 50, usha: 110 },
    { month: "2026-05-31", bunmi: 120, usha: 150 },
    { month: "2026-06-30", bunmi: 100, usha: 115, interest: 11 },
    { month: "2026-07-31", bunmi: 300, usha: 145 },
    { month: "2026-08-31", bunmi: 541, usha: 125 },
    { month: "2026-09-30", bunmi: 300, usha: 110 },
    { month: "2026-10-31", bunmi: 100, usha: 400, interest: 63 },
    { month: "2026-11-30", bunmi: 700, usha: 135 },
    { month: "2026-12-10", bunmi: 100 },
  ];

  for (const row of monthly) {
    const valueDate = date(row.month);
    if (row.bunmi) {
      await db.transaction.create({
        data: {
          fundId: fund.id,
          type: "Contribution",
          amount: kFromThousands(row.bunmi),
          valueDate,
          dateApproximate: true,
          contributorId: bunmi.id,
          createdBy: adminId,
        },
      });
    }
    if (row.usha) {
      await db.transaction.create({
        data: {
          fundId: fund.id,
          type: "Contribution",
          amount: kFromThousands(row.usha),
          valueDate,
          dateApproximate: true,
          contributorId: usha.id,
          createdBy: adminId,
        },
      });
    }
    if (row.interest) {
      await db.transaction.create({
        data: {
          fundId: fund.id,
          type: "Interest",
          amount: kFromThousands(row.interest),
          valueDate,
          dateApproximate: true,
          createdBy: adminId,
        },
      });
    }
  }

  // Reconciliation: the typed total from chat (3,680k) vs. the computed
  // total from the monthly table (3,675k). See docs/PRD.md section 10,
  // open question 1 - this is deliberately left as an open discrepancy
  // for the dashboard's insight strip to surface, not resolved here.
  await db.reconciliation.create({
    data: {
      fundId: fund.id,
      asOfDate: date("2026-12-10"),
      statementBalance: kFromThousands(3680),
      computedBalance: kFromThousands(3675),
      difference: kFromThousands(5),
      note: "Typed total in chat ledger; check against statement.",
      createdBy: adminId,
    },
  });

  if (SEED_RENT_EARMARK) {
    const earmark = await db.earmark.create({
      data: {
        fundId: fund.id,
        ownerContributorId: usha.id,
        name: "Usha's rent",
        createdBy: adminId,
      },
    });

    await db.transaction.create({
      data: {
        fundId: fund.id,
        type: "EarmarkDeposit",
        amount: kFromThousands(310),
        valueDate: date("2026-10-31"),
        dateApproximate: true,
        contributorId: usha.id,
        earmarkId: earmark.id,
        createdBy: adminId,
      },
    });
    await db.transaction.create({
      data: {
        fundId: fund.id,
        type: "EarmarkDeposit",
        amount: kFromThousands(600),
        valueDate: date("2026-11-30"),
        dateApproximate: true,
        contributorId: usha.id,
        earmarkId: earmark.id,
        createdBy: adminId,
      },
    });
    await db.transaction.create({
      data: {
        fundId: fund.id,
        type: "EarmarkRelease",
        amount: kFromThousands(535),
        // No exact date given; placed after both deposits and before the
        // sandbox's current date (2026-12-11).
        valueDate: date("2026-12-05"),
        dateApproximate: true,
        contributorId: usha.id,
        earmarkId: earmark.id,
        createdBy: adminId,
      },
    });

    await db.obligation.create({
      data: {
        fundId: fund.id,
        debtorContributorId: usha.id,
        creditorContributorId: null,
        amount: kFromThousands(140),
        reason: "rent money",
        incurredOn: date("2026-10-31"),
        createdBy: adminId,
      },
    });
  }
}

export async function seedProvidus(db: PrismaClient, adminId: string) {
  const fund = await db.fund.create({
    data: {
      name: "Providus Bank Savings",
      institution: "Providus Bank",
      currency: "NGN",
      style: "SharedWallet",
      // No start date given in the source data; chosen to keep every
      // transaction safely before the sandbox's current date (2026-12-11).
      startDate: date("2026-01-01"),
      settings: {
        allowEarmarks: false,
        allowObligations: true,
        attributeInterest: false,
        allowOverdraft: false,
        categories: ["Transfers", "Education", "Subscriptions", "Food"],
      },
      createdBy: adminId,
    },
  });

  const bunmi = await db.contributor.create({
    data: { fundId: fund.id, displayName: "Bunmi", color: "#2563eb", createdBy: adminId },
  });

  const openingDate = date("2026-01-01");
  // No day-level dates were given for these rows either; grouped on one
  // date, consistent with how little granularity the source data has.
  const activityDate = date("2026-01-31");

  await db.transaction.create({
    data: {
      fundId: fund.id,
      type: "OpeningBalance",
      amount: koboFromNaira(82_140),
      valueDate: openingDate,
      dateApproximate: true,
      createdBy: adminId,
    },
  });

  await db.transaction.create({
    data: {
      fundId: fund.id,
      type: "Contribution",
      amount: koboFromNaira(20_240),
      valueDate: activityDate,
      dateApproximate: true,
      contributorId: bunmi.id,
      createdBy: adminId,
    },
  });

  const withdrawals: { amount: number; category: string; note: string }[] = [
    { amount: 2_000, category: "Transfers", note: "Transfer to Precious" },
    { amount: 55_000, category: "Education", note: "French A1 part 2" },
    { amount: 6_800, category: "Subscriptions", note: "Netflix and YouTube" },
    { amount: 5_200, category: "Education", note: "French textbooks" },
    { amount: 4_400, category: "Food", note: "Food" },
  ];

  for (const w of withdrawals) {
    await db.transaction.create({
      data: {
        fundId: fund.id,
        type: "Withdrawal",
        amount: koboFromNaira(w.amount),
        valueDate: activityDate,
        dateApproximate: true,
        category: w.category,
        note: w.note,
        createdBy: adminId,
      },
    });
  }

  // "4,400 food refund, open" (build prompt section 7) doesn't say who
  // owes whom; read here as Bunmi, the fund's only known contributor,
  // owing the fund a refund for the food withdrawal above.
  await db.obligation.create({
    data: {
      fundId: fund.id,
      debtorContributorId: bunmi.id,
      creditorContributorId: null,
      amount: koboFromNaira(4_400),
      reason: "food refund",
      incurredOn: activityDate,
      createdBy: adminId,
    },
  });
}

async function main() {
  const adminEmail = process.env.ADMIN_EMAIL ?? "admin@example.com";
  const adminPassword = process.env.ADMIN_PASSWORD ?? "change-me-now";

  const admin = await prisma.user.create({
    data: {
      email: adminEmail,
      passwordHash: await hash(adminPassword),
      role: "Admin",
      mustChangePassword: true,
    },
  });

  await seedAxaMansard(prisma, admin.id);
  await seedProvidus(prisma, admin.id);

  console.log(`Seeded admin user ${adminEmail} and two funds.`);
}

// Only run as the seed script itself (`pnpm db:seed`), not when
// tests/integration/analytics.test.ts imports seedAxaMansard/
// seedProvidus: importing used to also run this unconditionally,
// which tried to create its own Neon-adapter-less PrismaClient and
// failed with a (harmless but noisy) "DATABASE_URL not found" error.
if (fileURLToPath(import.meta.url) === process.argv[1]) {
  main()
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
