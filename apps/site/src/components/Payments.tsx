export function Payments() {
  return (
    <section className="section section-card" aria-labelledby="card-title">
      <div className="wrap card-feature">
        <div className="card-copy">
          <h2 id="card-title">Las cuotas pendientes te avisan en la entrada.</h2>
          <p>
            Registra cuotas, pagos y vencimientos de cada alumno. Cuando alguien con la cuota
            vencida escanea su QR, el encargado ve el aviso al instante, como una tarjeta amarilla.
            La asistencia se registra igual.
          </p>
          <ul className="ticks">
            <li>Cuotas y vencimientos por alumno, grupo y sede</li>
            <li>Avisos de cuotas por vencer y vencidas</li>
            <li>Correo de deuda a un apoderado o a todos los morosos</li>
          </ul>
        </div>
        <figure className="ledger">
          <figcaption>Cuotas de noviembre, sede Centro</figcaption>
          <table>
            <thead>
              <tr>
                <th scope="col">Alumno</th>
                <th scope="col">Grupo</th>
                <th scope="col">Estado</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Valeria Ríos</td>
                <td>Vóley Sub-14</td>
                <td>
                  <span className="tag tag-ok">Pagado</span>
                </td>
              </tr>
              <tr>
                <td>Diego Quispe</td>
                <td>Natación Inicial</td>
                <td>
                  <span className="tag tag-soon">Por vencer</span>
                </td>
              </tr>
              <tr>
                <td>Mateo Huamán</td>
                <td>Karate Infantil</td>
                <td>
                  <span className="tag tag-late">Vencido</span>
                </td>
              </tr>
              <tr>
                <td>Lucía Torres</td>
                <td>Fútbol Sub-10</td>
                <td>
                  <span className="tag tag-ok">Pagado</span>
                </td>
              </tr>
            </tbody>
          </table>
        </figure>
      </div>
    </section>
  );
}
