import { Text } from '@react-email/text';
import { ActionButton, Layout, styles } from '../layout.js';
import type { PasswordResetPayload } from '../payloads.js';

export function PasswordResetEmail({ p }: { p: PasswordResetPayload }) {
  return (
    <Layout preview="Enlace para restablecer tu contraseña" title="Restablece tu contraseña">
      <Text style={styles.text}>Hola, {p.firstName}:</Text>
      <Text style={styles.text}>
        Recibimos una solicitud para restablecer la contraseña de tu cuenta. Usa el botón para crear
        una nueva. El enlace vence en {p.expiresInMinutes} minutos y solo sirve una vez.
      </Text>
      <ActionButton href={p.resetUrl}>Crear nueva contraseña</ActionButton>
      <Text style={{ ...styles.text, marginTop: '16px' }}>
        Si no lo solicitaste, ignora este correo: tu contraseña no cambiará.
      </Text>
    </Layout>
  );
}
