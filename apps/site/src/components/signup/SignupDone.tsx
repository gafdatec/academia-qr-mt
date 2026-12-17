import type { SignupInput } from '@alq/shared';
import { waLink } from '@/content/site';

/** F41 · the pool opened the trial: it only needs the email confirmed. */
export interface OpenedTrial {
  status: 'sent' | 'created';
  url: string;
}

/** F32 · what the visitor sees after the signup was mailed to Gafda. */
export function SignupDone({
  data,
  submissionId,
  trial,
}: {
  data: SignupInput;
  submissionId: string;
  trial: OpenedTrial | null;
}) {
  if (trial) return <TrialOpened data={data} trial={trial} />;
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

function TrialOpened({ data, trial }: { data: SignupInput; trial: OpenedTrial }) {
  const address = trial.url.replace(/^https?:\/\//, '');
  if (trial.status === 'created') {
    return (
      <div className="signup-done" role="status">
        <h1>Tu academia ya está creada.</h1>
        <p>
          Ingresa en {address} con el correo {data.access.adminEmail}. Si todavía no tienes
          contraseña, usa «¿Olvidaste tu contraseña?».
        </p>
        <a className="btn btn-brand" href={`${trial.url}/ingresar`}>
          Ir a mi academia
        </a>
      </div>
    );
  }
  return (
    <div className="signup-done" role="status">
      <h1>Revisa tu correo.</h1>
      <p>
        Enviamos un enlace a <strong>{data.access.adminEmail}</strong> para confirmar que es tuyo.
      </p>
      <ol>
        <li>Abre el correo de Acadexy y toca «Crear mi academia». El enlace vence en 24 horas.</li>
        <li>
          Elige tu contraseña e ingresa en <strong>{address}</strong>.
        </li>
        <li>Crea tus locales, horarios y cuotas, y carga a tus alumnos.</li>
      </ol>
      <p>
        ¿No llegó en unos minutos? Mira en Spam o Promociones. Si te equivocaste de correo, vuelve a
        registrarte con el correcto.
      </p>
      {data.brand.hasLogo ? (
        <a
          className="btn btn-brand"
          href={waLink(`Hola, registré ${data.brand.academyName} (${address}). Les envío el logo.`)}
          target="_blank"
          rel="noopener"
        >
          Enviar mi logo por WhatsApp
        </a>
      ) : null}
    </div>
  );
}
