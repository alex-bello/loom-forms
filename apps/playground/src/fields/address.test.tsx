import { FormBuilder } from '@loom-forms/builder';
import { checkDefinition, Form, LoomFormsProvider, parseFormDef, renderMarkdown, renderText, type FormDef, type FormValues } from '@loom-forms/react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { baseUiComponents } from '../adapters/baseui';
import { registries } from '../registries';
import { addressField } from './address';

const form: FormDef = {
  id: 'order',
  version: 1,
  fields: [
    { id: 'name', type: 'text', label: 'Name' },
    { id: 'delivery', type: 'address', label: 'Delivery address', required: true },
  ],
};

const renderers: Array<[string, keyof typeof registries, (children: ReactNode) => ReactNode]> = [
  ['the unstyled defaults', 'default', (children) => children],
  ['the Base UI adapter', 'baseui', (children) => <LoomFormsProvider components={baseUiComponents}>{children}</LoomFormsProvider>],
];

describe('the address field type', () => {
  it('registers in both playground registries', () => {
    expect(registries.default.get('address')).toBe(addressField);
    expect(registries.baseui.get('address')).toBe(addressField);
  });

  it('treats null and blank parts as empty, and validates the parts every address needs', () => {
    const validate = (value: unknown) => addressField.validate!(value as never, form.fields[1] as never);
    expect(addressField.isEmpty!(null)).toBe(true);
    expect(addressField.isEmpty!({ street: ' ', city: '', postcode: '', country: '' })).toBe(true);
    // Stored values are untrusted: missing answers and malformed objects read as blank.
    for (const odd of [undefined, 'Main St', 42, { street: 7 }]) expect(addressField.isEmpty!(odd as never)).toBe(true);
    expect(addressField.toText({ street: 7, city: 'Springfield' } as never, form.fields[1] as never)).toBe('Springfield');
    expect(validate(null)).toBeUndefined();
    expect(validate({ street: '', city: '', postcode: '12345', country: '' })).toBe('Enter the street and city');
    expect(validate({ street: '1 Main St', city: '', postcode: '', country: '' })).toBe('Enter the city');
    expect(validate({ street: '1 Main St', city: 'Springfield', postcode: '', country: '' })).toBeUndefined();
  });

  it('writes text over several lines, leaving out blank parts, and nothing when empty', () => {
    const toText = (value: unknown) => addressField.toText(value as never, form.fields[1] as never);
    expect(toText(null)).toBe('');
    expect(toText({ street: ' 1 Main St ', city: 'Springfield', postcode: '12345', country: '' })).toBe('1 Main St\n12345 Springfield');
    expect(toText({ street: '1 Main St', city: 'Springfield', postcode: '', country: 'USA' })).toBe('1 Main St\nSpringfield\nUSA');
  });
});

describe.each(renderers)('the address field with %s', (_name, renderer, wrap) => {
  const registry = registries[renderer];

  it('fills in, reports required and its own errors, and submits an object value', async () => {
    const user = userEvent.setup();
    const submitted: FormValues[] = [];
    render(wrap(<Form definition={form} registry={registry} onSubmit={(values) => void submitted.push(values)} />));
    const group = screen.getByRole('group', { name: 'Delivery address' });
    const submit = screen.getByRole('button', { name: /submit/i });

    await user.click(submit);
    expect(await screen.findByText('This field is required')).toBeInTheDocument();
    expect(within(group).getByRole('textbox', { name: /Street/ })).toHaveAttribute('aria-invalid', 'true');
    expect(within(group).getByRole('textbox', { name: /City/ })).toHaveAttribute('aria-invalid', 'true');

    await user.type(within(group).getByRole('textbox', { name: /Street/ }), '1 Main St');
    await user.click(submit);
    expect(await screen.findByText('Enter the city')).toBeInTheDocument();
    expect(within(group).getByRole('textbox', { name: /Street/ })).not.toHaveAttribute('aria-invalid');

    await user.type(within(group).getByRole('textbox', { name: /City/ }), 'Springfield');
    await user.type(within(group).getByRole('textbox', { name: 'Postcode' }), '12345');
    await user.click(submit);
    expect(submitted).toEqual([{ name: '', delivery: { street: '1 Main St', city: 'Springfield', postcode: '12345', country: '' } }]);
  });

  it('is cleared back to null, and applies its settings', async () => {
    const user = userEvent.setup();
    const changes: FormValues[] = [];
    const settings: FormDef = { ...form, fields: [{ ...form.fields[1]!, props: { showCountry: false, postcodeLabel: 'ZIP code' } }] };
    render(wrap(<Form definition={settings} registry={registry} onChange={(values) => void changes.push(values)} />));
    const group = screen.getByRole('group', { name: 'Delivery address' });
    expect(within(group).queryByRole('textbox', { name: 'Country' })).toBeNull();
    await user.type(within(group).getByRole('textbox', { name: 'ZIP code' }), '9');
    expect(changes.at(-1)).toMatchObject({ delivery: { street: '', city: '', postcode: '9', country: '' } });
    await user.clear(within(group).getByRole('textbox', { name: 'ZIP code' }));
    expect(changes.at(-1)).toMatchObject({ delivery: null });
  });

  it('shows the address in the read-only view', () => {
    const values = { name: 'Ada', delivery: { street: '1 Main St', city: 'Springfield', postcode: '12345', country: 'USA' } };
    const { container } = render(wrap(<Form mode="display" definition={form} values={values} registry={registry} />));
    const address = container.querySelector('address.address-display')!;
    expect([...address.children].map((line) => line.textContent)).toEqual(['1 Main St', '12345 Springfield', 'USA']);
  });
});

describe('the address field in text and markdown', () => {
  const values = { name: 'Ada', delivery: { street: '*1* Main St', city: 'Springfield', postcode: '12345', country: '# USA' } };

  it('writes the address under its label in renderText', () => {
    expect(renderText(form, values, registries.default)).toBe('Name: Ada\nDelivery address:\n  *1* Main St\n  12345 Springfield\n  # USA');
  });

  it('escapes it and breaks lines in renderMarkdown', () => {
    expect(renderMarkdown(form, values, registries.default)).toBe(
      '- **Name:** Ada\n- **Delivery address:**\\\n  \\*1\\* Main St\\\n  12345 Springfield\\\n  \\# USA',
    );
  });

  it('leaves an empty address out of both', () => {
    expect(renderText(form, { name: 'Ada', delivery: null }, registries.default)).toBe('Name: Ada');
    expect(renderMarkdown(form, { name: 'Ada' }, registries.default)).toBe('- **Name:** Ada');
  });
});

describe('the address field in the builder', () => {
  function Harness({ onDefinition }: { onDefinition(def: FormDef): void }) {
    const [definition, setDefinition] = useState<FormDef>({ id: 'built', version: 1, fields: [] });
    return (
      <FormBuilder
        definition={definition}
        registry={registries.default}
        onChange={(next) => {
          onDefinition(next);
          setDefinition(next);
        }}
      />
    );
  }

  it('appears in the palette, and builds a definition that parses and checks cleanly', async () => {
    const user = userEvent.setup();
    let latest: FormDef | undefined;
    render(<Harness onDefinition={(def) => (latest = def)} />);
    const palette = within(screen.getByRole('region', { name: 'Palette' }));
    await user.click(palette.getByRole('button', { name: 'Address' }));
    expect(latest!.fields).toEqual([{ id: 'address1', type: 'address', label: 'Address' }]);

    // Generated settings: a checkbox and a text input from the propsSchema; defaults stay out of `props`.
    const settings = screen.getByRole('group', { name: 'Address settings' });
    await user.click(within(settings).getByRole('checkbox', { name: 'Show country' }));
    await user.clear(within(settings).getByRole('textbox', { name: 'Postcode label' }));
    await user.type(within(settings).getByRole('textbox', { name: 'Postcode label' }), 'ZIP');
    expect(latest!.fields[0]).toMatchObject({ props: { showCountry: false, postcodeLabel: 'ZIP' } });

    // The default value is edited with the address field's own control.
    const defaults = screen.getByRole('group', { name: 'Default value' });
    await user.type(within(defaults).getByRole('textbox', { name: /Street/ }), '1 Main St');
    expect(latest!.fields[0]).toMatchObject({ defaultValue: { street: '1 Main St', city: '', postcode: '', country: '' } });

    const parsed = parseFormDef(JSON.parse(JSON.stringify(latest)));
    expect(parsed.success).toBe(true);
    expect(checkDefinition(latest!, registries.default)).toEqual([]);
  });
});

describe('the address field in another language', () => {
  const german = { addressStreet: 'Straße', addressCity: 'Ort', addressCountry: 'Land', addressMissing: () => 'Bitte Straße und Ort angeben' };

  it('labels its parts and reports its error from the catalog in use', async () => {
    const user = userEvent.setup();
    render(
      <LoomFormsProvider messages={german}>
        <Form definition={form} registry={registries.default} />
      </LoomFormsProvider>,
    );
    const group = screen.getByRole('group', { name: 'Delivery address' });
    expect(within(group).getByRole('textbox', { name: 'Ort' })).toBeInTheDocument();
    await user.type(within(group).getByRole('textbox', { name: 'Land' }), 'DE');
    await user.click(screen.getByRole('button', { name: /submit/i }));
    expect(await screen.findByText('Bitte Straße und Ort angeben')).toBeInTheDocument();
  });

  it('falls back to English for keys the catalog lacks', () => {
    render(
      <LoomFormsProvider messages={{ addressCity: 'Ort' }}>
        <Form definition={form} registry={registries.default} />
      </LoomFormsProvider>,
    );
    expect(screen.getByRole('textbox', { name: 'Street' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Ort' })).toBeInTheDocument();
  });
});

describe('the address field with a screen reader', () => {
  it('reads the description on the first input, and the error on each part that needs it', async () => {
    const user = userEvent.setup();
    const described: FormDef = { ...form, fields: [{ ...form.fields[1]!, description: 'Where to post your badge.' }] };
    render(<Form definition={described} registry={registries.default} initialValues={{ delivery: { street: '1 Main St' } }} />);
    const group = screen.getByRole('group', { name: 'Delivery address' });
    expect(group).not.toHaveAttribute('aria-describedby');
    expect(within(group).getByRole('textbox', { name: 'Street' })).toHaveAccessibleDescription('Where to post your badge.');
    expect(within(group).getByRole('textbox', { name: 'City' })).not.toHaveAttribute('aria-describedby');

    await user.click(screen.getByRole('button', { name: /submit/i }));
    expect(within(group).getByRole('textbox', { name: 'City' })).toHaveAccessibleDescription('Where to post your badge. Enter the city');
    expect(within(group).getByRole('textbox', { name: 'Street' })).toHaveAccessibleDescription('Where to post your badge. Enter the city');
    expect(within(group).getByRole('textbox', { name: 'Postcode' })).not.toHaveAttribute('aria-describedby');
  });

  it('reports leaving the field only when focus leaves the group, so City is not invalid before it is reached', async () => {
    const user = userEvent.setup();
    render(<Form definition={form} registry={registries.default} />);
    const group = screen.getByRole('group', { name: 'Delivery address' });
    await user.type(within(group).getByRole('textbox', { name: 'Street' }), '1 Main St');
    await user.tab();
    expect(within(group).getByRole('textbox', { name: 'City' })).toHaveFocus();
    expect(within(group).getByRole('textbox', { name: 'City' })).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByText('Enter the city')).toBeNull();

    await user.tab(); // Postcode
    await user.tab(); // Country
    await user.tab(); // out of the group
    expect(group).not.toContainElement(document.activeElement as HTMLElement);
    expect(await screen.findByText('Enter the city')).toBeInTheDocument();
    expect(within(group).getByRole('textbox', { name: 'City' })).toHaveAttribute('aria-invalid', 'true');
  });

  it('reads the rating’s description on its first star', () => {
    render(<Form definition={{ id: 'r', version: 1, fields: [{ id: 'score', type: 'rating', label: 'Score', description: 'How was it?' }] }} registry={registries.default} />);
    const group = screen.getByRole('group', { name: 'Score' });
    expect(group).not.toHaveAttribute('aria-describedby');
    expect(within(group).getByRole('button', { name: '1 of 5' })).toHaveAccessibleDescription('How was it?');
  });
});
