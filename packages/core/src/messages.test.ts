import { describe, expect, it } from 'vitest';
import { coreRegistry } from './builtins';
import { renderMarkdown } from './markdown';
import { defaultCoreMessages, defaultValidationMessages, mergeMessages, type CoreMessages, type MessageOverrides } from './messages';
import { createRegistry, type FieldTypeCore } from './registry';
import type { FormDef } from './schema';
import { renderText } from './text';
import { validateField, validateForm } from './validation';

const def: FormDef = {
  id: 'f',
  version: 1,
  fields: [
    { id: 'name', type: 'text', label: 'Name', required: true, validation: { minLength: 3 } },
    { id: 'age', type: 'number', label: 'Age' },
    { id: 'plan', type: 'select', label: 'Plan', props: { options: [{ value: 'a', label: 'A' }] } },
    { id: 'news', type: 'checkbox', label: 'News' },
  ],
};

const german: Partial<CoreMessages> = {
  required: () => 'Pflichtfeld',
  minLength: (n) => `Mindestens ${n} Zeichen`,
  notANumber: () => 'Keine Zahl',
  invalidOption: () => 'Bitte eine Option wählen',
  yes: 'Ja',
  no: 'Nein',
};

describe('mergeMessages', () => {
  it('replaces only the given entries, and keeps extra keys for custom types', () => {
    const merged = mergeMessages(defaultCoreMessages, { yes: 'Ja', no: undefined, addressMissing: 'Fehlt' });
    expect(merged.yes).toBe('Ja');
    expect(merged.no).toBe('No');
    expect((merged as unknown as Record<string, unknown>).addressMissing).toBe('Fehlt');
    expect(merged.required).toBe(defaultCoreMessages.required);
    expect(defaultCoreMessages.yes).toBe('Yes');
  });

  it('keeps a "__proto__" key as data instead of replacing the prototype', () => {
    const merged = mergeMessages({ a: 'x' }, JSON.parse('{"__proto__": {"polluted": true}}'));
    expect(Object.getPrototypeOf(merged)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.hasOwn(merged, '__proto__')).toBe(true);
  });

  it('type-checks known entries and allows keys of your own', () => {
    const withCustom: MessageOverrides<CoreMessages> = { yes: 'Ja', addressCity: 'Ort' };
    const full: MessageOverrides<CoreMessages> = defaultCoreMessages;
    // @ts-expect-error `yes` must be a string
    const wrong: MessageOverrides<CoreMessages> = { yes: 3 };
    expect([withCustom, full, wrong]).toHaveLength(3);
  });

  it('is a superset of the validation messages kept for compatibility', () => {
    for (const key of Object.keys(defaultValidationMessages)) expect(defaultCoreMessages).toHaveProperty(key);
  });
});

describe('core messages in validation', () => {
  it('uses the defaults when nothing is given', () => {
    expect(validateForm(def, { name: 'Al', age: 'x', plan: 'z' }, coreRegistry)).toEqual({
      name: 'Must be at least 3 characters',
      age: 'Must be a number',
      plan: 'Choose one of the listed options',
    });
  });

  it('uses a partial catalog for the generic rules and the built-in types', () => {
    expect(validateForm(def, { name: '', age: 'x', plan: 'z' }, coreRegistry, german)).toEqual({
      name: 'Pflichtfeld',
      age: 'Keine Zahl',
      plan: 'Bitte eine Option wählen',
    });
    expect(validateField(def.fields[0] as never, 'Al', coreRegistry, german)).toBe('Mindestens 3 Zeichen');
    // Untranslated entries keep their default.
    expect(validateField({ id: 'n', type: 'number', validation: { max: 2 } }, 5, coreRegistry, german)).toBe('Must be at most 2');
  });

  it('gives custom types the merged catalog, including their own keys', () => {
    const seen: unknown[] = [];
    const custom: FieldTypeCore<string> = {
      type: 'code',
      label: 'Code',
      emptyValue: '',
      toText: (value) => value,
      validate: (value, _field, context) => {
        seen.push(context?.messages.yes);
        const messages = context?.messages as (CoreMessages & { codeTooShort?: string }) | undefined;
        return value.length < 4 ? (messages?.codeTooShort ?? 'Too short') : undefined;
      },
    };
    const registry = createRegistry([custom]);
    const field = { id: 'c', type: 'code' };
    expect(validateField(field, 'ab', registry)).toBe('Too short');
    expect(validateField(field, 'ab', registry, { codeTooShort: 'Zu kurz', yes: 'Ja' } as Partial<CoreMessages>)).toBe('Zu kurz');
    expect(seen).toEqual(['Yes', 'Ja']);
  });
});

describe('core messages in text output', () => {
  const values = { name: 'Ada', news: true, age: 3 };

  it('writes Yes and No by default', () => {
    expect(renderText(def, values)).toBe('Name: Ada\nAge: 3\nNews: Yes');
    expect(renderText(def, { news: false })).toBe('News: No');
  });

  it('uses the catalog in renderText and renderMarkdown', () => {
    expect(renderText(def, values, coreRegistry, { messages: german })).toBe('Name: Ada\nAge: 3\nNews: Ja');
    expect(renderMarkdown(def, { news: false }, coreRegistry, { messages: german })).toBe('- **News:** Nein');
  });
});
