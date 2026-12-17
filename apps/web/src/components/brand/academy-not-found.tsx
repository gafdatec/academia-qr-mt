import { PRODUCT } from '@alq/shared';
import { SearchX } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** F40 · a subdomain without an academy (mistyped, or an academy that left). */
export function AcademyNotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-6">
      <SearchX aria-hidden="true" className="size-10 text-accent" />
      <h1 className="text-2xl font-bold text-heading">No encontramos esta academia</h1>
      <p className="text-ink">
        Revisa que la dirección esté bien escrita. Si te la dio tu academia, pídele que te envíe el
        enlace otra vez.
      </p>
      <p className="text-muted">
        ¿Diriges una academia? Puedes probar {PRODUCT.name} gratis desde {PRODUCT.domain}.
      </p>
      <Button asChild className="self-start">
        <a href={`https://${PRODUCT.domain}`}>Ir a {PRODUCT.domain}</a>
      </Button>
    </main>
  );
}
