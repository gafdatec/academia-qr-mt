import { BRAND as ACADEMY, brandPalette } from '@alq/shared';
import { Body } from '@react-email/body';
import { Button } from '@react-email/button';
import { Container } from '@react-email/container';
import { Head } from '@react-email/head';
import { Heading } from '@react-email/heading';
import { Hr } from '@react-email/hr';
import { Html } from '@react-email/html';
import { Preview } from '@react-email/preview';
import { Section } from '@react-email/section';
import { Text } from '@react-email/text';
import { createContext, type ReactNode, useContext } from 'react';

/** WHITE-LABEL: name and color of the academy (packages/shared/src/brand.ts). */
export const BRAND = ACADEMY.name;
const emailColor = (primary: string) => brandPalette(primary).scale['brand-900'] ?? '#121669';
const BRAND_COLOR = emailColor(ACADEMY.primaryColor);

export const styles = {
  text: { color: '#1f2937', fontSize: '15px', lineHeight: '24px', margin: '0 0 12px' },
  muted: { color: '#6b7280', fontSize: '13px', lineHeight: '20px', margin: '0' },
  button: {
    borderRadius: '6px',
    color: '#ffffff',
    display: 'inline-block',
    fontSize: '15px',
    fontWeight: 600,
    padding: '12px 20px',
    textDecoration: 'none',
  },
  alert: {
    backgroundColor: '#fff7ed',
    border: '1px solid #fdba74',
    borderRadius: '6px',
    padding: '12px 16px',
    margin: '8px 0 16px',
  },
  alertText: { color: '#9a3412', fontSize: '14px', lineHeight: '22px', margin: '0' },
  table: { width: '100%', borderCollapse: 'collapse' as const, margin: '0 0 16px' },
  cellLabel: { color: '#6b7280', fontSize: '14px', padding: '4px 12px 4px 0', width: '40%' },
  cellValue: { color: '#111827', fontSize: '14px', fontWeight: 600, padding: '4px 0' },
} as const;

/**
 * B21 (decision 45): true when the API sends a Reply-To (`MAIL_REPLY_TO`, the academy's real
 * address). Set once by `renderEmail` for every template, so no template has to pass it.
 */
export const ReplyContext = createContext(false);

/**
 * B41: name of the academy that sends the email. Default = the installation's brand; a pool
 * passes the academy's. Set once by `renderEmail`, like the reply context.
 */
export const AcademyNameContext = createContext(BRAND);

/**
 * F40: color of the header and buttons, already dark enough for white text. Default = the
 * installation's brand; a pool passes the academy's. Set once by `renderEmail`.
 */
export const BrandColorContext = createContext(BRAND_COLOR);

const HEX = /^#[0-9a-f]{6}$/i;
/** Any hex color of an academy → the header color; anything else → the installation's. */
export function headerColor(primary: string | null | undefined): string {
  return primary && HEX.test(primary) ? emailColor(primary) : BRAND_COLOR;
}

/** Main button of an email, in the color of the academy. */
export function ActionButton({ href, children }: { href: string; children: ReactNode }) {
  const backgroundColor = useContext(BrandColorContext);
  return (
    <Button href={href} style={{ ...styles.button, backgroundColor }}>
      {children}
    </Button>
  );
}

/** Footer line: invite to reply only when the reply really reaches the academy. */
export function footerNote(canReply: boolean, academy: string = BRAND): string {
  return canReply
    ? `Este es un correo automático de ${academy}. Si tienes alguna consulta, responde a este mensaje: le llegará a la academia.`
    : `Este es un correo automático de ${academy}. Por favor, no respondas a este mensaje.`;
}

/**
 * Shared frame of every email: brand header, content and the footer (reply or "do not reply",
 * B21). Emails to
 * families pass `privacyUrl` (B18): the footer links the academy's privacy policy.
 */
export function Layout({
  preview,
  title,
  children,
  privacyUrl,
}: {
  preview: string;
  title: string;
  children: ReactNode;
  privacyUrl?: string;
}) {
  const canReply = useContext(ReplyContext);
  const academy = useContext(AcademyNameContext);
  const color = useContext(BrandColorContext);
  return (
    <Html lang="es">
      <Head />
      <Preview>{preview}</Preview>
      <Body style={{ backgroundColor: '#f3f4f6', fontFamily: 'Arial, Helvetica, sans-serif' }}>
        <Container style={{ maxWidth: '560px', margin: '0 auto', padding: '24px 12px' }}>
          <Section
            style={{
              backgroundColor: color,
              borderRadius: '8px 8px 0 0',
              padding: '16px 24px',
            }}
          >
            <Text style={{ color: '#ffffff', fontSize: '16px', fontWeight: 700, margin: '0' }}>
              {academy}
            </Text>
          </Section>
          <Section
            style={{ backgroundColor: '#ffffff', borderRadius: '0 0 8px 8px', padding: '24px' }}
          >
            <Heading as="h1" style={{ color: '#111827', fontSize: '20px', margin: '0 0 16px' }}>
              {title}
            </Heading>
            {children}
            <Hr style={{ borderColor: '#e5e7eb', margin: '24px 0 12px' }} />
            <Text style={styles.muted}>{footerNote(canReply, academy)}</Text>
            {privacyUrl ? (
              <Text style={styles.muted}>
                Cómo cuidamos tus datos: <a href={privacyUrl}>Política de privacidad</a>
              </Text>
            ) : null}
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

/** Two-column detail rows (label / value). */
export function Details({ rows }: { rows: Array<[string, string]> }) {
  return (
    <table style={styles.table} role="presentation">
      <tbody>
        {rows.map(([label, value]) => (
          <tr key={label}>
            <td style={styles.cellLabel}>{label}</td>
            <td style={styles.cellValue}>{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ddmmyyyy(date: string): string {
  const [y, m, d] = date.split('-');
  return `${d}/${m}/${y}`;
}
