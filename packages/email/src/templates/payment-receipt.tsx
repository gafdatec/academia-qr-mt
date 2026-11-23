import { Text } from '@react-email/text';
import { Details, ddmmyyyy, Layout, styles } from '../layout.js';
import type { PaymentReceiptPayload } from '../payloads.js';

const METHODS: Record<string, string> = {
  CASH: 'Efectivo',
  YAPE: 'Yape',
  PLIN: 'Plin',
  BANK_TRANSFER: 'Transferencia',
  CARD: 'Tarjeta',
  OTHER: 'Otro',
};

export function PaymentReceiptEmail({
  p,
  privacyUrl,
}: {
  p: PaymentReceiptPayload;
  privacyUrl?: string;
}) {
  return (
    <Layout
      privacyUrl={privacyUrl}
      preview={`Recibo ${p.receiptNumber}: S/ ${p.amount}`}
      title="Pago recibido"
    >
      <Text style={styles.text}>Hola, {p.guardianFirstName}:</Text>
      <Text style={styles.text}>
        Registramos el pago de {p.studentFirstName} {p.studentLastName}. Gracias.
      </Text>
      <Details
        rows={[
          ['Recibo', p.receiptNumber],
          ['Fecha', ddmmyyyy(p.paidOn)],
          ['Monto', `S/ ${p.amount}`],
          ['Método', METHODS[p.method] ?? p.method],
          ['Local', p.siteName],
          ...p.allocations.map((a): [string, string] => [a.description, `S/ ${a.amount}`]),
        ]}
      />
    </Layout>
  );
}
