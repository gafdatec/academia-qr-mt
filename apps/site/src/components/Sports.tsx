import { MORE_SPORTS, SPORTS } from '@/content/site';
import { Photo } from './Photo';

export function Sports() {
  return (
    <section id="deportes" className="section section-sports" aria-labelledby="sports-title">
      <div className="wrap">
        <h2 id="sports-title">Para la disciplina que enseñes.</h2>
        <p className="section-lead">
          Acadexy trabaja con alumnos, grupos, horarios y cuotas. Por eso sirve igual para una
          escuela de fútbol, una piscina o un dojo.
        </p>
      </div>
      <ul className="sports-strip">
        {SPORTS.map((s) => (
          <li key={s.id} className="sport">
            <Photo id={s.id} shape="tall" alt={s.alt} sizes="(max-width: 700px) 70vw, 20vw" />
            <span className="sport-name">{s.name}</span>
          </li>
        ))}
      </ul>
      <p className="wrap sports-more">
        También {MORE_SPORTS.join(', ').toLowerCase()} y cualquier actividad con clases y
        mensualidad.
      </p>
    </section>
  );
}
