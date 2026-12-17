'use client';

import { type Bind, CheckField, Section, SelectField, TextField } from './fields';
import { StartSection } from './StartSection';

/** F32 · the numbered sections of `/registro` (same data as the old "Datos de tu academia"). */
export function SignupSections({ bind }: { bind: Bind }) {
  const { state: s, set, errors } = bind;
  const person = s.customerType === 'PERSON';
  const company = s.customerType === 'COMPANY';

  return (
    <>
      <StartSection bind={bind} />

      <Section
        n={2}
        title="Quién contrata"
        lead="Va en el contrato y en el comprobante. Debe coincidir con quien paga."
      >
        <SelectField
          bind={bind}
          k="customerType"
          label="Tipo de cliente"
          full
          options={[
            ['', 'Elige una opción'],
            ['PERSON', 'Persona natural (boleta)'],
            ['PERSON_WITH_RUC', 'Persona natural con RUC'],
            ['COMPANY', 'Empresa (factura)'],
          ]}
        />
        <TextField
          bind={bind}
          k="legalName"
          full
          label={company ? 'Razón social' : 'Nombre completo'}
          autoComplete={company ? 'organization' : 'name'}
        />
        {person ? (
          <>
            <SelectField
              bind={bind}
              k="documentType"
              label="Documento"
              options={[
                ['DNI', 'DNI'],
                ['CE', 'Carné de extranjería'],
              ]}
            />
            <TextField bind={bind} k="documentNumber" label="Número" inputMode="text" />
          </>
        ) : s.customerType ? (
          <TextField
            bind={bind}
            k="ruc"
            label="RUC"
            inputMode="numeric"
            maxLength={11}
            hint={company ? 'Empieza con 20.' : 'Empieza con 10.'}
          />
        ) : null}
        {company ? (
          <>
            <TextField bind={bind} k="repName" label="Representante legal" full />
            <SelectField
              bind={bind}
              k="repDocType"
              label="Documento del representante"
              options={[
                ['DNI', 'DNI'],
                ['CE', 'Carné de extranjería'],
              ]}
            />
            <TextField bind={bind} k="repDocNumber" label="Número" />
          </>
        ) : null}
        <TextField
          bind={bind}
          k="address"
          full
          label="Domicilio fiscal"
          autoComplete="street-address"
          hint="Dirección, distrito, provincia y departamento."
        />
        <TextField
          bind={bind}
          k="email"
          type="email"
          label="Correo de contacto"
          autoComplete="email"
        />
        <TextField
          bind={bind}
          k="phone"
          type="tel"
          label="Celular de contacto"
          autoComplete="tel"
          placeholder="9XX XXX XXX"
        />
      </Section>

      <Section
        n={3}
        title="Tu academia"
        lead="Así se verá en el sistema, en el portal de las familias y en los correos."
      >
        <TextField
          bind={bind}
          k="academyName"
          full
          label="Nombre completo de la academia"
          placeholder="Academia Deportiva Los Andes"
        />
        <TextField
          bind={bind}
          k="shortName"
          label="Nombre corto"
          maxLength={24}
          placeholder="Los Andes"
        />
        <TextField
          bind={bind}
          k="initials"
          label="Iniciales"
          maxLength={3}
          placeholder="LA"
          onInput={(e) => {
            e.currentTarget.value = e.currentTarget.value.toUpperCase();
          }}
        />
        <TextField
          bind={bind}
          k="subtitle"
          label="Subtítulo"
          optional
          placeholder="Escuela de vóley"
        />
        <div className="f">
          <label htmlFor="f-primaryColor">Color principal</label>
          <div className="color-row">
            <input
              type="color"
              aria-label="Elegir el color"
              value={/^#[0-9a-fA-F]{6}$/.test(s.primaryColor) ? s.primaryColor : '#0066fd'}
              onChange={(e) => set('primaryColor', e.target.value.toUpperCase())}
            />
            <input
              id="f-primaryColor"
              value={s.primaryColor}
              onChange={(e) => set('primaryColor', e.target.value)}
              aria-invalid={errors.primaryColor ? true : undefined}
            />
          </div>
          {errors.primaryColor ? <span className="f-error">{errors.primaryColor}</span> : null}
        </div>
        <TextField bind={bind} k="province" label="Provincia principal" placeholder="Huancayo" />
        <SelectField
          bind={bind}
          k="hasLogo"
          label="¿Tienen logo?"
          full
          options={[
            ['', 'Elige'],
            ['yes', 'Sí, lo envío por WhatsApp (SVG o PNG con fondo transparente)'],
            ['no', 'No, usar el nombre en texto'],
          ]}
        />
        {s.hasLogo === 'yes' ? (
          <CheckField bind={bind} k="logoAuthorized">
            La academia es dueña del logo y autoriza a Acadexy a usarlo en su sistema.
          </CheckField>
        ) : null}
      </Section>

      <Section
        n={4}
        title="Correo y accesos"
        lead="Los correos a las familias salen con el nombre de tu academia; si un padre responde, llega al correo que pongas aquí."
      >
        <TextField
          bind={bind}
          k="replyToEmail"
          type="email"
          full
          label="Correo para recibir las respuestas de las familias"
          hint="Puede ser Gmail."
        />
        <TextField bind={bind} k="adminName" label="Administrador del sistema: nombre" />
        <TextField
          bind={bind}
          k="adminEmail"
          type="email"
          label="Administrador del sistema: correo"
          hint="Será su usuario. Ahí llega el enlace para crear el acceso: revisa que esté bien escrito."
        />
        <TextField
          bind={bind}
          k="preferredSubdomain"
          full
          optional
          label="Dirección web que prefieres"
          placeholder="losandes"
          hint="Quedaría como losandes.acadexy.app. Confirmamos que esté libre."
        />
      </Section>

      <Section
        n={5}
        title="Protección de datos personales"
        lead="Según la Ley 29733, tu academia es responsable de los datos de alumnos y familias que registre, y Acadexy los trata por su encargo."
      >
        <CheckField bind={bind} k="familiesInformed">
          Antes de registrar a los alumnos, informaremos a las familias de que sus datos se
          guardarán en el sistema y para qué se usarán.
        </CheckField>
        <CheckField bind={bind} k="under14Consent">
          Contaremos con el consentimiento de padres o tutores de los alumnos menores de 14 años.
        </CheckField>
        <CheckField bind={bind} k="willAcceptTerms">
          El administrador aceptará los términos y el contrato de encargo al activar el sistema.
        </CheckField>
        <CheckField bind={bind} k="signupPrivacy">
          Leí el{' '}
          <a href="/legal/registro" target="_blank" rel="noopener">
            aviso de privacidad del registro
          </a>{' '}
          y acepto que Gafda E.I.R.L. use estos datos para crear y atender mi cuenta.
        </CheckField>
      </Section>
    </>
  );
}
