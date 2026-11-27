import type { SignupInput } from '@alq/shared';
import { waLink } from '@/content/site';

/** F32 · what the visitor sees after the signup was mailed to Gafda. */
export function SignupDone({ data, submissionId }: { data: SignupInput; submissionId: string }) {
  const name = data.brand.academyName.replace(/\.+$/, '');
  const ref = submissionId.slice(0, 8);
  const extra = data.startMode === 'PAID' ? ' y el comprobante de pago' : '';
  return (
    <div className="signup-done" role="status">
      <h1>Recibimos los datos de {name}.</h1>
      <p>Código de tu registro: {ref}</p>
      <ol>
        <li>
          Preparamos tu sistema con tu marca y te enviamos el enlace y el acceso del administrador.
        </li>
        <li>Envíanos por WhatsApp tu logo{extra}, si aún no lo hiciste.</li>
        <li>Tu administrador crea locales, horarios, cuotas y carga a tus alumnos.</li>
      </ol>
      <a
        className="btn btn-brand"
        href={waLink(
          `Hola, acabo de registrar ${name} en Acadexy (código ${ref}). Les envío el logo.`,
        )}
        target="_blank"
        rel="noopener"
      >
        Enviar mi logo por WhatsApp
      </a>
    </div>
  );
}
