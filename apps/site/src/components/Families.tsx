import { Photo } from './Photo';

/** The email a guardian gets (sample text; the real one is the B11 attendance template). */
export function Families() {
  return (
    <section className="section section-families" aria-labelledby="families-title">
      <div className="wrap families">
        <div className="families-copy">
          <h2 id="families-title">Los padres saben que su hijo llegó.</h2>
          <p>
            Cada llegada envía un correo al apoderado con la hora y la sede. Menos llamadas
            preguntando “¿ya entró?” y más confianza en tu academia.
          </p>
          <ul className="ticks">
            <li>Un correo por día al apoderado principal</li>
            <li>Portal con horarios, asistencias y el QR de cada hijo</li>
            <li>La próxima fecha de pago, a la vista de la familia</li>
          </ul>
        </div>
        <figure className="families-visual">
          <Photo
            id="apoderada"
            shape="tall"
            className="families-photo"
            sizes="(max-width: 960px) 90vw, 36vw"
            alt="Una madre sonríe mientras lee una notificación en su celular en la oficina"
          />
          <div className="mail-card">
            <p className="mail-from">Academia Los Andes</p>
            <p className="mail-subject">Diego llegó a Natación Inicial</p>
            <p className="mail-body">Registrado hoy a las 4:02 p. m. en la sede Centro.</p>
          </div>
          <figcaption className="sr-only">Ejemplo del correo que recibe el apoderado.</figcaption>
        </figure>
      </div>
    </section>
  );
}
