import { put, del, head } from "@vercel/blob";

/**
 * Receipts are private in the sense that matters: the real Vercel
 * Blob URL is never given to the browser. A Transaction's
 * `attachmentKey` stores only the blob's pathname; uploads and
 * downloads both go through our own authenticated route handlers
 * (requireAdmin / requireUser + assertFundAccess, same as every other
 * handler), which talk to Blob server-side with BLOB_READ_WRITE_TOKEN.
 * put() itself only offers `access: "public"` at the storage layer -
 * privacy here comes from never publishing that URL, not from a Blob
 * access flag.
 */
export function receiptKey(fundId: string, transactionId: string, filename: string): string {
  const safeName = filename.replace(/[^a-zA-Z0-9.\-_]/g, "_");
  return `receipts/${fundId}/${transactionId}/${Date.now()}-${safeName}`;
}

export async function uploadReceipt(key: string, file: Blob): Promise<void> {
  await put(key, file, { access: "public", addRandomSuffix: false });
}

export async function downloadReceipt(key: string): Promise<{ body: ReadableStream; contentType: string | null }> {
  const meta = await head(key);
  const res = await fetch(meta.url);
  if (!res.ok || !res.body) throw new Error(`Could not fetch receipt blob "${key}".`);
  return { body: res.body, contentType: meta.contentType ?? res.headers.get("content-type") };
}

export async function deleteReceipt(key: string): Promise<void> {
  await del(key);
}
