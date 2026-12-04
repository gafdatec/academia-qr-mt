import { RECEIPTS_PATH, REGISTER_PATH, SITE, WA_DEMO, WA_TRIAL } from '@/content/site';
import { Logo } from './Logo';

export function Footer({ year }: { year: number }) {
  return (
    <>
      <section className="section section-cta" aria-labelledby="cta-title">
        <div className="wrap cta">
          <h2 id="cta-title">Tu próxima clase puede empezar con asistencia automática.</h2>
          <p>Registra tu academia y preparamos tu prueba gratis.</p>
          <div className="hero-ctas">
            <a className="btn btn-brand" href={REGISTER_PATH}>
              Registrar mi academia
            </a>
            <a className="btn btn-ghost" href={WA_TRIAL} target="_blank" rel="noopener">
              Pedirla por WhatsApp
            </a>
            <a className="btn btn-ghost" href={`mailto:${SITE.email}`}>
              Escribir a {SITE.email}
            </a>
          </div>
        </div>
      </section>
      <footer className="footer">
        <div className="wrap footer-grid">
          <div>
            <Logo plate />
            <p className="footer-tag">
              Asistencia con QR, cuotas y portal de familias para academias deportivas.
            </p>
          </div>
          <div>
            <p className="footer-h">Contacto</p>
            <p>
              <a href={WA_DEMO} target="_blank" rel="noopener">
                WhatsApp {SITE.whatsappDisplay}
              </a>
            </p>
            <p>
              <a href={`mailto:${SITE.email}`}>{SITE.email}</a>
            </p>
            <p>{SITE.supportHours}</p>
          </div>
          <div>
            <p className="footer-h">Empresa</p>
            <p>
              {SITE.name} es un producto de {SITE.legalName}
            </p>
            <p>RUC {SITE.ruc}</p>
            <p>{SITE.city}</p>
            <p>
              <a href={RECEIPTS_PATH}>Consulta tu comprobante</a>
            </p>
          </div>
        </div>
        <p className="wrap footer-copy">
          Las fotos de esta página son ilustrativas. © {year} {SITE.legalName}
        </p>
      </footer>
      <a className="wa-float" href={WA_TRIAL} target="_blank" rel="noopener">
        <span className="sr-only">Escríbenos por WhatsApp</span>
        <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" focusable="false">
          <path
            fill="currentColor"
            d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2c0 1.3.9 2.5 1.1 2.7.1.2 1.8 2.8 4.4 3.9 1.6.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z"
          />
        </svg>
      </a>
    </>
  );
}
