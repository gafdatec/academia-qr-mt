import { Section } from '@react-email/section';
import { Text } from '@react-email/text';
import { Details, ddmmyyyy, Layout, styles } from '../layout.js';
import type { PaymentOverduePayload } from '../payloads.js';

/** B13: debt reminder sent by hand by the academy (one per student and day). */
export function PaymentOverdueEmail({
  p,
  portalUrl,
  privacyUrl,
}: {
  p: PaymentOverduePayload;
  portalUrl: string;
  privacyUrl?: string;
}) {
  const student = `${p.studentFirstName} ${p.studentLastName}`;
  return (
    <Layout
      privacyUrl={privacyUrl}
      preview={`Pago pendiente de ${student}: S/ ${p.totalOverdue}`}
      title="Pago pendiente"
    >
      <Text style={styles.text}>Hola, {p.guardianFirstName}:</Text>
      <Text style={styles.text}>
        Te recordamos que {student} tiene pagos vencidos en {p.siteName}.
      </Text>
      <Section style={styles.alert}>
        <Text style={styles.alertText}>Total vencido: S/ {p.totalOverdue}</Text>
      </Section>
      <Details
        rows={p.items.map((item): [string, string] => [
          `${item.description} (venció el ${ddmmyyyy(item.dueDate)})`,
          `S/ ${item.amount}`,
        ])}
      />
      <Text style={styles.text}>
        Puedes pagar en el local{p.sitePhone ? ` o coordinar al ${p.sitePhone}` : ''}. Si ya
        pagaste, no tomes en cuenta este mensaje.
      </Text>
      <Text style={styles.muted}>
        El detalle de tus cuotas está en el portal de familias: {portalUrl}
      </Text>
    </Layout>
  );
}
