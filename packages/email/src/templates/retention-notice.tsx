import { Text } from '@react-email/text';
import { ddmmyyyy, Layout, styles } from '../layout.js';
import type { RetentionNoticePayload } from '../payloads.js';

/**
 * B19: tells the SYSTEM_ADMIN, 30 days ahead, how many students who left will be anonymized
 * (Ley 29733: data kept only for the promised period). Counts only, no student names: the
 * link opens the list (F24), behind the sign-in.
 */
export function RetentionNoticeEmail({ p, appUrl }: { p: RetentionNoticePayload; appUrl: string }) {
  const one = p.students === 1;
  const who = one
    ? '1 alumno que dejó la academia'
    : `${p.students} alumnos que dejaron la academia`;
  return (
    <Layout preview={`Datos por anonimizar en ${p.academyName}`} title="Datos por anonimizar">
      <Text style={styles.text}>Hola {p.firstName}:</Text>
      <Text style={styles.text}>
        {who} {one ? 'cumplirá' : 'cumplirán'} el plazo de conservación de {p.studentYears} años
        desde su baja. El {ddmmyyyy(p.anonymizeOn)} se anonimizarán sus datos personales (nombres,
        documento, fecha de nacimiento, foto, cuenta y QR) y los de sus apoderados que no tengan
        otros hijos en la academia.
      </Text>
      <Text style={styles.text}>
        Las asistencias y los pagos se conservan sin datos personales; cada pago guarda el nombre
        del alumno y del apoderado que pagó durante {p.paymentYears} años (plazo tributario).
      </Text>
      <Text style={styles.text}>
        Mira {one ? 'quién es' : 'quiénes son'} en <a href={appUrl}>Datos por anonimizar</a>. Si{' '}
        {one ? 'ese alumno vuelve' : 'alguno vuelve'} a la academia, reactívalo antes de esa fecha.
      </Text>
      <Text style={styles.muted}>
        Lo exige la Ley 29733 de Protección de Datos Personales y así lo indican los documentos
        legales aceptados por {p.academyName}.
      </Text>
    </Layout>
  );
}
