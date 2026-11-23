import { Button } from '@react-email/button';
import { Section } from '@react-email/section';
import { Text } from '@react-email/text';
import { Details, ddmmyyyy, Layout, styles } from '../layout.js';
import type { AttendancePayload } from '../payloads.js';

/** "Su hijo asistió" — one per student and day, with the overdue-fee alert when there is debt. */
export function AttendanceEmail({
  p,
  portalUrl,
  privacyUrl,
}: {
  p: AttendancePayload;
  portalUrl: string;
  privacyUrl?: string;
}) {
  const student = `${p.studentFirstName} ${p.studentLastName}`;
  const late = p.status === 'LATE';
  return (
    <Layout
      privacyUrl={privacyUrl}
      preview={`${p.studentFirstName} registró asistencia el ${ddmmyyyy(p.sessionDate)}`}
      title="Asistencia registrada"
    >
      <Text style={styles.text}>Hola, {p.guardianFirstName}:</Text>
      <Text style={styles.text}>
        Te informamos que <strong>{student}</strong> registró su asistencia
        {late ? ' (llegó tarde)' : ''}.
      </Text>
      <Details
        rows={[
          ['Fecha', ddmmyyyy(p.sessionDate)],
          ['Hora', p.localTime],
          ['Local', p.siteName],
          ['Grupo', p.groupName],
          ['Estado', late ? 'Tarde' : 'Presente'],
        ]}
      />
      {p.debt.hasOverdue ? (
        <Section style={styles.alert}>
          <Text style={styles.alertText}>
            <strong>Cuota pendiente:</strong> {p.studentFirstName} tiene {p.debt.overdueCharges}{' '}
            {p.debt.overdueCharges === 1 ? 'cuota vencida' : 'cuotas vencidas'} por S/{' '}
            {p.debt.overdueAmount}. Puedes regularizar el pago en la academia.
          </Text>
        </Section>
      ) : null}
      <Button href={portalUrl} style={styles.button}>
        Ver en el portal
      </Button>
    </Layout>
  );
}
