import { getPath, setPath } from './paths';
import type { FieldRegistry } from './registry';
import type { FormDef, FormValues } from './schema';
import { formFields } from './tree';

/**
 * Builds the starting values for a form. Precedence per field:
 * `initialValues` > field `defaultValue` > the field type's `emptyValue`.
 *
 * Keys in `initialValues` that the definition does not mention are kept, so
 * loading and re-saving data never silently drops it.
 */
export function resolveInitialValues(def: FormDef, registry: FieldRegistry, initialValues: FormValues = {}): FormValues {
  let values: FormValues = initialValues;
  for (const field of formFields(def)) {
    const provided = getPath(initialValues, field.id);
    if (provided !== undefined) continue;
    if (field.defaultValue !== undefined) {
      values = setPath(values, field.id, field.defaultValue);
      continue;
    }
    const fieldType = registry.get(field.type);
    if (fieldType) values = setPath(values, field.id, fieldType.emptyValue);
  }
  return values;
}
