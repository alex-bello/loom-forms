import { checkDefinition, FieldTypeError } from '@loom-forms/core';
import { render, screen } from '@testing-library/react';
import { Component, forwardRef, lazy, memo, type ComponentType } from 'react';
import { describe, expect, it } from 'vitest';
import { Form } from './Form';
import { defaultFieldTypes, defaultRegistry } from './fields/builtins';
import { createFieldRegistry } from './registry';
import { defineFieldType, type AnyFieldType, type FieldEditProps } from './types';

const StarsEdit = ({ id, value, onChange }: FieldEditProps<number | null>) => (
  <input id={id} type="number" value={value ?? ''} onChange={(event) => onChange(event.target.value === '' ? null : Number(event.target.value))} />
);

const stars = defineFieldType<number | null>({
  type: 'stars',
  label: 'Stars',
  emptyValue: null,
  toText: (value) => (value == null ? '' : `${value} stars`),
  Edit: StarsEdit,
});

/** The members that failed, from the error a registration throws. */
function failedMembers(register: () => unknown): string[] {
  try {
    register();
  } catch (error) {
    if (error instanceof FieldTypeError) return error.issues.map((issue) => issue.member);
    throw error;
  }
  throw new Error('registration did not throw');
}

const broken = (patch: Record<string, unknown>) => ({ ...stars, ...patch }) as unknown as AnyFieldType;

describe('createFieldRegistry with values-aware members', () => {
  it('registers a type whose validate reads context.form and that has a checkField', () => {
    const ranged = defineFieldType<number | null>({
      ...stars,
      type: 'ranged',
      validate: (value, _field, context) => (value != null && context?.form?.values.limit === 1 && value > 1 ? 'over the limit' : undefined),
      checkField: () => [{ path: ['props', 'max'], message: 'max is missing', severity: 'error' }],
    });
    const registry = createFieldRegistry([ranged]);
    expect(registry.get('ranged')).toBe(ranged);
    expect(
      checkDefinition({ id: 'f', version: 1, fields: [{ id: 'r', type: 'ranged', label: 'R' }] }, registry).map((issue) => [issue.path, issue.message]),
    ).toContainEqual(['fields[0].props.max', 'max is missing']);
  });

  it('reports a validate or checkField that is not a function', () => {
    expect(failedMembers(() => createFieldRegistry([broken({ validate: 'yes', checkField: {} })]))).toEqual(['validate', 'checkField']);
  });
});

describe('createFieldRegistry', () => {
  it('registers the built-ins and React field types', () => {
    expect(createFieldRegistry(defaultFieldTypes).list().map((type) => type.type)).toEqual([
      'text',
      'textarea',
      'number',
      'checkbox',
      'select',
      'date',
      'datetime',
      'date-range',
      'file',
    ]);
    expect(defaultRegistry.with(stars).get('stars')).toBe(stars);
  });

  it.each<[string, Record<string, unknown>, string[]]>([
    ['a missing Edit', { Edit: undefined }, ['Edit']],
    ['an Edit that is not a component', { Edit: 'input' }, ['Edit']],
    ['an Edit that is an element', { Edit: <StarsEdit {...({} as FieldEditProps<number | null>)} /> }, ['Edit']],
    ['a Display that is not a component', { Display: { render: () => null } }, ['Display']],
    ['an invalid labelPlacement', { labelPlacement: 'above' }, ['labelPlacement']],
    ['core and React problems together', { label: '', Edit: undefined }, ['label', 'Edit']],
  ])('rejects %s, in createFieldRegistry and defaultRegistry.with', (_name, patch, members) => {
    expect(failedMembers(() => createFieldRegistry([broken(patch)]))).toEqual(members);
    expect(failedMembers(() => defaultRegistry.with(broken(patch)))).toEqual(members);
    expect(failedMembers(() => defaultRegistry.with(stars).with(broken(patch)))).toEqual(members);
  });

  it('explains how to fix an element passed as Edit', () => {
    expect(() => defaultRegistry.with(broken({ Edit: <StarsEdit {...({} as FieldEditProps<number | null>)} /> }))).toThrow(
      'Field type "stars" is invalid: Edit must be a component, not an element: pass MyInput, not <MyInput />',
    );
  });

  it('accepts memo, forwardRef, lazy and class components', () => {
    const forwarded = forwardRef<HTMLInputElement, FieldEditProps<number | null>>((props, ref) => <input ref={ref} id={props.id} readOnly />);
    const lazyEdit = lazy(async () => ({ default: StarsEdit as ComponentType<FieldEditProps<number | null>> }));
    class ClassDisplay extends Component {
      override render() {
        return null;
      }
    }
    for (const Edit of [memo(StarsEdit), forwarded, lazyEdit]) {
      expect(() => defaultRegistry.with({ ...stars, Edit })).not.toThrow();
    }
    expect(() => defaultRegistry.with(broken({ Display: ClassDisplay, labelPlacement: 'after' }))).not.toThrow();
  });

  it('renders a memo Edit registered through with()', () => {
    const registry = defaultRegistry.with({ ...stars, Edit: memo(StarsEdit) });
    render(<Form definition={{ id: 'f', version: 1, fields: [{ id: 'score', type: 'stars', label: 'Score' }] }} registry={registry} />);
    expect(screen.getByLabelText('Score')).toBeInstanceOf(HTMLInputElement);
  });
});
