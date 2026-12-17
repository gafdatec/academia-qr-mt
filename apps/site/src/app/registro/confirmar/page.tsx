import type { Metadata } from 'next';
import { PageTop } from '@/components/PageTop';
import { ConfirmTrial } from '@/components/signup/ConfirmTrial';

/** F41 · the confirmation email links here with a one-use token in the fragment. */
export const metadata: Metadata = {
  title: 'Crea tu academia | Acadexy',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function ConfirmarPage() {
  return (
    <>
      <PageTop />
      <main id="contenido" className="signup-page">
        <div className="signup-wrap">
          <ConfirmTrial />
        </div>
      </main>
    </>
  );
}
