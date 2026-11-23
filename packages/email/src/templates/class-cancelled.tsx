import { Text } from '@react-email/text';
import { Details, ddmmyyyy, Layout, styles } from '../layout.js';
import type { ClassCancelledPayload } from '../payloads.js';

export function ClassCancelledEmail({
  p,
  privacyUrl,
}: {
  p: ClassCancelledPayload;
  privacyUrl?: string;
}) {
  return (
    <Layout
      privacyUrl={privacyUrl}
      preview={`Clase del ${ddmmyyyy(p.sessionDate)} cancelada`}
      title="Clase cancelada"
    >
      <Text style={styles.text}>Hola, {p.guardianFirstName}:</Text>
      <Text style={styles.text}>
        La academia canceló la clase de {p.groupName}. Tu hijo tiene una clase de recuperación
        disponible en el mismo local.
      </Text>
      <Details
        rows={[
          ['Fecha', ddmmyyyy(p.sessionDate)],
          ['Local', p.siteName],
          ['Motivo', p.reason],
          ['Recuperación hasta', ddmmyyyy(p.makeupUntil)],
        ]}
      />
    </Layout>
  );
}
