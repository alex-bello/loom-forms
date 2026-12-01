import { renderText, type FormDef, type FormValues } from '@loom-forms/core';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LoomFormsProvider } from './context';
import { defaultRegistry } from './fields/builtins';
import { Form } from './Form';
import { defineFieldType, type DisplayFieldProps, type DisplayRootProps } from './types';

const definition: FormDef = {
  id: 'signup',
  version: 1,
  title: 'Sign up',
  description: 'Tell us about yourself',
  fields: [
    { id: 'name', type: 'text', label: 'Name' },
    { id: 'contact.email', type: 'text', label: 'Email' },
    {
      id: 'plan',
      type: 'select',
      label: 'Plan',
      defaultValue: 'free',
      props: {
        options: [
          { value: 'free', label: 'Free' },
          { value: 'pro', label: 'Pro' },
        ],
      },
    },
    { id: 'bio', type: 'textarea', label: 'Bio' },
    { id: 'newsletter', type: 'checkbox', label: 'Newsletter' },
  ],
};

const values: FormValues = {
  name: 'Ada Lovelace',
  contact: { email: 'ada@example.com' },
  bio: 'Line one\nLine two',
  newsletter: false,
};

/** Label → shown value, read from the rendered `<dl>`. */
function readView(): Record<string, string> {
  const terms = screen.getAllByRole('term');
  return Object.fromEntries(
    terms.map((term) => [term.textContent ?? '', term.nextElementSibling?.textContent ?? '']),
  );
}

describe('<Form mode="display">', () => {
  it('renders a read-only description list with no form controls', () => {
    const { container } = render(<Form mode="display" definition={definition} values={values} />);
    expect(screen.getByRole('heading', { name: 'Sign up' })).toBeInTheDocument();
    expect(screen.getByText('Tell us about yourself')).toBeInTheDocument();
    expect(container.querySelector('form, input, select, textarea, button')).toBeNull();
    expect(readView()).toEqual({
      Name: 'Ada Lovelace',
      Email: 'ada@example.com',
      Plan: '—',
      Bio: 'Line one\nLine two',
      Newsletter: 'No',
    });
  });

  it('shows exactly the given values: defaults are not filled in', () => {
    render(<Form mode="display" definition={definition} values={{}} />);
    // `plan` has defaultValue "free", but display mode never invents answers.
    expect(readView().Plan).toBe('—');
    expect(screen.getAllByRole('definition').every((dd) => dd.parentElement?.hasAttribute('data-empty'))).toBe(true);
  });

  it('uses emptyText for unanswered fields', () => {
    render(<Form mode="display" definition={definition} values={values} emptyText="Not answered" />);
    expect(readView().Plan).toBe('Not answered');
  });

  it('agrees with renderText on every answered field', () => {
    render(<Form mode="display" definition={definition} values={values} />);
    const shown = Object.entries(readView())
      .filter(([, text]) => text !== '—')
      .map(([label, text]) => (text.includes('\n') ? `${label}:\n${text.replace(/^/gm, '  ')}` : `${label}: ${text}`));
    expect(shown.join('\n')).toBe(renderText(definition, values, defaultRegistry));
  });

  it("uses a type's Display component when it has one", () => {
    const rating = defineFieldType<number | null>({
      type: 'rating',
      label: 'Rating',
      emptyValue: null,
      toText: (value) => (value == null ? '' : `${value} / 5`),
      Edit: () => null,
      Display: ({ value, field }) => <span data-testid="stars">{`${'★'.repeat(value ?? 0)} (${field.label})`}</span>,
    });
    const def: FormDef = {
      id: 'r',
      version: 1,
      fields: [
        { id: 'score', type: 'rating', label: 'Score' },
        { id: 'other', type: 'rating', label: 'Other' },
      ],
    };
    render(<Form mode="display" definition={def} values={{ score: 3 }} registry={defaultRegistry.with(rating)} />);
    expect(screen.getByTestId('stars')).toHaveTextContent('★★★ (Score)');
    // An empty value shows emptyText rather than calling Display.
    expect(readView().Other).toBe('—');
  });

  it('shows generic text for unregistered types instead of a placeholder', () => {
    const def: FormDef = { id: 'u', version: 1, fields: [{ id: 'address', type: 'address', label: 'Address' }] };
    render(<Form mode="display" definition={def} values={{ address: { city: 'Paris' } }} />);
    expect(readView()).toEqual({ Address: '{"city":"Paris"}' });
  });
});

describe('display customisation', () => {
  function CardRoot({ definition: def, children }: DisplayRootProps) {
    return (
      <section aria-label={`${def.id} summary`} className="card">
        {children}
      </section>
    );
  }
  function Row({ label, text, empty, fieldType }: DisplayFieldProps) {
    return (
      <p data-testid="row" data-known={fieldType !== undefined}>
        {label} = {empty ? 'n/a' : text}
      </p>
    );
  }

  it('uses DisplayRoot and DisplayField from a provider', () => {
    render(
      <LoomFormsProvider components={{ DisplayRoot: CardRoot, DisplayField: Row }}>
        <Form mode="display" definition={definition} values={values} />
      </LoomFormsProvider>,
    );
    const root = screen.getByRole('region', { name: 'signup summary' });
    const rows = within(root).getAllByTestId('row');
    expect(rows.map((row) => row.textContent)).toEqual([
      'Name = Ada Lovelace',
      'Email = ada@example.com',
      'Plan = n/a',
      'Bio = Line one\nLine two',
      'Newsletter = No',
    ]);
    expect(rows[0]).toHaveAttribute('data-known', 'true');
  });

  it('lets <Form components> override the provider', () => {
    function Other({ label }: DisplayFieldProps) {
      return <p data-testid="other">{label}</p>;
    }
    render(
      <LoomFormsProvider components={{ DisplayField: Row }}>
        <Form mode="display" definition={definition} values={values} components={{ DisplayField: Other }} />
      </LoomFormsProvider>,
    );
    expect(screen.queryAllByTestId('row')).toHaveLength(0);
    expect(screen.getAllByTestId('other')).toHaveLength(5);
  });
});

describe('FormProps types', () => {
  it('rejects props that belong to the other mode', () => {
    // These lines only need to compile (or fail to) under `pnpm typecheck`.
    const checks = () => (
      <>
        {/* @ts-expect-error onSubmit is edit-only */}
        <Form mode="display" definition={definition} values={values} onSubmit={() => {}} />
        {/* @ts-expect-error initialValues is edit-only */}
        <Form mode="display" definition={definition} values={values} initialValues={values} />
        {/* @ts-expect-error onChange is edit-only */}
        <Form mode="display" definition={definition} values={values} onChange={() => {}} />
        {/* @ts-expect-error values is required in display mode */}
        <Form mode="display" definition={definition} />
        {/* @ts-expect-error values belongs to display mode */}
        <Form definition={definition} values={values} />
        {/* @ts-expect-error emptyText belongs to display mode */}
        <Form mode="edit" definition={definition} emptyText="—" />
        <Form definition={definition} initialValues={values} onSubmit={() => {}} />
      </>
    );
    expect(typeof checks).toBe('function');
  });
});
