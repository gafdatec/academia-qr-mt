import { DEFAULT_WHATSAPP_TEMPLATE } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { debtor } from '@/test/billing-fixtures';
import {
  debtorReminderLine,
  debtorWhatsappBlocker,
  insertPlaceholder,
  reminderBadge,
  reminderCountLabel,
  whatsappDoneMessage,
  whatsappTemplateFormSchema,
} from './whatsapp';

const NOW = new Date('2026-12-14T20:00:00.000Z');

describe('F39 · WhatsApp reminder texts', () => {
  it('counts reminders in Spanish and hides a zero', () => {
    expect(reminderCountLabel(0)).toBeNull();
    expect(reminderCountLabel(1)).toBe('Recordado 1 vez por WhatsApp');
    expect(reminderCountLabel(3)).toBe('Recordado 3 veces por WhatsApp');
    expect(reminderBadge(0)).toBeNull();
    expect(reminderBadge(2)).toBe('WhatsApp ×2');
  });

  it('describes the recipient and the last reminder of a debtor', () => {
    expect(debtorReminderLine(debtor(), NOW)).toBe('Apoderado: Rosa Huamán');
    expect(
      debtorReminderLine(
        debtor({ reminderCount: 2, lastReminderAt: '2026-12-12T20:00:00.000Z' }),
        NOW,
      ),
    ).toMatch(/^Apoderado: Rosa Huamán · Recordado 2 veces por WhatsApp, el último \S/);
    expect(debtorReminderLine(debtor({ hasWhatsapp: false }), NOW)).toBe(
      'Apoderado: Rosa Huamán (sin WhatsApp)',
    );
    expect(debtorReminderLine(debtor({ guardianName: null, hasWhatsapp: false }), NOW)).toBe(
      'Sin apoderado que reciba avisos',
    );
  });

  it('says why the button is off', () => {
    expect(debtorWhatsappBlocker(debtor())).toBeNull();
    expect(debtorWhatsappBlocker(debtor({ hasWhatsapp: false }))).toMatch(/no puede recibir/);
    expect(debtorWhatsappBlocker(debtor({ guardianName: null }))).toMatch(/no tiene un apoderado/);
  });

  it('never claims the message was sent (WhatsApp sends it)', () => {
    const done = whatsappDoneMessage(
      { studentId: 'x', outcome: 'RECORDED', charges: 2 },
      'Mateo Quispe',
    );
    expect(done).toMatch(/Se abrió WhatsApp/);
    expect(done).not.toMatch(/enviado/);
    expect(whatsappDoneMessage({ studentId: 'x', outcome: 'DUPLICATE', charges: 0 }, 'M')).toMatch(
      /Ya se había registrado/,
    );
  });
});

describe('F39 · template form', () => {
  const parse = (template: string, paymentMethods = '') =>
    whatsappTemplateFormSchema.safeParse({ template, paymentMethods });

  it('accepts the suggested message and refuses unknown data, short texts and 1–2 letters', () => {
    expect(parse(DEFAULT_WHATSAPP_TEMPLATE).success).toBe(true);
    const unknown = parse('Hola {nombre}, debe {monto} a la academia.');
    expect(unknown.success).toBe(false);
    expect(unknown.error?.issues[0]?.message).toBe(
      'No existe {nombre}. Usa solo los datos de la lista.',
    );
    expect(parse('Debe {monto}').success).toBe(false);
    expect(parse(DEFAULT_WHATSAPP_TEMPLATE, 'Ya').success).toBe(false);
    expect(parse(DEFAULT_WHATSAPP_TEMPLATE, 'Yape 999 888 777').success).toBe(true);
  });

  it('inserts a placeholder at the caret, replacing a selection, or at the end', () => {
    expect(insertPlaceholder('Hola , ¿cómo está?', 'apoderado', 5, 5)).toEqual({
      text: 'Hola {apoderado}, ¿cómo está?',
      caret: 16,
    });
    expect(insertPlaceholder('Debe XX.', 'monto', 5, 7)).toEqual({
      text: 'Debe {monto}.',
      caret: 12,
    });
    expect(insertPlaceholder('Total:', 'monto', null, null)).toEqual({
      text: 'Total:{monto}',
      caret: 13,
    });
  });
});
