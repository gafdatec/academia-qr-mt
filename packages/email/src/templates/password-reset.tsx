import { Button } from '@react-email/button';
import { Text } from '@react-email/text';
import { Layout, styles } from '../layout.js';
import type { PasswordResetPayload } from '../payloads.js';

export function PasswordResetEmail({ p }: { p: PasswordResetPayload }) {
  return (
    <Layout preview="Enlace para restablecer tu contraseña" title="Restablece tu contraseña">
      <Text style={styles.text}>Hola, {p.firstName}:</Text>
      <Text style={styles.text}>
        Recibimos una solicitud para restablecer la contraseña de tu cuenta. Usa el botón para crear
        una nueva. El enlace vence en {p.expiresInMinutes} minutos y solo sirve una vez.
      </Text>
      <Button href={p.resetUrl} style={styles.button}>
        Crear nueva contraseña
      </Button>
      <Text style={{ ...styles.text, marginTop: '16px' }}>
        Si no lo solicitaste, ignora este correo: tu contraseña no cambiará.
      </Text>
    </Layout>
  );
}
