import { MAX_REPEAT_ITEMS, type FormDef } from '@loom-forms/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { LoomFormsProvider } from './context';
import { Form } from './Form';
import { defaultFormMessages, useFormMessages, type FormMessages } from './messages';
import { pseudo, untranslated } from './test/pseudo';

const def: FormDef = {
  id: 'f',
  version: 1,
  fields: [
    { id: 'name', type: 'text', label: 'Name', required: true },
    { id: 'plan', type: 'select', label: 'Plan', props: { options: [{ value: 'a', label: 'A' }] } },
    { id: 'news', type: 'checkbox', label: 'News' },
    { id: 'sig', type: 'signature', label: 'Signature' },
  ],
};

const german: Partial<FormMessages> = {
  required: () => 'Pflichtfeld',
  submit: 'Absenden',
  emptyValue: 'k. A.',
  selectPlaceholder: 'Bitte wählen…',
  unknownField: (type) => `Unbekannter Feldtyp ${type}`,
  yes: 'Ja',
};

describe('form messages', () => {
  it('uses the English defaults', async () => {
    const user = userEvent.setup();
    render(<Form definition={def} />);
    expect(screen.getByRole('option', { name: 'Select…' })).toBeInTheDocument();
    expect(screen.getByText('Unknown field type “signature” for field “sig”')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(screen.getByText('This field is required')).toBeInTheDocument();
  });

  it('takes a catalog from <Form messages>, including validation messages', async () => {
    const user = userEvent.setup();
    render(<Form definition={def} messages={german} />);
    expect(screen.getByRole('option', { name: 'Bitte wählen…' })).toBeInTheDocument();
    expect(screen.getByText('Unbekannter Feldtyp signature')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Absenden' }));
    expect(screen.getByText('Pflichtfeld')).toBeInTheDocument();
  });

  it('merges nested providers and the form’s own catalog, innermost last', () => {
    render(
      <LoomFormsProvider messages={{ submit: 'Outer', selectPlaceholder: 'Outer pick' }}>
        <LoomFormsProvider messages={{ submit: 'Inner' }}>
          <Form definition={def} messages={{ unknownField: () => 'Own' }} />
        </LoomFormsProvider>
      </LoomFormsProvider>,
    );
    expect(screen.getByRole('button', { name: 'Inner' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Outer pick' })).toBeInTheDocument();
    expect(screen.getByText('Own')).toBeInTheDocument();
  });

  it('lets submitLabel and emptyText win over the catalog', () => {
    const { unmount } = render(<Form definition={def} messages={german} submitLabel="Go" />);
    expect(screen.getByRole('button', { name: 'Go' })).toBeInTheDocument();
    unmount();
    render(<Form mode="display" definition={def} values={{}} messages={german} emptyText="none" />);
    expect(screen.getAllByText('none').length).toBeGreaterThan(0);
  });

  it('writes the catalog’s words and empty value in the read-only view', () => {
    render(<Form mode="display" definition={def} values={{ news: true }} messages={german} />);
    expect(screen.getByText('Ja')).toBeInTheDocument();
    expect(screen.getAllByText('k. A.')).toHaveLength(3);
  });

  it('gives components the catalog in effect through useFormMessages', () => {
    function Probe() {
      return <output>{useFormMessages().submitting}</output>;
    }
    const { rerender } = render(<Probe />);
    expect(screen.getByRole('status')).toHaveTextContent(defaultFormMessages.submitting);
    rerender(
      <LoomFormsProvider messages={{ submitting: 'Wird gesendet…' }}>
        <Probe />
      </LoomFormsProvider>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Wird gesendet…');
  });
});

describe('the pseudo-locale', () => {
  const sample: FormDef = {
    id: 'f',
    version: 1,
    title: '§Event',
    description: '§Tell us about you',
    fields: [
      { id: 'name', type: 'text', label: '§Name', required: true, description: '§As on your ticket', placeholder: '§Ada' },
      { kind: 'section', id: 'more', title: '§More', description: '§Optional', columns: 2, fields: [
        { id: 'age', type: 'number', label: '§Age', validation: { min: 18 } },
        { id: 'plan', type: 'select', label: '§Plan', props: { options: [{ value: 'a', label: '§A' }] } },
      ] },
      { id: 'news', type: 'checkbox', label: '§News', required: true },
      { id: 'sig', type: 'signature', label: '§Signature' },
    ],
  };

  it('leaves no built-in text untranslated in the edit form, with errors showing', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <LoomFormsProvider messages={pseudo(defaultFormMessages)}>
        <Form definition={sample} initialValues={{ age: 3 }} />
      </LoomFormsProvider>,
    );
    await user.click(screen.getByRole('button', { name: '⟦Submit⟧' }));
    expect(screen.getAllByText('⟦This field is required⟧')).toHaveLength(2);
    expect(screen.getByText('⟦Must be at least 18⟧')).toBeInTheDocument();
    expect(untranslated(container)).toEqual([]);
  });

  it('leaves no built-in text untranslated in the read-only view', () => {
    const { container } = render(<Form mode="display" definition={sample} values={{ news: false, age: 40 }} messages={pseudo(defaultFormMessages)} />);
    expect(screen.getByText('⟦No⟧')).toBeInTheDocument();
    expect(untranslated(container)).toEqual([]);
  });

  const family: FormDef = {
    id: 'family',
    version: 1,
    fields: [
      { kind: 'repeat', id: 'kids', title: '§Kids', itemLabel: '§Kid', minItems: 2, fields: [{ id: 'kidName', type: 'text', label: '§Name', required: true }] },
      { kind: 'repeat', id: 'pets', title: '§Pets', fields: [{ id: 'petName', type: 'text', label: '§Name' }] },
    ],
  };

  it('leaves no built-in text untranslated in repeating groups: buttons, headings, errors and announcements', async () => {
    const user = userEvent.setup();
    const { container } = render(<Form definition={family} initialValues={{ kids: [{}] }} messages={pseudo(defaultFormMessages)} />);
    const status = () => screen.getByRole('status').textContent!.trim();
    await user.click(screen.getByRole('button', { name: '⟦Submit⟧' }));
    expect(screen.getByText('⟦Add at least 2 items⟧')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '⟦Add §Kid⟧' }));
    expect(status()).toBe('⟦⟦§Kid 2⟧ added⟧');
    for (let n = 0; n < 3; n += 1) await user.click(screen.getByRole('button', { name: '⟦Add item⟧' }));
    await user.click(screen.getByRole('button', { name: '⟦Move ⟦Item 1⟧ down⟧' }));
    expect(status()).toMatch(/^⟦.*⟧$/);
    await user.click(screen.getByRole('button', { name: '⟦Remove ⟦Item 3⟧⟧' }));
    expect(status()).toBe('⟦⟦Item 3⟧ removed⟧');
    expect(untranslated(container)).toEqual([]);
  });

  it('leaves no built-in text untranslated in a read-only repeating group, including the line past the cap', () => {
    const kids = Array.from({ length: MAX_REPEAT_ITEMS + 2 }, (_item, index) => ({ kidName: `§${index}` }));
    const { container } = render(<Form mode="display" definition={family} values={{ kids, pets: [] }} messages={pseudo(defaultFormMessages)} />);
    expect(screen.getByText('⟦…and 2 more items⟧')).toBeInTheDocument();
    expect(untranslated(container)).toEqual([]);
  });

  it('catches text that bypasses the catalog', () => {
    const { container } = render(<Form definition={sample} />);
    expect(untranslated(container)).toEqual(expect.arrayContaining(['Submit', 'Select…', 'Unknown field type “signature” for field “sig”']));
  });
});
