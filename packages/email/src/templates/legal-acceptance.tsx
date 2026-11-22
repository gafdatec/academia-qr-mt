import { Text } from '@react-email/text';
import { Details, ddmmyyyy, Layout, styles } from '../layout.js';
import type { LegalAcceptancePayload } from '../payloads.js';

/**
 * B17 (decision 37): proof that the academy accepted the legal documents, sent to the academy
 * contact email with a copy to Gafda. Lists each document with its version and SHA-256 and a
 * link to the exact accepted copy (SYSTEM_ADMIN session needed).
 */
export function LegalAcceptanceEmail({ p }: { p: LegalAcceptancePayload }) {
  const at = p.acceptedAt;
  return (
    <Layout
      preview={`Constancia de aceptación de documentos de ${p.academyName}`}
      title="Constancia de aceptación"
    >
      <Text style={styles.text}>
        {p.acceptedBy} aceptó en nombre de {p.legalName} ({p.customerDocument}) los siguientes
        documentos de la plataforma de asistencia de {p.academyName}, el {ddmmyyyy(at.slice(0, 10))}{' '}
        a las {at.slice(11, 16)} (hora UTC):
      </Text>
      <Details
        rows={p.documents.map((d): [string, string] => [
          `${d.title} (versión ${d.version})`,
          d.sha256,
        ])}
      />
      {p.documents.map((d) => (
        <Text key={d.url} style={styles.text}>
          <a href={d.url}>Descargar copia: {d.title}</a>
        </Text>
      ))}
      <Text style={styles.muted}>
        El código SHA-256 identifica el texto exacto aceptado. Guarda este correo como constancia.
      </Text>
    </Layout>
  );
}
