// @vitest-environment happy-dom
import { XLSX_CONTENT_TYPE } from '@alq/shared';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ApiCall, json, page, problem } from '@/test/fake-api';
import { me } from '@/test/fixtures';
import {
  BATCH_ID,
  importBatch,
  importPreview,
  importSummary,
  SHA,
  xlsxFile,
} from '@/test/import-fixtures';
import { resetListState } from '@/test/list-state';
import { renderAdmin } from '@/test/render-admin';
import { ImportsScreen } from './imports-screen';

const saved = vi.hoisted(() => ({ files: [] as { blob: Blob; name: string }[] }));
vi.mock('@/lib/browser', () => ({
  saveBlob: (blob: Blob, name: string) => saved.files.push({ blob, name }),
  readSearchParam: () => null,
}));

const SYSTEM = me();

function api(over: (call: ApiCall) => Response | null = () => null) {
  return (call: ApiCall): Response => {
    const answer = over(call);
    if (answer) return answer;
    if (call.path.startsWith('/imports/preview')) return json(importPreview());
    if (call.method === 'POST' && call.path.startsWith('/imports?')) {
      return json(importBatch(), 201);
    }
    if (call.path.startsWith('/imports?')) return json(page([importBatch()]));
    if (call.path === `/imports/${BATCH_ID}`) return json(importBatch());
    return problem(404, 'NOT_FOUND');
  };
}

function choose(file = xlsxFile()) {
  fireEvent.change(screen.getByLabelText('Elegir archivo'), { target: { files: [file] } });
}

async function confirmLoad() {
  fireEvent.click(await screen.findByRole('button', { name: 'Cargar 3 alumnos' }));
  const dialog = await screen.findByRole('dialog', { name: '¿Cargar el archivo?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cargar' }));
  return dialog;
}

afterEach(() => {
  resetListState();
  cleanup();
  vi.unstubAllGlobals();
  saved.files = [];
});

describe('F17 · carga masiva', () => {
  it('is only for the system admin (no request for the others)', async () => {
    for (const role of ['SITE_ADMIN', 'GENERAL_ADMIN'] as const) {
      const calls = renderAdmin(me({ role }), <ImportsScreen />, api());
      expect(screen.getByRole('heading', { name: 'Sin acceso' })).toBeTruthy();
      expect(screen.queryByLabelText('Elegir archivo')).toBeNull();
      await new Promise((r) => setTimeout(r, 10));
      expect(calls).toHaveLength(0);
      cleanup();
    }
  });

  it('offers the template and refuses a non-.xlsx file without sending it', async () => {
    const calls = renderAdmin(SYSTEM, <ImportsScreen />, api());
    expect(screen.getByRole('link', { name: 'Descargar plantilla' }).getAttribute('href')).toBe(
      '/plantillas/Plantilla_carga_alumnos_apoderados.xlsx',
    );
    choose(new File(['a;b'], 'alumnos.csv'));
    expect(await screen.findByText(/debe ser un Excel \(\.xlsx\)/)).toBeTruthy();
    expect(calls.some((c) => c.path.startsWith('/imports/preview'))).toBe(false);
  });

  it('reviews the file: raw .xlsx body, no site header, summary and issues by sheet/row/column', async () => {
    const calls = renderAdmin(SYSTEM, <ImportsScreen />, api());
    choose();
    expect(await screen.findByText('2 errores')).toBeTruthy();
    const call = calls.find((c) => c.path.startsWith('/imports/preview'));
    expect(call?.path).toBe('/imports/preview?fileName=carga+borja.xlsx');
    expect(call?.method).toBe('POST');
    expect((call?.body as Blob | undefined)?.type).toBe(XLSX_CONTENT_TYPE);
    expect(call?.headers['content-type']).toBe(XLSX_CONTENT_TYPE);
    expect(call?.headers['x-site-id']).toBeUndefined();
    expect(screen.getByText('1 aviso')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Alumnos' })).toBeTruthy();

    const table = screen.getByRole('table', { name: 'Observaciones' });
    expect(within(table).getAllByRole('row')).toHaveLength(4);
    expect(within(table).getByText('Documento inválido (DNI = 8 dígitos).')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Hoja'), { target: { value: 'Alumnos' } });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'warning' } });
    expect(within(table).getAllByRole('row')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Descargar observaciones (CSV)' }));
    expect(saved.files[0]?.name).toBe('observaciones-carga-borja.csv');
    const csv = await saved.files[0]?.blob.text();
    expect(csv?.split('\r\n')).toHaveLength(5); // header + 3 issues + final newline
  });

  it('explains a file that does not follow the template (422)', async () => {
    renderAdmin(
      SYSTEM,
      <ImportsScreen />,
      api((c) =>
        c.path.startsWith('/imports/preview')
          ? problem(422, 'IMPORT_FILE_INVALID', [
              { path: 'Alumnos.Grupo', message: 'COLUMN_MISSING' },
            ])
          : null,
      ),
    );
    choose();
    expect(await screen.findByText('El archivo no sigue la plantilla.')).toBeTruthy();
    expect(screen.getByText(/Hoja "Alumnos": falta la columna "Grupo"/)).toBeTruthy();
  });

  it('loads the same file with the sha256 of the review and shows the result', async () => {
    const calls = renderAdmin(SYSTEM, <ImportsScreen />, api());
    choose();
    const dialog = await confirmLoad();
    expect(within(dialog).getByText(/Se crearán 3 alumnos con su matrícula/)).toBeTruthy();
    expect(
      await screen.findByText(/Carga terminada: 3 alumnos y 2 apoderados nuevos/),
    ).toBeTruthy();
    const load = calls.find((c) => c.method === 'POST' && c.path.startsWith('/imports?'));
    expect(load?.path).toBe(`/imports?fileName=carga+borja.xlsx&sha256=${SHA}`);
    expect((load?.body as Blob | undefined)?.type).toBe(XLSX_CONTENT_TYPE);
    expect(
      screen
        .getByRole('link', { name: /Apoderados pendientes de autorización \(1\)/ })
        .getAttribute('href'),
    ).toBe('/admin/apoderados?autorizacion=pendiente');
    expect(screen.getByRole('table', { name: 'Filas no cargadas' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cargar el archivo corregido' }));
    expect(screen.getByLabelText('Elegir archivo')).toBeTruthy();
  });

  it('reviews again by itself when the system changed meanwhile (409 CONFLICT)', async () => {
    let previews = 0;
    const calls = renderAdmin(
      SYSTEM,
      <ImportsScreen />,
      api((c) => {
        if (c.path.startsWith('/imports/preview')) {
          previews += 1;
          return json(importPreview({ summary: importSummary({ studentsCreated: 3 }) }));
        }
        return c.method === 'POST' ? problem(409, 'CONFLICT') : null;
      }),
    );
    choose();
    await confirmLoad();
    expect(
      await screen.findByText(/Los datos del sistema cambiaron mientras revisabas/),
    ).toBeTruthy();
    await waitFor(() => expect(previews).toBe(2));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.filter((c) => c.method === 'POST' && c.path.startsWith('/imports?'))).toHaveLength(
      1,
    );
  });

  it('says so when the file was already loaded (409 IMPORT_ALREADY_APPLIED)', async () => {
    renderAdmin(
      SYSTEM,
      <ImportsScreen />,
      api((c) =>
        c.method === 'POST' && c.path.startsWith('/imports?')
          ? problem(409, 'IMPORT_ALREADY_APPLIED')
          : null,
      ),
    );
    choose();
    const dialog = await confirmLoad();
    expect(await within(dialog).findByText(/Este archivo ya se cargó/)).toBeTruthy();
  });

  it('cannot load when there is nothing new', async () => {
    renderAdmin(
      SYSTEM,
      <ImportsScreen />,
      api((c) =>
        c.path.startsWith('/imports/preview')
          ? json(
              importPreview({
                summary: {
                  ...importSummary({ studentsCreated: 0 }),
                  groups: { rows: 0, created: 0, existing: 0, skipped: 0, schedules: 0 },
                },
              }),
            )
          : null,
      ),
    );
    choose();
    expect(await screen.findByText(/No hay nada nuevo que cargar/)).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Nada nuevo que cargar' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('lists previous loads and opens one with its skipped rows', async () => {
    const calls = renderAdmin(SYSTEM, <ImportsScreen />, api());
    const row = await screen.findByRole('button', { name: /carga borja\.xlsx/ });
    expect(calls.find((c) => c.path.startsWith('/imports?'))?.path).toBe(
      '/imports?page=1&pageSize=25',
    );
    expect(row.textContent).toMatch(/3 alumnos · 2 apoderados · 1 omitidos/);
    fireEvent.click(row);
    const dialog = await screen.findByRole('dialog', { name: 'Detalle de la carga' });
    expect(await within(dialog).findByRole('table', { name: 'Filas no cargadas' })).toBeTruthy();
    expect(within(dialog).getByText('Fecha inválida (use dd/mm/aaaa).')).toBeTruthy();
  });
});
