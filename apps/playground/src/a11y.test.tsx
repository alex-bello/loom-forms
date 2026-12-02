import { Form, LoomFormsProvider, parseFormDef, type FormDef } from '@loom-forms/react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { baseUiComponents } from './adapters/baseui';
import { registries } from './registries';
import sample from './sample-form.json';
import { axeViolations } from './test/axe';

const parsed = parseFormDef(sample);
if (!parsed.success) throw new Error('The sample form is invalid');
const definition: FormDef = parsed.data;

const renderers: Array<[string, keyof typeof registries, (children: ReactNode) => ReactNode]> = [
  ['the unstyled defaults', 'default', (children) => children],
  ['the Base UI adapter', 'baseui', (children) => <LoomFormsProvider components={baseUiComponents}>{children}</LoomFormsProvider>],
];

describe.each(renderers)('accessibility of the sample form with %s (axe)', (_name, renderer, wrap) => {
  const registry = registries[renderer];

  it('has no violations when pristine, including the address and rating fields', async () => {
    const { container } = render(wrap(<Form definition={definition} registry={registry} />));
    expect(screen.getByRole('group', { name: 'Delivery address' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('has no violations with errors showing, including the address field’s own', async () => {
    const user = userEvent.setup();
    const { container } = render(wrap(<Form definition={definition} registry={registry} initialValues={{ delivery: { street: '1 Main St' }, excitement: 3 }} />));
    await user.click(screen.getByRole('button', { name: /submit/i }));
    expect(await screen.findByText('Enter the city')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('has no violations in the read-only view', async () => {
    const values = { name: 'Ada', delivery: { street: '1 Main St', city: 'Springfield', postcode: '', country: '' }, excitement: 4, terms: true };
    const { container } = render(wrap(<Form mode="display" definition={definition} values={values} registry={registry} />));
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe.each(renderers)('what a screen reader reads first in the sample form with %s', (_name, renderer, wrap) => {
  const registry = registries[renderer];

  it('marks required controls with aria-required only, so an empty one is not read as invalid before anything is typed', () => {
    const { container } = render(wrap(<Form definition={definition} registry={registry} />));
    const required = [...container.querySelectorAll('[aria-required="true"]')];
    expect(required.length).toBeGreaterThanOrEqual(4); // name, email, ticket, terms
    // The native attribute (even on hidden inputs) makes an empty control fail the browser's
    // constraint check, which VoiceOver announces as "invalid data".
    expect(container.querySelectorAll('[required]')).toHaveLength(0);
    expect(container.querySelectorAll(':invalid')).toHaveLength(0);
    expect(container.querySelectorAll('[aria-invalid="true"]')).toHaveLength(0);
  });

  it('describes fields in words meant for the person filling in the form', () => {
    const texts = [definition.description, ...JSON.stringify(definition).match(/"description":"[^"]*"/g)!];
    for (const text of texts) expect(text).not.toMatch(/field type|JSON|re-render|column|playground/i);
  });
});
