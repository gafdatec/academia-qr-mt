'use client';

import type { SiteDto } from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { type Path, useForm } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { applyApiFieldErrors } from '@/lib/forms/api-field-errors';
import {
  newSiteFormValues,
  type SiteFormData,
  type SiteFormInput,
  siteFormSchema,
  siteFormValues,
  toSiteCreatePayload,
  toSiteUpdatePayload,
} from '@/lib/sites/site-form';
import { useCreateSite, useUpdateSite } from '@/lib/sites/sites-api';
import { useBrand } from '@/lib/tenancy/brand-context';
import { SiteFormFields } from './site-form-fields';

const FIELDS = Object.keys(newSiteFormValues()) as Path<SiteFormInput>[];

/** `target`: `'new'` to create, a site to edit, `null` = closed. */
export function SiteFormDialog({
  target,
  onClose,
  onSaved,
}: {
  target: SiteDto | 'new' | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { defaultProvince } = useBrand();
  const create = useCreateSite();
  const update = useUpdateSite();
  const editing = target !== null && target !== 'new' ? target : null;
  const mutation = editing ? update : create;

  const form = useForm<SiteFormInput, unknown, SiteFormData>({
    resolver: zodResolver(siteFormSchema),
    defaultValues: newSiteFormValues(defaultProvince),
  });
  const { reset } = form;
  const { reset: resetCreate } = create;
  const { reset: resetUpdate } = update;

  // Fresh values and no stale error every time the dialog opens.
  useEffect(() => {
    if (target === null) return;
    reset(target === 'new' ? newSiteFormValues(defaultProvince) : siteFormValues(target));
    resetCreate();
    resetUpdate();
  }, [target, reset, resetCreate, resetUpdate, defaultProvince]);

  const onError = (error: unknown) => {
    applyApiFieldErrors(error, form.setError, FIELDS);
  };

  const onSubmit = form.handleSubmit((data) => {
    if (editing) {
      const input = toSiteUpdatePayload(editing, data);
      if (Object.keys(input).length === 0) {
        onClose(); // nothing changed: the API would answer 400 to an empty patch
        return;
      }
      update.mutate(
        { id: editing.id, input },
        { onSuccess: (site) => onSaved(`Se guardaron los cambios de ${site.name}.`), onError },
      );
    } else {
      create.mutate(toSiteCreatePayload(data), {
        onSuccess: (site) => onSaved(`Se creó el local ${site.name} (${site.code}).`),
        onError,
      });
    }
  });

  const pending = mutation.isPending;
  return (
    <Modal
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={editing ? `Editar ${editing.name}` : 'Nuevo local'}
      description={
        editing ? 'Solo se guardan los campos que cambies.' : 'Completa los datos del local.'
      }
      size="xl"
      dismissible={!pending}
      footer={
        <>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="site-form" disabled={pending}>
            {pending ? <Spinner /> : null}
            {editing ? 'Guardar cambios' : 'Crear local'}
          </Button>
        </>
      }
    >
      <form id="site-form" noValidate onSubmit={onSubmit} className="space-y-6">
        {mutation.error ? <Alert tone="error">{errorMessage(mutation.error)}</Alert> : null}
        <SiteFormFields form={form} mode={editing ? 'edit' : 'create'} />
      </form>
    </Modal>
  );
}
