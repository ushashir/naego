import type { PrismaClient } from "@prisma/client";
import { parseCsv } from "@/lib/csv";
import { parseMoneyShortcut, koboToJson } from "@/lib/money";
import { CreateTransactionSchema, type CreateTransactionInput } from "@/lib/schemas/transaction";
import { ForbiddenError, ValidationError } from "@/lib/http/errors";
import type { AccessTokenPayload } from "@/lib/auth/access-token";
import { createTransaction } from "./transactions";

const REQUIRED_HEADERS = ["type", "valueDate", "amount"];

type ParsedRow = {
  rowNumber: number;
  ok: boolean;
  duplicate: boolean;
  errors: string[];
  record: Record<string, string>;
  input?: CreateTransactionInput;
};

function duplicateKey(contributorId: string | null, amount: bigint, valueDate: Date): string {
  return `${contributorId ?? "none"}|${amount.toString()}|${valueDate.toISOString().slice(0, 10)}`;
}

/**
 * Validates every row through the exact same CreateTransactionSchema a
 * normal POST goes through (so a bad shape is reported the same way
 * either way), resolving a `contributorName` column against the
 * fund's contributors and detecting duplicates (TXN-6: same fund,
 * contributor, amount and date) against both the existing ledger and
 * earlier rows in this same file. Used by both previewImport (dry
 * run) and commitImport, so a dry run's preview is never stale by the
 * time it's committed - commitImport re-parses rather than trusting a
 * client-supplied preview back.
 */
async function parseRows(db: PrismaClient, fundId: string, csvText: string): Promise<ParsedRow[]> {
  const table = parseCsv(csvText.trim());
  if (table.length === 0) throw new ValidationError("The CSV file is empty.");

  const header = table[0]!.map((h) => h.trim());
  for (const required of REQUIRED_HEADERS) {
    if (!header.includes(required)) throw new ValidationError(`Missing required column "${required}".`);
  }

  const contributors = await db.contributor.findMany({ where: { fundId }, select: { id: true, displayName: true } });
  const contributorIdByName = new Map(contributors.map((c) => [c.displayName.toLowerCase(), c.id]));

  const existing = await db.transaction.findMany({ where: { fundId }, select: { contributorId: true, amount: true, valueDate: true } });
  const existingKeys = new Set(existing.map((t) => duplicateKey(t.contributorId, t.amount, t.valueDate)));
  const seenInFile = new Set<string>();

  const results: ParsedRow[] = [];

  for (let i = 1; i < table.length; i++) {
    const cells = table[i]!;
    if (cells.length === 1 && cells[0]!.trim() === "") continue;

    const rowNumber = i + 1;
    const record: Record<string, string> = {};
    header.forEach((h, idx) => {
      record[h] = (cells[idx] ?? "").trim();
    });

    const errors: string[] = [];
    let contributorId: string | undefined;
    if (record.contributorName) {
      const found = contributorIdByName.get(record.contributorName.toLowerCase());
      if (!found) errors.push(`Unknown contributor "${record.contributorName}".`);
      else contributorId = found;
    }

    let amountKobo: bigint | null = null;
    if (!record.amount) {
      errors.push("Missing amount.");
    } else {
      amountKobo = parseMoneyShortcut(record.amount);
      if (amountKobo === null) errors.push(`Could not parse amount "${record.amount}".`);
    }

    let input: CreateTransactionInput | undefined;
    if (errors.length === 0 && amountKobo !== null) {
      const parsed = CreateTransactionSchema.safeParse({
        type: record.type,
        amount: koboToJson(amountKobo),
        direction: record.direction || undefined,
        valueDate: record.valueDate,
        contributorId,
        category: record.category || undefined,
        note: record.note || undefined,
        reference: record.reference || undefined,
      });
      if (!parsed.success) errors.push(...parsed.error.issues.map((issue) => issue.message));
      else input = parsed.data;
    }

    let duplicate = false;
    if (input) {
      const key = duplicateKey(input.contributorId ?? null, input.amount, new Date(input.valueDate));
      duplicate = existingKeys.has(key) || seenInFile.has(key);
      seenInFile.add(key);
    }

    results.push({ rowNumber, ok: errors.length === 0, duplicate, errors, record, input });
  }

  return results;
}

function summarize(rows: ParsedRow[]) {
  return {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- discarding the parsed input (not JSON-safe as-is) is the point
    rows: rows.map(({ input: _input, ...rest }) => rest),
    validCount: rows.filter((r) => r.ok && !r.duplicate).length,
    errorCount: rows.filter((r) => !r.ok).length,
    duplicateCount: rows.filter((r) => r.duplicate).length,
  };
}

export async function previewImport(db: PrismaClient, session: AccessTokenPayload, fundId: string, csvText: string) {
  if (session.role !== "Admin") throw new ForbiddenError();
  const rows = await parseRows(db, fundId, csvText);
  return summarize(rows);
}

/** Only a row marked ok and not a duplicate is written; everything else is skipped, not just previewed. */
export async function commitImport(db: PrismaClient, session: AccessTokenPayload, fundId: string, csvText: string) {
  if (session.role !== "Admin") throw new ForbiddenError();
  const rows = await parseRows(db, fundId, csvText);

  let inserted = 0;
  for (const row of rows) {
    if (row.ok && !row.duplicate && row.input) {
      await createTransaction(db, session, fundId, row.input, null);
      inserted++;
    }
  }

  return { ...summarize(rows), inserted };
}
