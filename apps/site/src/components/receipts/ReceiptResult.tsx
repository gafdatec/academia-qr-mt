'use client';

import {
  dmy,
  printedNumber,
  RECEIPT_MIME,
  RECEIPT_TYPE_NAMES,
  type ReceiptFileKind,
  type ReceiptView,
  receiptFileBytes,
  receiptFileName,
  soles,
} from '@/lib/receipt-lookup';

const FILES: { kind: ReceiptFileKind; label: string }[] = [
  { kind: 'pdf', label: 'Descargar PDF' },
  { kind: 'xml', label: 'Descargar XML' },
  { kind: 'cdr', label: 'Descargar constancia de SUNAT (CDR)' },
];

/** Saves one file of the answer from memory (temporary object URL; nothing is stored). */
function download(r: ReceiptView, kind: ReceiptFileKind): void {
  const bytes = receiptFileBytes(r, kind);
  if (!bytes) return;
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: RECEIPT_MIME[kind] }));
  const a = document.createElement('a');
  a.href = url;
  a.download = receiptFileName(r, kind);
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** B33 · the document found: data as text (React), downloads and its notices. */
export function ReceiptResult({ receipt, onBack }: { receipt: ReceiptView; onBack: () => void }) {
  const title = `${RECEIPT_TYPE_NAMES[receipt.type]} ${printedNumber(receipt.series, receipt.number)}`;
  return (
    <section className="s-card receipt-card" aria-labelledby="receipt-title">
      <h2 id="receipt-title">{title}</h2>
      {receipt.environment === 'BETA' ? (
        <p className="receipt-note receipt-warn">
          Documento de PRUEBA del entorno beta de SUNAT: no tiene valor legal.
        </p>
      ) : null}
      {receipt.cancelledBy ? (
        <p className="receipt-note receipt-warn">
          Este comprobante fue anulado por la nota de crédito{' '}
          {printedNumber(receipt.cancelledBy.series, receipt.cancelledBy.number)}.
        </p>
      ) : null}
      <dl className="receipt-data">
        <dt>Emisor</dt>
        <dd>
          {receipt.issuer.name} · RUC {receipt.issuer.ruc}
        </dd>
        <dt>Cliente</dt>
        <dd>{receipt.customerName}</dd>
        <dt>Fecha de emisión</dt>
        <dd>{dmy(receipt.issueDate)}</dd>
        {receipt.reference ? (
          <>
            <dt>Documento que modifica</dt>
            <dd>{printedNumber(receipt.reference.series, receipt.reference.number)}</dd>
          </>
        ) : null}
        <dt>Detalle</dt>
        <dd>{receipt.description}</dd>
        <dt>Importe total</dt>
        <dd className="receipt-total">{soles(receipt.totalCents)}</dd>
        <dt>Estado en SUNAT</dt>
        <dd>{receipt.status === 'OBSERVED' ? 'Aceptado con observaciones' : 'Aceptado'}</dd>
      </dl>
      <div className="s-actions">
        {FILES.filter((f) => receipt.files[f.kind]).map((f) => (
          <button
            key={f.kind}
            type="button"
            className={f.kind === 'pdf' ? 'btn btn-brand' : 'btn btn-ghost-ink'}
            onClick={() => download(receipt, f.kind)}
          >
            {f.label}
          </button>
        ))}
      </div>
      <p className="s-contact">
        Disponible en esta página hasta el {dmy(receipt.availableUntil)}. Guarda tus archivos: el
        XML con la constancia de SUNAT es el comprobante electrónico.
      </p>
      <button type="button" className="btn btn-ghost-ink receipt-back" onClick={onBack}>
        Consultar otro comprobante
      </button>
    </section>
  );
}
