'use client';

import { Building2, MapPin, MapPinned, Phone, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { FormSection } from '@/components/ui/form-section';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { coordinatesFromMapsUrl } from '@/lib/sites/maps';
import type { SiteFormData, SiteFormInput } from '@/lib/sites/site-form';

type SiteForm = UseFormReturn<SiteFormInput, unknown, SiteFormData>;

const grid = 'grid gap-4 sm:grid-cols-2';

export function SiteFormFields({ form, mode }: { form: SiteForm; mode: 'create' | 'edit' }) {
  const { register, formState, getValues, setValue } = form;
  const { errors } = formState;
  const [pinNote, setPinNote] = useState<string | null>(null);

  const takeCoordinates = () => {
    const found = coordinatesFromMapsUrl(getValues('mapsUrl'));
    if (!found) {
      setPinNote(
        'Ese enlace no trae coordenadas (los enlaces cortos maps.app.goo.gl no las incluyen). Abre el lugar en Google Maps y copia el enlace largo de la barra de direcciones.',
      );
      return;
    }
    const opts = { shouldDirty: true, shouldValidate: true } as const;
    setValue('latitude', String(found.latitude), opts);
    setValue('longitude', String(found.longitude), opts);
    setPinNote(`Coordenadas tomadas del enlace: ${found.latitude}, ${found.longitude}.`);
  };

  const datos = (
    <FormSection title="Datos del local" icon={Building2}>
      <div className={grid}>
        <FormField
          id="site-code"
          label="Código"
          hint={
            mode === 'create'
              ? 'Ej. LIM-01. Aparece en los recibos y no se puede cambiar.'
              : 'No se puede cambiar.'
          }
          error={errors.code?.message}
        >
          {(c) => (
            <Input
              {...c}
              {...register('code')}
              readOnly={mode === 'edit'}
              autoCapitalize="characters"
              autoComplete="off"
              className="uppercase read-only:bg-mist"
            />
          )}
        </FormField>
        <FormField id="site-name" label="Nombre" error={errors.name?.message}>
          {(c) => <Input {...c} {...register('name')} autoComplete="off" />}
        </FormField>
      </div>
      {mode === 'edit' ? (
        <FormField
          id="site-status"
          label="Estado"
          hint="Un local inactivo no registra asistencias y deja de aparecer en el selector."
          error={errors.status?.message}
        >
          {(c) => (
            <Select {...c} {...register('status')}>
              <option value="ACTIVE">Activo</option>
              <option value="INACTIVE">Inactivo</option>
            </Select>
          )}
        </FormField>
      ) : null}
    </FormSection>
  );

  const contacto = (
    <FormSection title="Contacto" icon={Phone}>
      <div className={grid}>
        <FormField id="site-phone" label="Celular" optional error={errors.phone?.message}>
          {(c) => (
            <Input {...c} {...register('phone')} type="tel" inputMode="tel" autoComplete="off" />
          )}
        </FormField>
        <FormField id="site-email" label="Correo" optional error={errors.email?.message}>
          {(c) => (
            <Input
              {...c}
              {...register('email')}
              type="email"
              inputMode="email"
              autoComplete="off"
            />
          )}
        </FormField>
      </div>
    </FormSection>
  );

  // F20: short labels with the unit inside the field and the range as the hint; split into
  // attendance and payments so each rule sits next to the ones it works with.
  const reglas = (
    <FormSection title="Reglas del local" icon={SlidersHorizontal}>
      <FormSection title="Asistencia" level="sub">
        <div className={grid}>
          <FormField
            id="site-check-in"
            label="El ingreso abre antes"
            hint="Antes de la clase (0 a 180)."
            error={errors.checkInOpensMinutesBefore?.message}
          >
            {(c) => (
              <Input
                {...c}
                {...register('checkInOpensMinutesBefore')}
                inputMode="numeric"
                suffix="min"
              />
            )}
          </FormField>
          <FormField
            id="site-late"
            label="Tolerancia de tardanza"
            hint="Después del inicio (0 a 120)."
            error={errors.lateToleranceMinutes?.message}
          >
            {(c) => (
              <Input
                {...c}
                {...register('lateToleranceMinutes')}
                inputMode="numeric"
                suffix="min"
              />
            )}
          </FormField>
        </div>
        <Checkbox
          {...register('sendAttendanceEmails')}
          label="Enviar un correo al apoderado por cada asistencia"
        />
      </FormSection>
      <FormSection title="Pagos y recuperaciones" level="sub">
        <div className="grid gap-4 sm:grid-cols-3">
          <FormField
            id="site-grace"
            label="Gracia de pago"
            hint="Tras vencer (0 a 60)."
            error={errors.paymentGraceDays?.message}
          >
            {(c) => (
              <Input {...c} {...register('paymentGraceDays')} inputMode="numeric" suffix="días" />
            )}
          </FormField>
          <FormField
            id="site-due-soon"
            label="Aviso previo"
            hint="Antes de vencer (0 a 30)."
            error={errors.dueSoonReminderDays?.message}
          >
            {(c) => (
              <Input
                {...c}
                {...register('dueSoonReminderDays')}
                inputMode="numeric"
                suffix="días"
              />
            )}
          </FormField>
          <FormField
            id="site-makeup"
            label="Recuperaciones"
            hint="Para usarlas (1 a 365)."
            error={errors.makeupCreditDays?.message}
          >
            {(c) => (
              <Input {...c} {...register('makeupCreditDays')} inputMode="numeric" suffix="días" />
            )}
          </FormField>
        </div>
      </FormSection>
    </FormSection>
  );

  const ubicacion = (
    <FormSection title="Ubicación" icon={MapPin}>
      <FormField id="site-address" label="Dirección" error={errors.address?.message}>
        {(c) => <Input {...c} {...register('address')} autoComplete="street-address" />}
      </FormField>
      <FormField id="site-reference" label="Referencia" optional error={errors.reference?.message}>
        {(c) => <Input {...c} {...register('reference')} placeholder="Ej. frente al parque" />}
      </FormField>
      <div className="grid gap-4 sm:grid-cols-3">
        <FormField id="site-district" label="Distrito" error={errors.district?.message}>
          {(c) => <Input {...c} {...register('district')} />}
        </FormField>
        <FormField id="site-province" label="Provincia" error={errors.province?.message}>
          {(c) => <Input {...c} {...register('province')} />}
        </FormField>
        <FormField id="site-department" label="Departamento" error={errors.department?.message}>
          {(c) => <Input {...c} {...register('department')} />}
        </FormField>
      </div>
      <FormField
        id="site-maps-url"
        label="Enlace de Google Maps u OpenStreetMap"
        optional
        error={errors.mapsUrl?.message}
        hint={pinNote ?? 'Pega el enlace y usa "Tomar coordenadas" para ubicar el pin.'}
      >
        {(c) => (
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input {...c} {...register('mapsUrl')} inputMode="url" autoComplete="off" />
            <Button
              type="button"
              variant="secondary"
              onClick={takeCoordinates}
              className="shrink-0"
            >
              <MapPinned aria-hidden="true" />
              Tomar coordenadas
            </Button>
          </div>
        )}
      </FormField>
      <div className={grid}>
        <FormField id="site-latitude" label="Latitud" optional error={errors.latitude?.message}>
          {(c) => (
            <Input {...c} {...register('latitude')} inputMode="decimal" placeholder="-12.065432" />
          )}
        </FormField>
        <FormField id="site-longitude" label="Longitud" optional error={errors.longitude?.message}>
          {(c) => (
            <Input {...c} {...register('longitude')} inputMode="decimal" placeholder="-75.204321" />
          )}
        </FormField>
      </div>
    </FormSection>
  );

  return (
    // F20: on PC (dialog `xl`) data and rules on the left, location and contact on the right,
    // so both columns have about the same height. Phones: the same order in one column (no CSS
    // `order`, so the keyboard and screen reader order always matches what is seen).
    <div className="flex flex-col gap-8 xl:grid xl:grid-cols-2 xl:items-start xl:gap-x-10">
      <div className="flex flex-col gap-8">
        {datos}
        {reglas}
      </div>
      <div className="flex flex-col gap-8">
        {ubicacion}
        {contacto}
      </div>
    </div>
  );
}
