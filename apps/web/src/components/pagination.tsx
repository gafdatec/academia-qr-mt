import { Button } from '@/components/ui/button';
import { PAGE_SIZES, type PageSize, parsePageSize } from '@/lib/layout/page-size';

/**
 * "Anterior · Página x de y · Siguiente" (hidden when everything fits in one page).
 * F18: with `onPageSizeChange` it also shows the range ("1–25 de 120") and "Mostrar 25/50/100";
 * then it stays visible while there are more rows than the smallest page size.
 */
export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: PageSize) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const sizable = onPageSizeChange !== undefined && total > PAGE_SIZES[0];
  if (pages <= 1 && !sizable) return null;
  const current = Math.min(page, pages);
  const first = total === 0 ? 0 : (current - 1) * pageSize + 1;
  const last = Math.min(total, current * pageSize);
  return (
    <nav
      aria-label="Páginas"
      className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3"
    >
      {sizable ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted">
          <p>
            {first}–{last} de {total}
          </p>
          <label className="inline-flex items-center gap-2">
            Mostrar
            <select
              value={pageSize}
              onChange={(event) => onPageSizeChange(parsePageSize(event.target.value))}
              className="min-h-9 rounded-md border border-field bg-surface px-2 text-sm text-ink pointer-coarse:min-h-11"
            >
              {PAGE_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
            por página
          </label>
        </div>
      ) : null}
      {pages > 1 ? (
        <div className="flex flex-1 items-center justify-between gap-3 sm:flex-none sm:justify-end">
          <Button
            variant="secondary"
            size="sm"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            Anterior
          </Button>
          <p className="text-sm text-muted">
            Página {current} de {pages}
          </p>
          <Button
            variant="secondary"
            size="sm"
            disabled={page >= pages}
            onClick={() => onPageChange(page + 1)}
          >
            Siguiente
          </Button>
        </div>
      ) : null}
    </nav>
  );
}
