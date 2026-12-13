import { signedCoreAmount } from "@/lib/funds/transactions";
import { formatKobo } from "@/lib/money";
import type {
  ComputeAnalyticsInput,
  AnalyticsResponse,
  AnalyticsTxn,
  AnalyticsContributor,
  AnalyticsObligation,
} from "./types";

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function monthKey(d: Date): string {
  return d.toISOString().slice(0, 7);
}

/** Every YYYY-MM between from and to, inclusive. */
function monthsBetween(from: Date, to: Date): string[] {
  const months: string[] = [];
  const cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
  const end = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), 1));
  while (cursor <= end) {
    months.push(monthKey(cursor));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return months;
}

/** Nearest-kobo average; bigint division alone would always round down. */
function averageBigint(total: bigint, count: number): bigint {
  if (count === 0) return 0n;
  const n = BigInt(count);
  return (total + n / 2n) / n;
}

/**
 * Everything the dashboard needs, computed once over one fetch of the
 * fund's rows (docs/DATA-MODEL.md section 8 describes this as a single
 * SQL query with CTEs; this does the same aggregation in TypeScript
 * instead, over one `findMany` per table, which is simpler to write
 * and verify correctly and still comfortably meets the 300ms budget at
 * the documented 10,000-row volume - see tests/integration/analytics.
 * perf.test.ts). Pure and synchronous so it's unit-testable without a
 * database at all.
 */
export function computeAnalytics(input: ComputeAnalyticsInput): AnalyticsResponse {
  const { contributors, earmarks, obligations, reconciliations, settings, from, to } = input;
  const transactions = [...input.transactions]
    .filter((t) => t.valueDate >= from && t.valueDate <= to)
    .sort((a, b) => a.valueDate.getTime() - b.valueDate.getTime() || a.id.localeCompare(b.id));

  const contributorById = new Map(contributors.map((c) => [c.id, c]));
  const contributions = transactions.filter((t) => t.type === "Contribution");

  // --- running balance series (CH-1) and KPI base numbers ---
  let runningCore = 0n;
  const earmarkRunning = new Map<string, bigint>();
  const cumulativeBalance: AnalyticsResponse["cumulativeBalance"] = [];
  const interestPoints: AnalyticsResponse["interestPoints"] = [];
  const coreSamples: bigint[] = [];

  for (const t of transactions) {
    runningCore += signedCoreAmount(t);
    coreSamples.push(runningCore);
    if (t.earmarkId) {
      const delta = t.type === "EarmarkDeposit" ? t.amount : -t.amount;
      earmarkRunning.set(t.earmarkId, (earmarkRunning.get(t.earmarkId) ?? 0n) + delta);
    }
    const totalEarmarkNow = [...earmarkRunning.values()].reduce((s, v) => s + v, 0n);
    cumulativeBalance.push({ date: isoDate(t.valueDate), core: runningCore.toString(), account: (runningCore + totalEarmarkNow).toString() });
    if (t.type === "Interest") interestPoints.push({ date: isoDate(t.valueDate), amount: t.amount.toString() });
  }

  const corePot = runningCore;
  const totalEarmarkBalance = [...earmarkRunning.values()].reduce((s, v) => s + v, 0n);
  const accountBalance = corePot + totalEarmarkBalance;
  const interestEarned = transactions.filter((t) => t.type === "Interest").reduce((s, t) => s + t.amount, 0n);
  const averageCoreBalance = coreSamples.length ? averageBigint(coreSamples.reduce((s, v) => s + v, 0n), coreSamples.length) : 0n;
  const effectiveYield = averageCoreBalance > 0n ? Number(interestEarned) / Number(averageCoreBalance) : null;

  const remaining = (o: AnalyticsObligation) => o.amount - o.settledAmount;
  const openObligations = obligations.filter((o) => o.status !== "Settled");
  const openObligationsToFund = openObligations.filter((o) => o.creditorContributorId === null).reduce((s, o) => s + remaining(o), 0n);
  const openObligationsBetweenContributors = openObligations
    .filter((o) => o.creditorContributorId !== null)
    .reduce((s, o) => s + remaining(o), 0n);

  // --- totals by contributor, for share% and the contributor table ---
  const totalContributed = contributions.reduce((s, t) => s + t.amount, 0n);
  const windowMonths = monthsBetween(from, to);

  function contributorInterest(contributorId: string): bigint {
    if (!settings.attributeInterest) return 0n;
    let attributed = 0n;
    for (const i of transactions.filter((t) => t.type === "Interest")) {
      const upToNow = contributions.filter((c) => c.valueDate <= i.valueDate);
      const totalAtPoint = upToNow.reduce((s, c) => s + c.amount, 0n);
      if (totalAtPoint === 0n) continue;
      const mine = upToNow.filter((c) => c.contributorId === contributorId).reduce((s, c) => s + c.amount, 0n);
      attributed += (i.amount * mine) / totalAtPoint;
    }
    return attributed;
  }

  function contributorStats(c: AnalyticsContributor) {
    const mine = contributions.filter((t) => t.contributorId === c.id);
    const total = mine.reduce((s, t) => s + t.amount, 0n);
    const monthsPaid = new Set(mine.map((t) => monthKey(t.valueDate)));
    const largest = mine.length ? mine.reduce((a, b) => (b.amount > a.amount ? b : a)) : null;
    const smallest = mine.length ? mine.reduce((a, b) => (b.amount < a.amount ? b : a)) : null;
    const lastPayment = mine.length ? mine.reduce((a, b) => (b.valueDate > a.valueDate ? b : a)) : null;
    const owes = openObligations.filter((o) => o.debtorContributorId === c.id).reduce((s, o) => s + remaining(o), 0n);
    const owed = openObligations.filter((o) => o.creditorContributorId === c.id).reduce((s, o) => s + remaining(o), 0n);

    return {
      contributorId: c.id,
      displayName: c.displayName,
      color: c.color,
      total: total.toString(),
      sharePercent: totalContributed > 0n ? Number(total) / Number(totalContributed) : 0,
      count: mine.length,
      average: averageBigint(total, mine.length).toString(),
      largest: largest ? { amount: largest.amount.toString(), date: isoDate(largest.valueDate) } : null,
      smallest: smallest ? { amount: smallest.amount.toString(), date: isoDate(smallest.valueDate) } : null,
      lastPaymentDate: lastPayment ? isoDate(lastPayment.valueDate) : null,
      monthsWithNoPayment: windowMonths.filter((m) => !monthsPaid.has(m)).length,
      attributedInterest: contributorInterest(c.id).toString(),
      owes: owes.toString(),
      owed: owed.toString(),
    };
  }

  const contributorRows = contributors.map(contributorStats);

  // --- CH-2 / CH-4: monthly and cumulative-by-month, per contributor ---
  // Built from one pass over `contributions` into a contributor -> month
  // -> sum map, rather than re-filtering (and re-computing monthKey's
  // toISOString) per contributor per month: at 10,000 rows the naive
  // nested-filter version measured ~280ms on its own, well past the
  // 300ms budget (tests/integration/analytics-perf.test.ts); this is
  // effectively O(contributions + contributors * months).
  const byContributorMonth = new Map<string, Map<string, bigint>>();
  for (const t of contributions) {
    if (!t.contributorId) continue;
    const month = monthKey(t.valueDate);
    const byMonth = byContributorMonth.get(t.contributorId) ?? new Map<string, bigint>();
    byMonth.set(month, (byMonth.get(month) ?? 0n) + t.amount);
    byContributorMonth.set(t.contributorId, byMonth);
  }

  const monthlyContributions: AnalyticsResponse["monthlyContributions"] = [];
  const cumulativeByContributor: AnalyticsResponse["cumulativeByContributor"] = [];
  for (const c of contributors) {
    const byMonth = byContributorMonth.get(c.id);
    let running = 0n;
    for (const month of windowMonths) {
      const sum = byMonth?.get(month) ?? 0n;
      if (sum > 0n) monthlyContributions.push({ month, contributorId: c.id, contributorName: c.displayName, amount: sum.toString() });
      running += sum;
      cumulativeByContributor.push({ month, contributorId: c.id, contributorName: c.displayName, cumulative: running.toString() });
    }
  }

  // --- CH-5: every individual contribution, for a dot-strip distribution ---
  const paymentSizes: AnalyticsResponse["paymentSizes"] = contributions.map((t) => ({
    contributorId: t.contributorId ?? "",
    contributorName: contributorById.get(t.contributorId ?? "")?.displayName ?? "Unknown",
    amount: t.amount.toString(),
    date: isoDate(t.valueDate),
  }));

  // --- CH-6: earmark progress ---
  const earmarkRows: AnalyticsResponse["earmarks"] = earmarks.map((e) => {
    const balance = earmarkRunning.get(e.id) ?? 0n;
    return {
      id: e.id,
      name: e.name,
      ownerContributorId: e.ownerContributorId,
      balance: balance.toString(),
      target: e.targetAmount?.toString() ?? null,
      dueDate: e.dueDate ? isoDate(e.dueDate) : null,
      status: e.status,
      progress: e.targetAmount && e.targetAmount > 0n ? Number(balance) / Number(e.targetAmount) : null,
    };
  });
  const openEarmarkCount = earmarks.filter((e) => e.status === "Open").length;

  // --- CH-7: spending by category ---
  const categoryTotals = new Map<string, bigint>();
  for (const t of transactions.filter((t): t is AnalyticsTxn & { category: string } => t.type === "Withdrawal" && t.category !== null)) {
    categoryTotals.set(t.category, (categoryTotals.get(t.category) ?? 0n) + t.amount);
  }
  const byCategory: AnalyticsResponse["byCategory"] = [...categoryTotals.entries()].map(([category, amount]) => ({
    category,
    amount: amount.toString(),
  }));

  // --- insights strip ---
  const insights: string[] = [];
  const topContributor = [...contributorRows].sort((a, b) => Number(b.total) - Number(a.total))[0];
  if (topContributor && Number(topContributor.total) > 0) {
    insights.push(`${topContributor.displayName} contributed ${Math.round(topContributor.sharePercent * 100)}% of the core pot.`);
  }
  const monthTotals = new Map<string, bigint>();
  for (const t of contributions) {
    const m = monthKey(t.valueDate);
    monthTotals.set(m, (monthTotals.get(m) ?? 0n) + t.amount);
  }
  const topMonth = [...monthTotals.entries()].sort((a, b) => Number(b[1] - a[1]))[0];
  if (topMonth) {
    insights.push(`${topMonth[0]} was the highest month at ${formatKobo(topMonth[1])}.`);
  }
  const latestReconciliation = [...reconciliations].sort((a, b) => b.asOfDate.getTime() - a.asOfDate.getTime())[0];
  if (latestReconciliation && latestReconciliation.difference !== 0n) {
    insights.push(
      `Typed total and computed total differ by ${formatKobo(latestReconciliation.difference < 0n ? -latestReconciliation.difference : latestReconciliation.difference)}.`,
    );
  }

  return {
    from: isoDate(from),
    to: isoDate(to),
    kpis: {
      accountBalance: accountBalance.toString(),
      corePot: corePot.toString(),
      totalContributed: totalContributed.toString(),
      interestEarned: interestEarned.toString(),
      effectiveYield,
      parkedInEarmarks: totalEarmarkBalance.toString(),
      earmarkCount: openEarmarkCount,
      openObligationsToFund: openObligationsToFund.toString(),
      openObligationsBetweenContributors: openObligationsBetweenContributors.toString(),
    },
    cumulativeBalance,
    interestPoints,
    monthlyContributions,
    cumulativeByContributor,
    paymentSizes,
    earmarks: earmarkRows,
    byCategory,
    contributors: contributorRows,
    insights,
  };
}
