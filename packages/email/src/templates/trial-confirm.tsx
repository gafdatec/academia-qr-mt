import { Text } from '@react-email/text';
import { ActionButton, Details, Layout, styles } from '../layout.js';

export interface TrialConfirmEmailProps {
  firstName: string;
  academyName: string;
  /** https://<slug>.acadexy.app */
  academyUrl: string;
  confirmUrl: string;
  trialDays: number;
  expiresInHours: number;
}

export function TrialConfirmEmail(p: TrialConfirmEmailProps) {
  return (
    <Layout
      preview={`Confirma tu correo y empieza la prueba de ${p.academyName}`}
      title="Confirma tu correo para crear tu academia"
    >
      <Text style={styles.text}>Hola, {p.firstName}:</Text>
      <Text style={styles.text}>
        Con un clic creamos tu academia y empieza tu prueba gratis de {p.trialDays} días. Luego
        eliges tu contraseña y ya puedes ingresar.
      </Text>
      <Details
        rows={[
          ['Academia', p.academyName],
          ['Dirección', p.academyUrl],
        ]}
      />
      <ActionButton href={p.confirmUrl}>Crear mi academia</ActionButton>
      <Text style={{ ...styles.text, marginTop: '16px' }}>
        El enlace vence en {p.expiresInHours} horas. Guarda la dirección de tu academia: la usarán
        tu personal y las familias.
      </Text>
      <Text style={styles.text}>
        Si no pediste esta prueba, ignora este correo: no se creará nada y borraremos los datos.
      </Text>
    </Layout>
  );
}
