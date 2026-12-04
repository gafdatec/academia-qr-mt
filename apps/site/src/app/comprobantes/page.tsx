import type { Metadata } from 'next';
import { PageTop } from '@/components/PageTop';
import { ReceiptLookup } from '@/components/receipts/ReceiptLookup';
import { SITE } from '@/content/site';

export const metadata: Metadata = {
  title: 'Consulta tu comprobante | Acadexy',
  description:
    'Consulta y descarga tu factura, boleta o nota de crédito electrónica emitida por Gafda E.I.R.L. (PDF, XML y constancia de SUNAT).',
  alternates: { canonical: '/comprobantes' },
};

/** B33 · buyer's web access to the electronic invoices of Gafda for one year (SEE-Del contribuyente). */
export default function ComprobantesPage() {
  return (
    <>
      <PageTop />
      <main id="contenido" className="signup-page">
        <div className="signup-wrap">
          <header className="signup-head">
            <h1>Consulta tu comprobante</h1>
            <p>
              Descarga la factura, boleta o nota de crédito electrónica que {SITE.legalName} (RUC{' '}
              {SITE.ruc}) emitió a tu nombre. Está disponible durante un año desde su emisión.
            </p>
          </header>
          <div className="signup">
            <ReceiptLookup />
          </div>
        </div>
      </main>
    </>
  );
}
