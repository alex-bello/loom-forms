import { deletePath, getPath, setPath } from './paths';
import { formatIssuePath, repeatOfMigrationPath, type DefinitionIssue, type FormDef, type FormValues, type MigrationStep } from './schema';
import { formRepeats, locateFields } from './tree';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The concrete paths a migration path stands for in `values`: the path
 * itself, or for `group[].field` the field in every item of the group that is
 * an object (`group[0].field`, `group[1].field`, …). A group that is missing
 * or not an array has none.
 */
function expandPath(values: FormValues, path: string): string[] {
  const repeat = repeatOfMigrationPath(path);
  if (repeat === undefined) return [path];
  const field = path.slice(repeat.length + 3);
  const items = getPath(values, repeat);
  if (!Array.isArray(items)) return [];
  return items.flatMap((item, index) => (isPlainObject(item) ? [`${repeat}[${index}].${field}`] : []));
}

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
 *
 * A path `group[].field` applies the step to the field in every item of the
 * repeating group; items that are not objects, and a group value that is not
 * an array, are left as they are.
 */
export function applyMigrations(values: FormValues, steps: readonly MigrationStep[]): FormValues {
  let result = values;
  for (const step of steps) {
    switch (step.op) {
      case 'rename': {
        const sources = expandPath(result, step.from);
        // Both paths name the same group (checked by the schema), so items line up.
        const targets = expandPath(result, step.to);
        sources.forEach((from, index) => {
          const to = targets[index]!;
          const value = getPath(result, from);
          if (value === undefined) return;
          result = setPath(deletePath(result, from), to, value);
        });
        break;
      }
      case 'drop':
        for (const path of expandPath(result, step.field)) result = deletePath(result, path);
        break;
      case 'mapValues':
        for (const path of expandPath(result, step.field)) {
          const value = getPath(result, path);
          if (typeof value === 'string' && Object.hasOwn(step.map, value)) result = setPath(result, path, step.map[value]);
        }
        break;
      case 'setDefault':
        for (const path of expandPath(result, step.field)) {
          if (getPath(result, path) === undefined) result = setPath(result, path, step.value);
        }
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
  // What a step may address: field IDs and group IDs, and `group[].field` for fields in a group's items.
  const fieldIds = new Set([
    ...locateFields(def).map(({ field, repeat }) => (repeat ? `${repeat.id}[].${field.id}` : field.id)),
    ...formRepeats(def).map(({ repeat }) => repeat.id),
  ]);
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
