import { Button } from '@react-email/button';
import { Text } from '@react-email/text';
import { ddmmyyyy, Layout, styles } from '../layout.js';
import type { LegalPrivacyUpdatePayload } from '../payloads.js';

/**
 * B18: the academy's privacy policy has a new version (Ley 29733: families are told about the
 * change). One per guardian and version; lists what changed and links the full text.
 */
export function LegalPrivacyUpdateEmail({ p }: { p: LegalPrivacyUpdatePayload }) {
  return (
    <Layout
      privacyUrl={p.privacyUrl}
      preview={`${p.academyName} actualizó su política de privacidad`}
      title="Actualizamos nuestra política de privacidad"
    >
      <Text style={styles.text}>Hola, {p.guardianFirstName}:</Text>
      <Text style={styles.text}>
        {p.academyName} actualizó su política de privacidad, que explica cómo usamos y cuidamos los
        datos de los alumnos y sus familias. La versión {p.version} rige desde el{' '}
        {ddmmyyyy(p.effectiveFrom)}. Estos son los cambios:
      </Text>
      <ul style={{ ...styles.text, paddingLeft: '20px' }}>
        {p.changes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <Button href={p.privacyUrl} style={styles.button}>
        Leer la política completa
      </Button>
      <Text style={{ ...styles.muted, marginTop: '16px' }}>
        No necesitas hacer nada. Si tienes preguntas sobre tus datos, comunícate con la academia.
      </Text>
    </Layout>
  );
}
