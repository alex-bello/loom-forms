import { Form, LoomFormsProvider, parseFormDef, type FormDef } from '@loom-forms/react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { baseUiComponents } from './adapters/baseui';
import css from './adapters/baseui.css?inline';
import { registries } from './registries';
import spanForm from './span-form.json';
import spanWizard from './span-wizard-form.json';
import { axeViolations } from './test/axe';

const parse = (json: unknown): FormDef => {
  const result = parseFormDef(json);
  if (!result.success) throw new Error('The span sample is invalid');
  return result.data;
};

const show = (definition: FormDef, props: object = {}) =>
  render(
    <LoomFormsProvider components={baseUiComponents}>
      <Form definition={definition} registry={registries.baseui} {...props} />
    </LoomFormsProvider>,
  );

describe('a section span in the Base UI adapter', () => {
  it('sets the span on the section, for the form grid and for a step or section grid', () => {
    show(parse(spanForm));
    const home = screen.getByRole('group', { name: 'Home address' });
    expect(home).toHaveStyle({ '--bui-span': '2', '--lf-span': '2' });
    expect(home.querySelector('.bui-section-body')).toHaveStyle({ '--bui-columns': '2' });
  });

  it('gives a section without a span its parent full width', () => {
    show(parse(spanForm));
    expect(screen.getByRole('group', { name: /^Notes/ })).toHaveStyle({ '--bui-span': '4', '--lf-span': '4' });
  });

  it('does not let a section span reach its fields: the body resets it and a field sets its own', () => {
    expect(css).toMatch(/\.bui-section-body\s*\{[^}]*--bui-span:\s*1;[^}]*--lf-span:\s*1;[^}]*\}/);
    show(parse(spanForm));
    const street = screen.getAllByLabelText('Street')[0]!.closest('.bui-field') as HTMLElement;
    expect(street).toHaveStyle({ '--bui-span': '2' });
    // A field without a span sets none inline, so it takes the section body's reset of 1.
    const city = screen.getAllByLabelText('City')[0]!.closest('.bui-field') as HTMLElement;
    expect(city.style.getPropertyValue('--bui-span')).toBe('');
    expect(city.closest('.bui-section-body')).not.toBeNull();
  });

  it('spans a section inside a wizard step with columns', async () => {
    const { container } = show(parse(spanWizard));
    const billing = screen.getByRole('group', { name: 'Billing' });
    expect(billing).toHaveStyle({ '--bui-span': '2' });
    // A step's body is the library's own grid, which places the section by --lf-span.
    expect(billing).toHaveStyle({ '--lf-span': '2' });
    expect(billing.parentElement).toHaveClass('lf-section-body');
    expect(billing.parentElement).toHaveStyle({ '--lf-columns': '4' });
    expect(await axeViolations(container)).toEqual([]);
  });
});
