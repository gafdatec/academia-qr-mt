// @vitest-environment happy-dom
import { cleanup, render, screen, within } from '@testing-library/react';
import { MapPin } from 'lucide-react';
import { afterEach, describe, expect, it } from 'vitest';
import { FormField } from './form-field';
import { FormSection, SectionTitle } from './form-section';
import { Input } from './input';

afterEach(cleanup);

describe('F20 form building blocks', () => {
  it('FormSection is a group named by its title, with an optional description and panel look', () => {
    render(
      <FormSection title="Ubicación" icon={MapPin} description="Dónde queda el local." panel>
        <input aria-label="Dirección" />
      </FormSection>,
    );
    const group = screen.getByRole('group', { name: 'Ubicación' });
    expect(group.tagName).toBe('FIELDSET');
    expect(group.getAttribute('aria-describedby')).toBeTruthy();
    expect(document.getElementById(group.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Dónde queda el local.',
    );
    expect(group.className).toContain('bg-mist/60');
    expect(within(group).getByLabelText('Dirección')).toBeTruthy();
    // the icon is decorative
    expect(group.querySelector('legend svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('a sub section uses the smaller title and no panel by default', () => {
    render(
      <FormSection title="Asistencia" level="sub">
        <p>reglas</p>
      </FormSection>,
    );
    const group = screen.getByRole('group', { name: 'Asistencia' });
    expect(group.className).not.toContain('bg-mist');
    expect(group.querySelector('legend')?.className).toContain('text-muted');
  });

  it('SectionTitle is a level-3 heading for read-only blocks', () => {
    render(<SectionTitle id="x">Contacto</SectionTitle>);
    expect(screen.getByRole('heading', { level: 3, name: 'Contacto' }).id).toBe('x');
  });

  it('FormField optional: grey tag on screen, same accessible name as "(opcional)" before', () => {
    render(
      <FormField id="ref" label="Referencia" optional>
        {(c) => <Input {...c} />}
      </FormField>,
    );
    expect(screen.getByLabelText('Referencia (opcional)').id).toBe('ref');
    const tag = screen.getByText('Opcional');
    expect(tag.getAttribute('aria-hidden')).toBe('true');
    // the tag is outside the <label>, so the label text is exactly the accessible name
    expect(tag.closest('label')).toBeNull();
  });

  it('FormField without optional shows no tag', () => {
    render(
      <FormField id="name" label="Nombre">
        {(c) => <Input {...c} />}
      </FormField>,
    );
    expect(screen.queryByText('Opcional')).toBeNull();
    expect(screen.getByLabelText('Nombre').id).toBe('name');
  });

  it('Input suffix: unit inside the field, read by screen readers after the hint', () => {
    render(
      <FormField id="late" label="Tolerancia de tardanza" hint="Después del inicio (0 a 120).">
        {(c) => <Input {...c} suffix="min" defaultValue="15" />}
      </FormField>,
    );
    const input = screen.getByLabelText('Tolerancia de tardanza');
    const ids = (input.getAttribute('aria-describedby') ?? '').split(' ');
    expect(ids[0]).toBe('late-hint');
    const unit = document.getElementById(ids[1] ?? '');
    expect(unit?.textContent).toBe('min');
    expect(input.className).toContain('pr-14');
  });

  it('Input without suffix renders a bare input (no wrapper)', () => {
    render(<Input aria-label="Nombre" />);
    const input = screen.getByLabelText('Nombre');
    expect(input.parentElement?.getAttribute('data-slot')).not.toBe('input-group');
    expect(input.getAttribute('aria-describedby')).toBeNull();
  });
});
