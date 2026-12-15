import {
  BRAND,
  DEFAULT_WHATSAPP_TEMPLATE,
  renderWhatsappMessage,
  WHATSAPP_DETAIL_MAX,
} from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { type MessageInput, messageValues, peruDate } from './whatsapp-message.js';

const INPUT: MessageInput = {
  academyName: BRAND.name,
  guardianFirstName: 'Rosa',
  studentFirstName: 'Luis',
  studentLastName: 'Pérez',
  siteName: 'Surco',
  sitePhone: null,
  paymentMethods: 'Yape 999 888 777',
  charges: [
    { description: 'Mensualidad noviembre', dueDate: '2026-11-05', overdueCents: 12_000 },
    { description: 'Uniforme', dueDate: '2026-10-20', overdueCents: 4_550 },
  ],
};

describe('B37 · WhatsApp message values', () => {
  it('writes dates the Peruvian way', () => {
    expect(peruDate('2026-01-09')).toBe('09/01/2026');
  });

  it('totals every charge, takes the oldest due date and lists each charge', () => {
    const v = messageValues(INPUT);
    expect(v).toMatchObject({
      apoderado: 'Rosa',
      alumno: 'Luis Pérez',
      monto: 'S/ 165.50',
      vencimiento: '20/10/2026',
      academia: BRAND.name,
      local: 'Surco',
      telefono_local: '',
      medios_pago: 'Yape 999 888 777',
    });
    expect(v.detalle.split('\n')).toEqual([
      '• Mensualidad noviembre: S/ 120.00 (venció el 05/11/2026)',
      '• Uniforme: S/ 45.50 (venció el 20/10/2026)',
    ]);
  });

  it('lists at most the detail limit and sums up the rest', () => {
    const charges = Array.from({ length: WHATSAPP_DETAIL_MAX + 3 }, (_, i) => ({
      description: `Cuota ${i + 1}`,
      dueDate: '2026-11-01',
      overdueCents: 1_000,
    }));
    const v = messageValues({ ...INPUT, charges });
    const lines = v.detalle.split('\n');
    expect(lines).toHaveLength(WHATSAPP_DETAIL_MAX + 1);
    expect(lines.at(-1)).toBe('• y 3 cuotas más');
    expect(v.monto).toBe(`S/ ${(WHATSAPP_DETAIL_MAX + 3) * 10}.00`);
  });

  it('fills the default template without leftovers', () => {
    const text = renderWhatsappMessage(DEFAULT_WHATSAPP_TEMPLATE, messageValues(INPUT));
    expect(text).toContain('Hola Rosa');
    expect(text).toContain('S/ 165.50');
    expect(text).not.toMatch(/\{[a-z_]+\}/);
  });
});
