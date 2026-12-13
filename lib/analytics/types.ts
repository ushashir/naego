import type { FundSettings } from "@/lib/schemas/fund";

export type AnalyticsTxn = {
  id: string;
  type: string;
  amount: bigint;
  direction: string | null;
  valueDate: Date;
  contributorId: string | null;
  earmarkId: string | null;
  category: string | null;
};

export type AnalyticsContributor = { id: string; displayName: string; color: string };

export type AnalyticsEarmark = {
  id: string;
  name: string;
  ownerContributorId: string;
  targetAmount: bigint | null;
  dueDate: Date | null;
  status: string;
};

export type AnalyticsObligation = {
  debtorContributorId: string;
  creditorContributorId: string | null;
  amount: bigint;
  status: string;
  /** Sum of its ObligationSettlement rows; the remaining balance is `amount - settledAmount`. */
  settledAmount: bigint;
};

export type AnalyticsReconciliation = {
  asOfDate: Date;
  statementBalance: bigint;
  computedBalance: bigint;
  difference: bigint;
  note: string | null;
};

export type ComputeAnalyticsInput = {
  transactions: AnalyticsTxn[];
  contributors: AnalyticsContributor[];
  earmarks: AnalyticsEarmark[];
  obligations: AnalyticsObligation[];
  reconciliations: AnalyticsReconciliation[];
  settings: FundSettings;
  from: Date;
  to: Date;
};

export type AnalyticsResponse = {
  from: string;
  to: string;
  kpis: {
    accountBalance: string;
    corePot: string;
    totalContributed: string;
    interestEarned: string;
    effectiveYield: number | null;
    parkedInEarmarks: string;
    earmarkCount: number;
    openObligationsToFund: string;
    openObligationsBetweenContributors: string;
  };
  cumulativeBalance: { date: string; core: string; account: string }[];
  interestPoints: { date: string; amount: string }[];
  monthlyContributions: { month: string; contributorId: string; contributorName: string; amount: string }[];
  cumulativeByContributor: { month: string; contributorId: string; contributorName: string; cumulative: string }[];
  paymentSizes: { contributorId: string; contributorName: string; amount: string; date: string }[];
  earmarks: {
    id: string;
    name: string;
    ownerContributorId: string;
    balance: string;
    target: string | null;
    dueDate: string | null;
    status: string;
    progress: number | null;
  }[];
  byCategory: { category: string; amount: string }[];
  contributors: {
    contributorId: string;
    displayName: string;
    color: string;
    total: string;
    sharePercent: number;
    count: number;
    average: string;
    largest: { amount: string; date: string } | null;
    smallest: { amount: string; date: string } | null;
    lastPaymentDate: string | null;
    monthsWithNoPayment: number;
    attributedInterest: string;
    owes: string;
    owed: string;
  }[];
  insights: string[];
};
