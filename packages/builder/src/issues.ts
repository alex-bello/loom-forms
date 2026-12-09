import {
  checkDefinition,
  formatIssuePath,
  formRepeats,
  formSections,
  formSteps,
  locateFields,
  parseFormDef,
  type DefinitionIssue,
  type FieldRegistry,
  type FormDef,
} from '@loom-forms/core';

/** An issue attached to the item it is about, with its path relative to that item. */
export interface ItemIssue extends DefinitionIssue {
  /** The path below the item: `props.options`, `id`, or `''` for the item itself. */
  property: string;
}

/** The key for issues about the form itself rather than one of its items. */
export const FORM_KEY = '';

/**
 * Every problem with a definition, grouped by the item it concerns: schema
 * errors from `parseFormDef` (duplicate IDs, bad values) and registry checks
 * from `checkDefinition` (props, `''` defaults, conditions, migrations).
 */
export function issuesByItem(def: FormDef, registry: FieldRegistry): Map<string, ItemIssue[]> {
  const parsed = parseFormDef(def);
  const issues = parsed.success ? checkDefinition(parsed.data, registry) : parsed.issues;
  // Deepest paths first, so an issue inside a nested section or repeating group goes to the innermost item.
  const items = [
    ...locateFields(def).map(({ field, path }) => ({ id: field.id, path: formatIssuePath(path) })),
    ...formSections(def).map(({ section, path }) => ({ id: section.id, path: formatIssuePath(path) })),
    ...formSteps(def).map(({ step, path }) => ({ id: step.id, path: formatIssuePath(path) })),
    ...formRepeats(def).map(({ repeat, path }) => ({ id: repeat.id, path: formatIssuePath(path) })),
  ].sort((a, b) => b.path.length - a.path.length);

  const out = new Map<string, ItemIssue[]>();
  for (const issue of issues) {
    const owner = items.find(({ path }) => issue.path === path || issue.path.startsWith(`${path}.`) || issue.path.startsWith(`${path}[`));
    const key = owner?.id ?? FORM_KEY;
    const property = owner ? issue.path.slice(owner.path.length).replace(/^\./, '') : issue.path;
    out.set(key, [...(out.get(key) ?? []), { ...issue, property }]);
  }
  return out;
}
