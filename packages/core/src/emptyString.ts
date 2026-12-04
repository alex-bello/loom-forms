import { isFieldEmpty } from './conditions';
import type { AnyFieldTypeCore } from './registry';

/**
 * Whether `value` is an empty string that a field of this type should not start
 * with: exactly `''`, for a registered type that counts `''` as empty (see
 * `isFieldEmpty`) and whose `emptyValue` is something else, such as `null` for
 * a `select` or a date. The form then shows the field as empty but would
 * report `''` instead of the type's empty value.
 *
 * Internal: not exported from the package. Building starting values uses it to
 * replace such a `''` with the type's `emptyValue`. It calls the type's
 * `isEmpty` with `''`, so a custom `isEmpty` must cope with a string.
 */
export function isEmptyStringForType(fieldType: AnyFieldTypeCore, value: unknown): boolean {
  return value === '' && fieldType.emptyValue !== '' && isFieldEmpty(fieldType, '');
}
