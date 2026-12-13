import { db } from "@/lib/db";
import { requireUser, requireAdmin } from "@/lib/auth/session";
import { withApiHandler } from "@/lib/http/with-api-handler";
import { jsonResponse } from "@/lib/http/json-response";
import { ValidationError, NotFoundError } from "@/lib/http/errors";
import { receiptKey, uploadReceipt, downloadReceipt, deleteReceipt } from "@/lib/blob";
import { setTransactionReceipt } from "@/lib/funds/transactions";
import { assertFundAccess } from "@/lib/auth/fund-access";

type Params = { fundId: string; transactionId: string };

const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;

export const POST = withApiHandler<Params>(async (req, { params }) => {
  const session = await requireAdmin();
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new ValidationError("Expected a multipart/form-data upload with a \"file\" field.");
  if (file.size > MAX_RECEIPT_BYTES) throw new ValidationError("Receipt files are limited to 10 MB.");

  const existing = await db.transaction.findFirst({ where: { id: params.transactionId, fundId: params.fundId } });
  if (existing?.attachmentKey) await deleteReceipt(existing.attachmentKey);

  const key = receiptKey(params.fundId, params.transactionId, file.name);
  await uploadReceipt(key, file);
  const updated = await setTransactionReceipt(db, session, params.fundId, params.transactionId, key);
  return jsonResponse(updated, { status: 201 });
});

export const GET = withApiHandler<Params>(async (_req, { params }) => {
  const session = await requireUser();
  await assertFundAccess(db, session, params.fundId);

  const transaction = await db.transaction.findFirst({ where: { id: params.transactionId, fundId: params.fundId } });
  if (!transaction?.attachmentKey) throw new NotFoundError("This transaction has no receipt.");

  const { body, contentType } = await downloadReceipt(transaction.attachmentKey);
  return new Response(body, { headers: { "Content-Type": contentType ?? "application/octet-stream" } });
});

export const DELETE = withApiHandler<Params>(async (_req, { params }) => {
  const session = await requireAdmin();
  const transaction = await db.transaction.findFirst({ where: { id: params.transactionId, fundId: params.fundId } });
  if (!transaction?.attachmentKey) throw new NotFoundError("This transaction has no receipt.");

  await deleteReceipt(transaction.attachmentKey);
  const updated = await setTransactionReceipt(db, session, params.fundId, params.transactionId, null);
  return jsonResponse(updated);
});
