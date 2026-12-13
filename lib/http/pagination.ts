/** `?page=&pageSize=&sort=` and `{ items, total, page, pageSize }`, per docs/API.md section 1. */

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

export type PaginationParams = { page: number; pageSize: number; skip: number; take: number };

export function parsePagination(searchParams: URLSearchParams): PaginationParams {
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(searchParams.get("pageSize")) || DEFAULT_PAGE_SIZE));
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

export function paginatedResponse<T>(items: T[], total: number, pagination: PaginationParams) {
  return { items, total, page: pagination.page, pageSize: pagination.pageSize };
}

/** `sort=field` (ascending) or `sort=-field` (descending); only names in allowedFields are honored. */
export function parseSort<Field extends string>(
  searchParams: URLSearchParams,
  allowedFields: readonly Field[],
  fallback: Field,
): { field: Field; direction: "asc" | "desc" } {
  const raw = searchParams.get("sort");
  if (!raw) return { field: fallback, direction: "asc" };

  const direction = raw.startsWith("-") ? "desc" : "asc";
  const field = (raw.startsWith("-") ? raw.slice(1) : raw) as Field;
  if (!allowedFields.includes(field)) return { field: fallback, direction: "asc" };
  return { field, direction };
}
