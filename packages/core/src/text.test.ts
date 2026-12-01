import { describe, expect, it } from 'vitest';
import {
  checkboxFieldType,
  coreRegistry,
  numberFieldType,
  selectFieldType,
  textareaFieldType,
  textFieldType,
  valueToText,
} from './builtins';
import type { FieldTypeCore } from './registry';
import type { FieldDef, FormDef } from './schema';
import { getTextEntries, renderText } from './text';

const definition: FormDef = {
  id: 'signup',
  version: 1,
  title: 'Sign up',
  fields: [
    { id: 'name', type: 'text', label: 'Name' },
    { id: 'contact.email', type: 'text', label: 'Email' },
    { id: 'age', type: 'number', label: 'Age' },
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
    { id: 'terms', type: 'checkbox', label: 'Accept terms' },
    { id: 'nickname', type: 'text' },
  ],
};

const field = (overrides: Partial<FieldDef> = {}): FieldDef => ({ id: 'f', type: 'text', ...overrides });

describe('valueToText', () => {
  it.each([
    [undefined, ''],
    [null, ''],
    ['', ''],
    ['hello', 'hello'],
    [42, '42'],
    [-0.5, '-0.5'],
    [Number.NaN, ''],
    [Number.POSITIVE_INFINITY, ''],
    [true, 'true'],
    [10n, '10'],
    [['a', 'b'], '["a","b"]'],
    [{ city: 'Paris' }, '{"city":"Paris"}'],
  ])('converts %o to %o', (value, expected) => {
    expect(valueToText(value)).toBe(expected);
  });

  it('does not throw on a circular object', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(valueToText(circular)).toBe('');
  });
});

describe('built-in toText with untrusted values', () => {
  const select = field({ type: 'select', props: { options: [{ value: 'a', label: 'Option A' }] } });

  it('text and textarea pass strings through and convert anything else', () => {
    for (const type of [textFieldType, textareaFieldType] as FieldTypeCore[]) {
      expect(type.toText('line 1\nline 2', field())).toBe('line 1\nline 2');
      expect(type.toText(7, field())).toBe('7');
      expect(type.toText(undefined, field())).toBe('');
    }
  });

  it('number shows finite numbers and nothing for NaN or missing', () => {
    const toText = (numberFieldType as FieldTypeCore).toText;
    expect(toText(3.25, field())).toBe('3.25');
    expect(toText(0, field())).toBe('0');
    expect(toText(Number.NaN, field())).toBe('');
    expect(toText(null, field())).toBe('');
    expect(toText('12', field())).toBe('12');
  });

  it('checkbox prints Yes or No, and nothing when unanswered', () => {
    const toText = (checkboxFieldType as FieldTypeCore).toText;
    expect(toText(true, field())).toBe('Yes');
    expect(toText(false, field())).toBe('No');
    expect(toText(undefined, field())).toBe('');
    expect(toText(null, field())).toBe('');
    expect(toText('true', field())).toBe('true');
  });

  it('select shows the option label, or the raw value if it is not an option', () => {
    const toText = (selectFieldType as FieldTypeCore).toText;
    expect(toText('a', select)).toBe('Option A');
    expect(toText('retired', select)).toBe('retired');
    expect(toText(null, select)).toBe('');
    expect(toText(5, select)).toBe('5');
    expect(toText('a', field({ type: 'select', props: { options: 'not-an-array' } }))).toBe('a');
  });
});

describe('getTextEntries', () => {
  it('returns every field in definition order, with labels falling back to the id', () => {
    const entries = getTextEntries(definition, { name: 'Ada', nickname: 'ada' });
    expect(entries.map((entry) => entry.label)).toEqual([
      'Name',
      'Email',
      'Age',
      'Plan',
      'Bio',
      'Newsletter',
      'Accept terms',
      'nickname',
    ]);
    expect(entries[0]).toMatchObject({ text: 'Ada', empty: false });
    expect(entries[7]).toMatchObject({ text: 'ada', empty: false });
  });

  it('reads nested values and never fills in defaults', () => {
    const entries = getTextEntries(definition, { contact: { email: 'ada@example.com' } });
    const byId = Object.fromEntries(entries.map((entry) => [entry.field.id, entry]));
    expect(byId['contact.email']).toMatchObject({ text: 'ada@example.com', empty: false });
    // `plan` has defaultValue "free", but it is not in the values.
    expect(byId.plan).toMatchObject({ text: '', empty: true });
  });

  it('renders unregistered types with generic text instead of dropping them', () => {
    const def: FormDef = { id: 'x', version: 1, fields: [{ id: 'address', type: 'address', label: 'Address' }] };
    expect(getTextEntries(def, { address: { city: 'Paris' } })).toEqual([
      expect.objectContaining({ label: 'Address', text: '{"city":"Paris"}', empty: false }),
    ]);
  });

  it('uses the given registry for custom types', () => {
    const rating: FieldTypeCore<number | null> = {
      type: 'rating',
      label: 'Rating',
      emptyValue: null,
      toText: (value) => (value == null ? '' : `${value} / 5`),
    };
    const def: FormDef = { id: 'x', version: 1, fields: [{ id: 'score', type: 'rating', label: 'Score' }] };
    expect(getTextEntries(def, { score: 4 }, coreRegistry.with(rating))[0]?.text).toBe('4 / 5');
  });
});

describe('renderText', () => {
  it('writes one line per answered field and leaves out empty ones', () => {
    const text = renderText(definition, {
      name: 'Ada Lovelace',
      contact: { email: 'ada@example.com' },
      age: 36,
      plan: 'pro',
      bio: '',
      newsletter: false,
      nickname: 'ada',
    });
    // `bio` is blank and `terms` is missing, so both are left out; an
    // unchecked checkbox is an answer ("No") and stays.
    expect(text).toBe(
      [
        'Name: Ada Lovelace',
        'Email: ada@example.com',
        'Age: 36',
        'Plan: Pro',
        'Newsletter: No',
        'nickname: ada',
      ].join('\n'),
    );
  });

  it('indents values that span several lines under their label', () => {
    const text = renderText(definition, { name: 'Ada', bio: 'First line\r\n\r\nThird line' });
    expect(text).toBe(['Name: Ada', 'Bio:', '  First line', '', '  Third line'].join('\n'));
  });

  it('returns an empty string when nothing is answered', () => {
    expect(renderText(definition, {})).toBe('');
  });
});
