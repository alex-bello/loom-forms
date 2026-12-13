import { FormBuilder } from '@loom-forms/builder';
import { checkDefinition, Form, LoomFormsProvider, parseFormDef, renderMarkdown, renderText, type FormDef, type FormValues } from '@loom-forms/react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { baseUiComponents } from '../adapters/baseui';
import { registries } from '../registries';
import { axeViolations } from '../test/axe';
import { totalField } from './total';

const invoice: FormDef = {
  id: 'invoice',
  version: 1,
  fields: [
    {
      kind: 'section',
      id: 'amounts',
      title: 'Amounts',
      fields: [
        { id: 'a', type: 'number', label: 'Rent' },
        { id: 'b', type: 'number', label: 'Food' },
        { id: 'c', type: 'number', label: 'Travel' },
      ],
    },
    { id: 'sum', type: 'total', label: 'Total', props: { sourceFields: ['a', 'b', 'c'] } },
  ],
};

const renderers: Array<[string, keyof typeof registries, (children: ReactNode) => ReactNode]> = [
  ['the unstyled defaults', 'default', (children) => children],
  ['the Base UI adapter', 'baseui', (children) => <LoomFormsProvider components={baseUiComponents}>{children}</LoomFormsProvider>],
];

const output = () => screen.getByRole('status', { name: 'Total' });

describe('the total field type', () => {
  it('registers in both playground registries and passes checkDefinition', () => {
    expect(registries.default.get('total')).toBe(totalField);
    expect(registries.baseui.get('total')).toBe(totalField);
    expect(checkDefinition(invoice, registries.default)).toEqual([]);
  });

  it('warns about no sources, required and validation, field by field', () => {
    const field = (extra: object) => ({ id: 't', type: 'total', label: 'T', ...extra });
    const check = (extra: object) => totalField.checkField!(field(extra) as never).map((issue) => [issue.path.join('.'), issue.severity]);
    expect(check({})).toEqual([['props.sourceFields', 'warning']]);
    expect(check({ props: { sourceFields: ['a'] } })).toEqual([]);
    expect(check({ props: { sourceFields: ['a'] }, required: true, validation: { min: 1 } })).toEqual([
      ['required', 'warning'],
      ['validation', 'warning'],
    ]);
  });

  it('adds up, rounds float artefacts and counts anything that is not a number as 0, without a form context', () => {
    const field = { id: 't', type: 'total', label: 'T', props: { sourceFields: ['x', 'y', 'z'] } } as never;
    const form = (values: Record<string, unknown>) => ({ values: {}, evaluate: () => false, setting: () => undefined, read: (id: string) => values[id] });
    const text = (values: Record<string, unknown>) => totalField.toText(null, field, { messages: {} as never, form: form(values) });
    expect(text({ x: 0.1, y: 0.2 })).toBe('0.3');
    expect(text({ x: 1, y: '2', z: Number.NaN })).toBe('1');
    expect(text({ x: null, y: undefined, z: { nested: 1 } })).toBe('0');
    expect(totalField.toText(null, field)).toBe('0');
    expect(text({ x: 1e308, y: 1e308 })).toBe('0');
  });

  it('is never empty, so required cannot block a submit', () => {
    expect(totalField.isEmpty?.(null)).toBe(false);
  });
});

describe.each(renderers)('the total field with %s', (_name, renderer, wrap) => {
  const registry = registries[renderer];

  it('shows 0 for an empty form, then follows typing and clearing live', async () => {
    const user = userEvent.setup();
    render(wrap(<Form definition={invoice} registry={registry} />));
    expect(output()).toHaveTextContent(/^0$/);
    await user.type(screen.getByLabelText('Rent'), '1');
    expect(output()).toHaveTextContent(/^1$/);
    await user.type(screen.getByLabelText('Food'), '2');
    await user.type(screen.getByLabelText('Travel'), '3.5');
    expect(output()).toHaveTextContent(/^6\.5$/);
    await user.clear(screen.getByLabelText('Food'));
    expect(output()).toHaveTextContent(/^4\.5$/);
  });

  it('submits null for the total, never the sum', async () => {
    const user = userEvent.setup();
    const submitted: FormValues[] = [];
    render(wrap(<Form definition={invoice} registry={registry} onSubmit={(values) => void submitted.push(values)} />));
    await user.type(screen.getByLabelText('Rent'), '4');
    await user.click(screen.getByRole('button', { name: /submit/i }));
    expect(submitted).toEqual([{ a: 4, b: null, c: null, sum: null }]);
  });

  it('submits a required total, which only gets a warning', async () => {
    const user = userEvent.setup();
    const submitted: FormValues[] = [];
    const required: FormDef = { ...invoice, fields: [invoice.fields[0]!, { ...(invoice.fields[1] as object), required: true } as never] };
    render(wrap(<Form definition={required} registry={registry} onSubmit={(values) => void submitted.push(values)} />));
    await user.type(screen.getByLabelText('Rent'), '4');
    await user.click(screen.getByRole('button', { name: /submit/i }));
    expect(submitted).toEqual([{ a: 4, b: null, c: null, sum: null }]);
  });

  it('counts a hidden source and a total source as 0', async () => {
    const user = userEvent.setup();
    const form: FormDef = {
      ...invoice,
      fields: [
        { id: 'show', type: 'checkbox', label: 'Include extras' },
        { id: 'a', type: 'number', label: 'Rent' },
        { id: 'extra', type: 'number', label: 'Extras', showIf: { field: 'show', equals: true } },
        { id: 'first', type: 'total', label: 'First total', props: { sourceFields: ['a', 'extra'] } },
        { id: 'second', type: 'total', label: 'Second total', props: { sourceFields: ['a', 'first'] } },
      ],
    };
    render(wrap(<Form definition={form} registry={registry} initialValues={{ a: 2, extra: 10 }} />));
    const first = screen.getByRole('status', { name: 'First total' });
    expect(first).toHaveTextContent(/^2$/); // `extra` is hidden, so it reads as missing
    expect(screen.getByRole('status', { name: 'Second total' })).toHaveTextContent(/^2$/); // `first` is a total: 0
    await user.click(screen.getByRole('checkbox', { name: 'Include extras' }));
    expect(first).toHaveTextContent(/^12$/);
    expect(screen.getByRole('status', { name: 'Second total' })).toHaveTextContent(/^2$/);
  });

  it('sums only the item’s own sources in a repeating group', async () => {
    const user = userEvent.setup();
    const form: FormDef = {
      id: 'orders',
      version: 1,
      fields: [
        { id: 'tax', type: 'number', label: 'Tax' },
        {
          kind: 'repeat',
          id: 'lines',
          title: 'Lines',
          itemLabel: 'Line',
          minItems: 2,
          fields: [
            { id: 'price', type: 'number', label: 'Price' },
            { id: 'qty', type: 'number', label: 'Quantity' },
            { id: 'sum', type: 'total', label: 'Line total', props: { sourceFields: ['price', 'qty', 'tax'] } },
          ],
        },
      ],
    };
    render(wrap(<Form definition={form} registry={registry} initialValues={{ tax: 100, lines: [{ price: 1, qty: 2 }, { price: 10, qty: 20 }] }} />));
    const totals = () => screen.getAllByRole('status', { name: /Line total/ }).map((node) => node.textContent);
    expect(totals()).toEqual(['103', '130']); // a field outside the group reads the same in every item
    await user.clear(screen.getAllByLabelText('Price')[1]!);
    await user.type(screen.getAllByLabelText('Price')[1]!, '5');
    expect(totals()).toEqual(['103', '125']); // only the edited item changed
  });

  it('is labelled, tied to its sources and a polite live region, and has no axe violations', async () => {
    const { container } = render(wrap(<Form definition={invoice} registry={registry} />));
    const total = output();
    expect(total.tagName).toBe('OUTPUT');
    expect(total).toHaveAttribute('aria-live', 'polite');
    expect(total).not.toHaveAttribute('tabindex');
    const sources = (total.getAttribute('for') ?? '').split(' ');
    expect(sources).toHaveLength(3);
    expect(sources.map((id) => container.querySelector(`[id="${id}"]`)?.tagName)).toEqual(['INPUT', 'INPUT', 'INPUT']);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('the total field in the builder', () => {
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

  it('appears in the palette and keeps its source fields in the definition', async () => {
    const user = userEvent.setup();
    let latest: FormDef | undefined;
    render(<Harness onDefinition={(def) => (latest = def)} />);
    await user.click(within(screen.getByRole('region', { name: 'Palette' })).getByRole('button', { name: 'Total' }));
    expect(latest!.fields).toEqual([{ id: 'total1', type: 'total', label: 'Total' }]);
    const box = screen.getByRole('textbox', { name: 'sourceFields (JSON)' });
    await user.clear(box);
    await user.click(box);
    await user.paste('["a","b.c"]');
    expect(latest!.fields[0]).toMatchObject({ props: { sourceFields: ['a', 'b.c'] } });

    const parsed = parseFormDef(JSON.parse(JSON.stringify(latest)));
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.fields[0]).toMatchObject({ props: { sourceFields: ['a', 'b.c'] } });
  });
});

describe.each(renderers)('the total field in display, text and markdown with %s', (_name, renderer, wrap) => {
  const registry = registries[renderer];
  const lines: FormDef = {
    id: 'orders',
    version: 1,
    fields: [
      { id: 'gate', type: 'checkbox', label: 'Include extras' },
      { id: 'a', type: 'number', label: 'Rent' },
      { id: 'extra', type: 'number', label: 'Extras', showIf: { field: 'gate', equals: true } },
      { id: 'sum', type: 'total', label: 'Grand total', props: { sourceFields: ['a', 'extra'] } },
      {
        kind: 'repeat',
        id: 'lines',
        title: 'Lines',
        itemLabel: 'Line',
        fields: [
          { id: 'price', type: 'number', label: 'Price' },
          { id: 'qty', type: 'number', label: 'Quantity' },
          { id: 'sub', type: 'total', label: 'Line total', props: { sourceFields: ['price', 'qty', 'a'] } },
        ],
      },
    ],
  };
  const values = { gate: false, a: 100, extra: 5, sum: null, lines: [{ price: 1, qty: 2, sub: null }, { price: 10, qty: 20, sub: null }] };

  it('shows each total in display mode, per repeating item, with a hidden source as 0', () => {
    render(wrap(<Form mode="display" definition={lines} values={values} registry={registry} />));
    expect(screen.getByText('Grand total').closest('dt')?.nextElementSibling).toHaveTextContent(/^100$/);
    const subs = screen.getAllByText('Line total').map((label) => label.closest('dt')?.nextElementSibling?.textContent);
    expect(subs).toEqual(['103', '130']);
  });

  it('prints the same totals in renderText and renderMarkdown, and 0 for empty values', () => {
    const text = renderText(lines, values, registry);
    expect(text).toContain('Grand total: 100');
    expect(text).toContain('Line total: 103');
    expect(text).toContain('Line total: 130');
    expect(renderMarkdown(lines, values, registry)).toMatch(/Grand total.*100/);
    expect(renderText(lines, {}, registry)).toContain('Grand total: 0');
  });

  it('shows the same total on screen and in text once the hidden source is shown', () => {
    const shown = { ...values, gate: true };
    render(wrap(<Form mode="display" definition={lines} values={shown} registry={registry} />));
    expect(screen.getByText('Grand total').closest('dt')?.nextElementSibling).toHaveTextContent(/^105$/);
    expect(renderText(lines, shown, registry)).toContain('Grand total: 105');
  });
});
