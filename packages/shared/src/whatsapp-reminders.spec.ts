import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WHATSAPP_TEMPLATE,
  maskWhatsappPhone,
  renderWhatsappMessage,
  unknownPlaceholders,
  WHATSAPP_PLACEHOLDERS,
  WhatsappSettingsInputSchema,
  type WhatsappValues,
  whatsappPhone,
  whatsappUrl,
} from './whatsapp-reminders.js';

const VALUES: WhatsappValues = {
  apoderado: 'Rosa',
  alumno: 'Luis Pérez',
  monto: 'S/ 160.00',
  vencimiento: '05/12/2026',
  detalle: '• Mensualidad diciembre: S/ 160.00 (venció el 05/12/2026)',
  academia: 'Acadexy',
  local: 'Surco',
  telefono_local: '987654321',
  medios_pago: 'Yape 999 888 777',
};

describe('whatsappPhone', () => {
  it.each([
    ['987654321', '51987654321'],
    ['987 654 321', '51987654321'],
    ['+51 987 654 321', '51987654321'],
    ['0051987654321', '51987654321'],
    ['51987654321', '51987654321'],
    ['+34 612 345 678', '34612345678'],
  ])('%s → %s', (raw, digits) => {
    expect(whatsappPhone(raw)).toBe(digits);
  });

  it.each([
    [null],
    [''],
    ['014567890'], // Lima landline
    ['4567890'],
    ['87654321'],
    ['+51 14567890'],
    ['+0 123456789'],
    ['abc'],
  ])('rejects %s', (raw) => {
    expect(whatsappPhone(raw)).toBeNull();
  });

  it('masks all but the country code and the last 3 digits', () => {
    expect(maskWhatsappPhone('51987654321')).toBe('+51 ••• ••• 321');
  });

  it('builds the wa.me link with the text encoded', () => {
    expect(whatsappUrl('51987654321', 'Hola Rosa & co\nS/ 10')).toBe(
      'https://wa.me/51987654321?text=Hola%20Rosa%20%26%20co%0AS%2F%2010',
    );
  });
});

describe('templates', () => {
  it('the default template only uses known placeholders and passes the schema', () => {
    expect(unknownPlaceholders(DEFAULT_WHATSAPP_TEMPLATE)).toEqual([]);
    const parsed = WhatsappSettingsInputSchema.safeParse({
      template: DEFAULT_WHATSAPP_TEMPLATE,
      paymentMethods: '',
    });
    expect(parsed.success).toBe(true);
    for (const p of ['apoderado', 'alumno', 'monto', 'detalle', 'medios_pago'] as const) {
      expect(DEFAULT_WHATSAPP_TEMPLATE).toContain(`{${p}}`);
    }
  });

  it('rejects unknown placeholders, control characters and too short texts', () => {
    const bad = (template: string) =>
      WhatsappSettingsInputSchema.safeParse({ template, paymentMethods: '' }).success;
    expect(unknownPlaceholders('Hola {nombre} {alumno} {nombre}')).toEqual(['nombre']);
    expect(bad('Hola {nombre}, debe {monto} a la academia.')).toBe(false);
    expect(bad('Hola\u0007 {apoderado}, debe {monto} a la academia.')).toBe(false);
    expect(bad('Debe {monto}')).toBe(false);
    expect(bad('x'.repeat(1001))).toBe(false);
  });

  it('keeps line breaks, trims lines and collapses long blank runs', () => {
    const parsed = WhatsappSettingsInputSchema.parse({
      template: '  Hola   {apoderado}  \r\n\r\n\r\n\r\nDebe {monto} en la academia.  ',
      paymentMethods: '  Yape   999 888 777 ',
    });
    expect(parsed.template).toBe('Hola {apoderado}\n\nDebe {monto} en la academia.');
    expect(parsed.paymentMethods).toBe('Yape 999 888 777');
  });

  it('the editor lists every placeholder once', () => {
    expect(new Set(WHATSAPP_PLACEHOLDERS).size).toBe(WHATSAPP_PLACEHOLDERS.length);
  });
});

describe('renderWhatsappMessage', () => {
  it('fills the default template', () => {
    const text = renderWhatsappMessage(DEFAULT_WHATSAPP_TEMPLATE, VALUES);
    expect(text).toContain('Hola Rosa, le saludamos de Acadexy (Surco).');
    expect(text).toContain('Luis Pérez tiene un pago pendiente de S/ 160.00');
    expect(text).toContain('Puede pagar por: Yape 999 888 777');
    expect(text).not.toMatch(/\{[a-z_]+\}/);
  });

  it('drops a line left empty by empty values (no payment methods saved)', () => {
    const text = renderWhatsappMessage(DEFAULT_WHATSAPP_TEMPLATE, { ...VALUES, medios_pago: '' });
    expect(text).not.toContain('Puede pagar por');
    expect(text).toContain('Si ya realizó el pago');
  });

  it('keeps a line with text around an empty value and leaves unknown braces as written', () => {
    const text = renderWhatsappMessage('Local {local}{telefono_local}\n{otro}', {
      ...VALUES,
      telefono_local: '',
    });
    expect(text).toBe('Local Surco\n{otro}');
  });

  it('does not treat a value as a template (no double replacement)', () => {
    const text = renderWhatsappMessage('Hola {apoderado}', { ...VALUES, apoderado: '{monto}' });
    expect(text).toBe('Hola {monto}');
  });
});
