import Link from 'next/link';
import type { ReactNode } from 'react';
import { ProductCredit } from '@/components/brand/product-credit';
import { Wordmark } from '@/components/brand/wordmark';
import { LegalLinks } from '@/components/legal/legal-links';

/**
 * F23 · public legal pages (B18): readable without a session, printable, same tokens and
 * dark mode as the rest of the app. The wordmark goes to `/`, which sends each visitor to
 * their area or to the login page.
 */
export default function LegalLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-surface">
      <header className="border-b border-line print:hidden">
        <div className="mx-auto flex min-h-16 max-w-6xl items-center gap-3 px-4 sm:px-6">
          <Link href="/" className="rounded-lg">
            <Wordmark className="text-xs" />
            <span className="sr-only">: ir al sistema</span>
          </Link>
        </div>
      </header>
      <main id="contenido" className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:py-10">
        {children}
      </main>
      <footer className="border-t border-line print:hidden">
        <div className="mx-auto max-w-6xl px-4 py-4 sm:px-6">
          <LegalLinks />
          <ProductCredit className="mt-1" />
        </div>
      </footer>
    </div>
  );
}
