import { createRegistry, type FieldTypeIssue } from '@loom-forms/core';
import type { AnyFieldType, ReactFieldRegistry } from './types';

/** `memo`, `forwardRef` and `lazy` return objects tagged with one of these. */
const COMPONENT_TAGS: ReadonlySet<unknown> = new Set([Symbol.for('react.memo'), Symbol.for('react.forward_ref'), Symbol.for('react.lazy')]);
const ELEMENT_TAGS: ReadonlySet<unknown> = new Set([Symbol.for('react.element'), Symbol.for('react.transitional.element')]);

const tagOf = (value: unknown): unknown => (typeof value === 'object' && value !== null ? (value as { $$typeof?: unknown }).$$typeof : undefined);

/** Function and class components, and the objects `memo`, `forwardRef` and `lazy` return. */
function isComponent(value: unknown): boolean {
  return typeof value === 'function' || COMPONENT_TAGS.has(tagOf(value));
}

function componentIssue(member: string, value: unknown): FieldTypeIssue | undefined {
  if (isComponent(value)) return undefined;
  if (ELEMENT_TAGS.has(tagOf(value))) {
    return { member, message: `${member} must be a component, not an element: pass MyInput, not <MyInput />` };
  }
  return { member, message: `${member} must be a React component` };
}

/** The React members of a field type: `Edit`, and `Display` and `labelPlacement` when present. */
function checkComponents(fieldType: AnyFieldType): FieldTypeIssue[] {
  const issues: FieldTypeIssue[] = [];
  if (fieldType.Edit === undefined) issues.push({ member: 'Edit', message: 'Edit is missing: every field type needs an Edit component' });
  else {
    const issue = componentIssue('Edit', fieldType.Edit);
    if (issue) issues.push(issue);
  }
  if (fieldType.Display !== undefined) {
    const issue = componentIssue('Display', fieldType.Display);
    if (issue) issues.push(issue);
  }
  const placement: unknown = fieldType.labelPlacement;
  if (placement !== undefined && placement !== 'before' && placement !== 'after') {
    issues.push({ member: 'labelPlacement', message: 'labelPlacement must be "before" or "after"' });
  }
  return issues;
}

/**
 * Creates a registry of React field types. Like core's `createRegistry`, it
 * throws a `FieldTypeError` for a type that cannot be registered, and it also
 * checks `Edit`, `Display` and `labelPlacement`, here and in every registry
 * derived from it with `with()`.
 */
export function createFieldRegistry(types: readonly AnyFieldType[] = []): ReactFieldRegistry {
  return createRegistry<AnyFieldType>(types, { check: checkComponents });
}
