import { deletePath, getPath, setPath } from './paths';
import { formatIssuePath, type DefinitionIssue, type FormDef, type FormValues, type MigrationStep } from './schema';
import { formFields } from './tree';

/**
 * Applies migration steps to a values object, in order, without mutating it.
 * Keys a step does not mention are left untouched, so values for fields the
 * steps don't know about survive a migration.
 *
 * - `rename` moves the value at `from` to `to`, overwriting `to`; nothing
 *   happens if `from` has no value.
 * - `drop` removes the value at `field`.
 * - `mapValues` replaces a string value at `field` that is a key of `map`.
 * - `setDefault` sets `value` at `field` only when it has no value (`undefined`).
 */
export function applyMigrations(values: FormValues, steps: readonly MigrationStep[]): FormValues {
  let result = values;
  for (const step of steps) {
    switch (step.op) {
      case 'rename': {
        const value = getPath(result, step.from);
        if (value === undefined) break;
        result = setPath(deletePath(result, step.from), step.to, value);
        break;
      }
      case 'drop':
        result = deletePath(result, step.field);
        break;
      case 'mapValues': {
        const value = getPath(result, step.field);
        if (typeof value === 'string' && Object.hasOwn(step.map, value)) {
          result = setPath(result, step.field, step.map[value]);
        }
        break;
      }
      case 'setDefault':
        if (getPath(result, step.field) === undefined) result = setPath(result, step.field, step.value);
        break;
    }
  }
  return result;
}

/**
 * Migrates values collected with one definition version through the versions
 * after it: `laterVersions` are those definitions, oldest first, and each
 * one's `migrations` lead from the version before it.
 */
export function migrateValues(values: FormValues, laterVersions: readonly FormDef[]): FormValues {
  return laterVersions.reduce((result, version) => applyMigrations(result, version.migrations ?? []), values);
}

/**
 * Warnings for migration steps that probably don't do what was meant: steps
 * that write to a field this version doesn't have, and steps that remove or
 * move a field this version still has.
 */
export function checkMigrations(def: FormDef): DefinitionIssue[] {
  const fieldIds = new Set(formFields(def).map((field) => field.id));
  const issues: DefinitionIssue[] = [];
  const warn = (index: number, key: string, message: string) =>
    issues.push({ path: formatIssuePath(['migrations', index, key]), message, severity: 'warning' });

  def.migrations?.forEach((step, index) => {
    switch (step.op) {
      case 'rename':
        if (!fieldIds.has(step.to)) warn(index, 'to', `Renames to "${step.to}", which is not a field of this version`);
        if (fieldIds.has(step.from)) warn(index, 'from', `Renames "${step.from}" away, but it is still a field of this version`);
        break;
      case 'drop':
        if (fieldIds.has(step.field)) warn(index, 'field', `Drops "${step.field}", but it is still a field of this version`);
        break;
      case 'mapValues':
      case 'setDefault':
        if (!fieldIds.has(step.field)) warn(index, 'field', `"${step.field}" is not a field of this version`);
        break;
    }
  });
  return issues;
}
