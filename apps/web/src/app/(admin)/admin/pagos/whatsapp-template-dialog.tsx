'use client';

import {
  can,
  DEFAULT_WHATSAPP_TEMPLATE,
  WHATSAPP_PAYMENT_METHODS_MAX,
  WHATSAPP_PLACEHOLDER_LABELS,
  WHATSAPP_PLACEHOLDERS,
  WHATSAPP_TEMPLATE_MAX,
} from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { FileText } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { useSession } from '@/lib/auth/session-context';
import {
  insertPlaceholder,
  type WhatsappTemplateForm,
  whatsappTemplateFormSchema,
} from '@/lib/billing/whatsapp';
import { useSaveWhatsappSettings, useWhatsappSettings } from '@/lib/billing/whatsapp-api';

const TEXTAREA =
  'block w-full rounded-lg border border-field bg-surface px-3 py-2 text-base text-ink focus-visible:border-focus focus-visible:outline-2 aria-invalid:border-danger read-only:bg-mist';

/**
 * F39 · "Plantilla de WhatsApp" (B37 `whatsapp_settings`, one per academy). The SYSTEM_ADMIN
 * edits it (`academy.write`); the other admins only read it, so they know what families get.
 */
export function WhatsappTemplateAction() {
  const me = useSession();
  const canEdit = can(me.role, 'academy', 'write');
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const settings = useWhatsappSettings(open);
  const save = useSaveWhatsappSettings();
  const form = useForm<WhatsappTemplateForm, unknown, WhatsappTemplateForm>({
    resolver: zodResolver(whatsappTemplateFormSchema),
    defaultValues: { template: '', paymentMethods: '' },
  });
  const { reset, register, formState, handleSubmit, getValues, setValue } = form;
  const templateRef = useRef<HTMLTextAreaElement | null>(null);
  const { ref: registerRef, ...templateField } = register('template');

  useEffect(() => {
    if (open && settings.data) {
      reset({ template: settings.data.template, paymentMethods: settings.data.paymentMethods });
    }
  }, [open, settings.data, reset]);

  const insert = (placeholder: string) => {
    const el = templateRef.current;
    const next = insertPlaceholder(
      getValues('template'),
      placeholder,
      el?.selectionStart ?? null,
      el?.selectionEnd ?? null,
    );
    setValue('template', next.text, { shouldDirty: true, shouldValidate: formState.isSubmitted });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(next.caret, next.caret);
    });
  };

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => {
          save.reset();
          setSaved(false);
          setOpen(true);
        }}
      >
        <FileText aria-hidden="true" />
        Plantilla de WhatsApp
      </Button>
      <Modal
        open={open}
        onOpenChange={setOpen}
        title="Plantilla de WhatsApp"
        description="Mensaje de los recordatorios de deuda. Los datos entre llaves se reemplazan por los de cada alumno."
        size="lg"
        dismissible={!save.isPending}
        footer={
          canEdit ? (
            <>
              <Button variant="secondary" disabled={save.isPending} onClick={() => setOpen(false)}>
                Cerrar
              </Button>
              <Button
                type="submit"
                form="whatsapp-template-form"
                disabled={save.isPending || !settings.data}
              >
                {save.isPending ? <Spinner /> : null}
                Guardar plantilla
              </Button>
            </>
          ) : (
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cerrar
            </Button>
          )
        }
      >
        {settings.isPending ? (
          <Spinner label="Cargando la plantilla" />
        ) : settings.isError ? (
          <Alert tone="error">
            <p>{errorMessage(settings.error)}</p>
            <Button variant="secondary" size="sm" onClick={() => settings.refetch()}>
              Reintentar
            </Button>
          </Alert>
        ) : (
          <form
            id="whatsapp-template-form"
            noValidate
            className="space-y-4 text-sm text-ink"
            onSubmit={handleSubmit((data) => {
              setSaved(false);
              save.mutate(data, {
                onSuccess: (dto) => {
                  reset({ template: dto.template, paymentMethods: dto.paymentMethods });
                  setSaved(true);
                },
              });
            })}
          >
            {!canEdit ? (
              <Alert tone="info">
                <p>Solo el administrador del sistema puede cambiar la plantilla.</p>
              </Alert>
            ) : null}
            <FormField
              id="whatsapp-template"
              label="Mensaje"
              hint={`Hasta ${WHATSAPP_TEMPLATE_MAX} caracteres. Las líneas en blanco se respetan.`}
              error={formState.errors.template?.message}
            >
              {(c) => (
                <textarea
                  {...c}
                  {...templateField}
                  ref={(el) => {
                    registerRef(el);
                    templateRef.current = el;
                  }}
                  rows={9}
                  maxLength={WHATSAPP_TEMPLATE_MAX}
                  readOnly={!canEdit}
                  className={TEXTAREA}
                />
              )}
            </FormField>
            {canEdit ? (
              <fieldset className="space-y-2">
                <legend className="font-semibold text-heading">Insertar un dato</legend>
                <div className="flex flex-wrap gap-2">
                  {WHATSAPP_PLACEHOLDERS.map((p) => (
                    <Button
                      key={p}
                      type="button"
                      size="sm"
                      variant="secondary"
                      title={WHATSAPP_PLACEHOLDER_LABELS[p]}
                      aria-label={`Insertar ${WHATSAPP_PLACEHOLDER_LABELS[p]}`}
                      onClick={() => insert(p)}
                    >
                      {`{${p}}`}
                    </Button>
                  ))}
                </div>
              </fieldset>
            ) : null}
            <FormField
              id="whatsapp-payment-methods"
              label="Medios de pago"
              optional
              hint="Reemplaza a {medios_pago}. Si lo dejas vacío, esa línea no aparece en el mensaje."
              error={formState.errors.paymentMethods?.message}
            >
              {(c) => (
                <Input
                  {...c}
                  {...register('paymentMethods')}
                  maxLength={WHATSAPP_PAYMENT_METHODS_MAX}
                  readOnly={!canEdit}
                  placeholder="Ej.: Yape 999 999 999 a nombre de la academia"
                  autoComplete="off"
                />
              )}
            </FormField>
            {canEdit ? (
              <Button
                type="button"
                variant="link"
                onClick={() =>
                  setValue('template', DEFAULT_WHATSAPP_TEMPLATE, {
                    shouldDirty: true,
                    shouldValidate: formState.isSubmitted,
                  })
                }
              >
                Volver al mensaje sugerido
              </Button>
            ) : null}
            {saved ? <Alert tone="success">Plantilla guardada.</Alert> : null}
            {save.error ? <Alert tone="error">{errorMessage(save.error)}</Alert> : null}
          </form>
        )}
      </Modal>
    </>
  );
}
