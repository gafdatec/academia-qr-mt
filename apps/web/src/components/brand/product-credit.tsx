import { APP_VERSION, PRODUCT } from '@alq/shared';
import { cn } from '@/lib/utils';

const SITE_LABEL = `${PRODUCT.name}.app`;

/**
 * "Un producto de Acadexy.app · Versión 1.0.0" on the login and account screens, the staff menu,
 * the family portal and the legal pages, whatever the brand of the academy. `onBrand`: light text
 * for the brand-color menu.
 */
export function ProductCredit({ className, onBrand }: { className?: string; onBrand?: boolean }) {
  return (
    <p
      data-testid="product-credit"
      className={cn('text-xs', onBrand ? 'text-brand-100' : 'text-muted', className)}
    >
      Un producto de{' '}
      <a
        href={`https://${PRODUCT.domain}`}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(
          'inline-flex items-center font-semibold underline-offset-4 hover:underline pointer-coarse:min-h-11',
          onBrand ? 'text-white focus-visible:outline-white' : 'text-heading',
        )}
      >
        {SITE_LABEL}
        <span className="sr-only"> (se abre en otra pestaña)</span>
      </a>{' '}
      {onBrand ? (
        <span className="block">Versión {APP_VERSION}</span>
      ) : (
        <span className="whitespace-nowrap">· Versión {APP_VERSION}</span>
      )}
    </p>
  );
}
