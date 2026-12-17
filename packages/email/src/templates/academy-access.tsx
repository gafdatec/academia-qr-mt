import { Text } from '@react-email/text';
import { ActionButton, Details, Layout, styles } from '../layout.js';

export interface AcademyAccessEmailProps {
  firstName: string;
  academyName: string;
  /** https://<slug>.acadexy.app */
  academyUrl: string;
  passwordUrl: string;
  /** Email of the administrator: it is the user name. */
  username: string;
  expiresInHours: number;
}

export function AcademyAccessEmail(p: AcademyAccessEmailProps) {
  return (
    <Layout
      preview={`Elige tu contraseña para ingresar a ${p.academyName}`}
      title="Tu academia ya está lista"
    >
      <Text style={styles.text}>Hola, {p.firstName}:</Text>
      <Text style={styles.text}>
        Tu academia ya tiene su sistema en Acadexy. Elige tu contraseña para ingresar por primera
        vez.
      </Text>
      <Details
        rows={[
          ['Academia', p.academyName],
          ['Dirección', p.academyUrl],
          ['Usuario', p.username],
        ]}
      />
      <ActionButton href={p.passwordUrl}>Elegir mi contraseña</ActionButton>
      <Text style={{ ...styles.text, marginTop: '16px' }}>
        El enlace sirve una sola vez y vence en {p.expiresInHours} horas. Si ya venció, entra a la
        dirección de tu academia y usa la opción para recuperar tu contraseña.
      </Text>
      <Text style={styles.text}>
        Si no esperabas este correo, ignóralo y escríbenos a contacto@acadexy.app.
      </Text>
    </Layout>
  );
}
