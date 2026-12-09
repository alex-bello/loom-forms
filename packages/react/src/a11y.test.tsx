import type { FormDef } from '@loom-forms/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Form } from './Form';
import { axeViolations } from './test/axe';

/** Every built-in type, a titled and an untitled section with columns, a condition and a required checkbox. */
const definition: FormDef = {
  id: 'event',
  version: 1,
  title: 'Event registration',
  description: 'Tell us about you.',
  fields: [
    { id: 'name', type: 'text', label: 'Full name', required: true, description: 'As on your ID.', validation: { minLength: 2 } },
    {
      kind: 'section',
      id: 'contact',
      title: 'Contact',
      description: 'How to reach you.',
      columns: 2,
      fields: [
        { id: 'contact.email', type: 'text', label: 'Email', required: true, props: { inputType: 'email' }, span: 2 },
        { id: 'contact.byPhone', type: 'checkbox', label: 'Call me' },
        { id: 'contact.phone', type: 'text', label: 'Phone', props: { inputType: 'tel' }, showIf: { field: 'contact.byPhone', equals: true } },
      ],
    },
    {
      kind: 'section',
      id: 'layout',
      columns: 2,
      fields: [
        { id: 'guests', type: 'number', label: 'Guests', validation: { min: 0, max: 5 } },
        { id: 'plan', type: 'select', label: 'Ticket', required: true, props: { options: [{ value: 'a', label: 'Standard' }, { value: 'b', label: 'VIP' }] } },
      ],
    },
    { id: 'notes', type: 'textarea', label: 'Notes', placeholder: 'Anything else?' },
    {
      kind: 'section',
      id: 'when',
      columns: 2,
      fields: [
        { id: 'arrival', type: 'date', label: 'Arrival date', description: 'The day you get here.', props: { min: '2026-12-01' } },
        { id: 'slot', type: 'datetime', label: 'Arrival time' },
        { id: 'stay', type: 'date-range', label: 'Stay', description: 'First and last night.', span: 2 },
      ],
    },
    { id: 'terms', type: 'checkbox', label: 'I agree to the terms', required: true },
  ],
};

describe('accessibility of the edit form (axe)', () => {
  it('has no violations when pristine', async () => {
    const { container } = render(<Form definition={definition} />);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('has no violations with every error showing after a failed submit', async () => {
    const user = userEvent.setup();
    const { container } = render(<Form definition={definition} initialValues={{ name: 'A', guests: 9 }} />);
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(screen.getAllByText('This field is required').length).toBeGreaterThan(0);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('has no violations with a field shown by a condition', async () => {
    const { container } = render(<Form definition={definition} initialValues={{ contact: { byPhone: true } }} />);
    expect(screen.getByLabelText('Phone')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('has no violations when disabled', async () => {
    const { container } = render(<Form definition={definition} disabled />);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('has no violations with an unregistered field type', async () => {
    const withUnknown: FormDef = { ...definition, fields: [...definition.fields, { id: 'sig', type: 'signature', label: 'Signature' }] };
    const { container } = render(<Form definition={withUnknown} />);
    expect(await axeViolations(container)).toEqual([]);
  });
});

const stepped: FormDef = {
  id: 'stepped',
  version: 1,
  title: 'Stepped form',
  fields: [
    {
      kind: 'step',
      id: 'about',
      title: 'About you',
      description: 'Who you are.',
      fields: [
        { id: 'name', type: 'text', label: 'Name', required: true },
        { id: 'hasPet', type: 'checkbox', label: 'Pet owner' },
      ],
    },
    {
      kind: 'step',
      id: 'pets',
      title: 'Your pets',
      showIf: { field: 'hasPet', equals: true },
      fields: [{ kind: 'section', id: 'petExtras', title: 'Extras', fields: [{ id: 'petName', type: 'text', label: 'Pet name' }] }],
    },
  ],
};

describe('accessibility of a stepped form (axe)', () => {
  it('has no violations in edit mode, with a step shown by a condition and with errors', async () => {
    const { container } = render(<Form definition={stepped} initialValues={{ hasPet: true }} />);
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Submit' }));
    expect(await axeViolations(container)).toEqual([]);
  });

  it('has no violations in the read-only view', async () => {
    const { container } = render(<Form mode="display" definition={stepped} values={{ name: 'Ada', hasPet: true, petName: 'Rex' }} />);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('accessibility of the read-only view (axe)', () => {
  it('has no violations with answers, empty fields and sections', async () => {
    const values = {
      name: 'Ada',
      contact: { email: 'ada@example.com', byPhone: false },
      notes: 'Line one\nLine two',
      arrival: '2026-12-03',
      stay: { start: '2026-12-03', end: '2026-12-10' },
      terms: true,
    };
    const { container } = render(<Form mode="display" definition={definition} values={values} />);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('the axe helper', () => {
  it('reports violations', async () => {
    const { container } = render(
      <div>
        <input type="text" />
        <img src="x.png" />
      </div>,
    );
    const violations = await axeViolations(container);
    expect(violations.some((line) => line.startsWith('label:'))).toBe(true);
    expect(violations.some((line) => line.startsWith('image-alt:'))).toBe(true);
  });
});

describe('screen-reader details found in the VoiceOver review', () => {
  it('marks required controls with aria-required, not the native attribute that makes an empty control invalid', () => {
    const { container } = render(<Form definition={definition} />);
    const required = ['Full name', 'Email', 'Ticket', 'I agree to the terms'].map((label) => screen.getByLabelText(label, { exact: false }));
    for (const control of required) {
      expect(control).toBeRequired();
      expect(control).toHaveAttribute('aria-required', 'true');
      // An empty native-required control fails constraint validation, which VoiceOver reads as "invalid data".
      expect(control).not.toHaveAttribute('required');
      expect(control.matches(':invalid')).toBe(false);
    }
    expect(screen.getByLabelText('Notes')).not.toHaveAttribute('aria-required');
    expect(container.querySelectorAll('[aria-required]')).toHaveLength(required.length);
  });

  it('names each titled section in the read-only view as a group, like the fieldset in edit mode', () => {
    render(<Form mode="display" definition={definition} values={{ name: 'Ada' }} />);
    expect(screen.getByRole('group', { name: 'Contact' })).toBeInTheDocument();
    // The untitled section only groups fields for layout, so it has no role.
    expect(screen.getAllByRole('group')).toHaveLength(1);
  });
});
