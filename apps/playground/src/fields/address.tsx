import { defineFieldType, useFormMessages, type FieldDef } from '@loom-forms/react';
import { z } from 'zod';

/*
 * The worked example in docs/custom-field-types.md: a postal address as one
 * field with an object value. The recipe quotes this file, and a test checks
 * that every quote is still here word for word.
 */

export interface Address {
  street: string;
  city: string;
  postcode: string;
  country: string;
}

/** The field's value: an address, or `null` (its empty value) when nothing has been entered. */
type AddressValue = Address | null;

/** The parts in display order. */
const PARTS = ['street', 'city', 'postcode', 'country'] as const;

/**
 * Values come from stored JSON and from callers, so read them defensively:
 * a missing answer arrives as `undefined`, and anything that isn't an object
 * counts as blank. Parts that aren't strings are read as ''.
 */
function toAddress(value: unknown): Address {
  const record = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const part = (key: keyof Address) => (typeof record[key] === 'string' ? (record[key] as string) : '');
  return { street: part('street'), city: part('city'), postcode: part('postcode'), country: part('country') };
}

const isBlank = (value: unknown) => PARTS.every((part) => toAddress(value)[part].trim() === '');

const addressProps = z.strictObject({
  showCountry: z.boolean(),
  postcodeLabel: z.string().min(1).max(40),
});
type AddressProps = z.infer<typeof addressProps>;
const DEFAULT_PROPS: AddressProps = { showCountry: true, postcodeLabel: 'Postcode' };

/** The address as lines, leaving out blank parts. */
function addressLines(input: unknown): string[] {
  const value = toAddress(input);
  const town = [value.postcode.trim(), value.city.trim()].filter(Boolean).join(' ');
  return [value.street.trim(), town, value.country.trim()].filter(Boolean);
}

/** Which of the parts every address needs are missing. */
function missingParts(value: Address): Array<'street' | 'city'> {
  return (['street', 'city'] as const).filter((part) => value[part].trim() === '');
}

/**
 * The address field's own messages. An app translates them by adding these
 * keys to the catalog it gives `<LoomFormsProvider messages>`.
 */
export interface AddressMessages {
  addressStreet: string;
  addressCity: string;
  addressCountry: string;
  addressMissing(parts: Array<'street' | 'city'>): string;
}

export const defaultAddressMessages: AddressMessages = {
  addressStreet: 'Street',
  addressCity: 'City',
  addressCountry: 'Country',
  addressMissing: (parts) => `Enter the ${parts.join(' and ')}`,
};

/** The catalog in use, with English for any address key it lacks. */
const addressMessages = (catalog: object | undefined): AddressMessages => ({ ...defaultAddressMessages, ...catalog });

/** The group's accessible name: the field's label, as the wrapper shows it. */
const groupLabel = (field: FieldDef) => field.label ?? field.id;

export const addressField = defineFieldType<AddressValue>({
  type: 'address',
  label: 'Address',
  emptyValue: null,
  defaultProps: DEFAULT_PROPS,
  propsSchema: addressProps,

  isEmpty: isBlank,

  validate: (value, _field, context) => {
    if (isBlank(value)) return undefined; // `required` covers empty addresses
    const missing = missingParts(toAddress(value));
    return missing.length === 0 ? undefined : addressMessages(context?.messages).addressMissing(missing);
  },

  toText: (value) => addressLines(value).join('\n'),

  Display: ({ value }) => (
    <address className="address-display">
      {addressLines(value).map((line, index) => (
        <span key={index}>{line}</span>
      ))}
    </address>
  ),

  Edit: ({ id, name, field, props, value, onChange, onBlur, describedBy, invalid, disabled }) => {
    const { showCountry, postcodeLabel } = { ...DEFAULT_PROPS, ...props } as AddressProps;
    const text = addressMessages(useFormMessages());
    const current = toAddress(value);
    const set = (part: keyof Address, text: string) => {
      const next = { ...current, [part]: text };
      onChange(isBlank(next) ? null : next); // a new object every time, and null once cleared
    };
    const needed = invalid ? new Set(missingParts(current)) : new Set<string>();
    // Each part is named by its own label; the group carries the field's label.
    // The description and error go on the inputs, not the group: VoiceOver doesn't
    // read a group's description when focus lands inside it. The first input
    // (where a failed submit puts focus) and each part that's wrong get them.
    const input = (part: keyof Address, label: string, autoComplete: string, first = false) => (
      <label className="address-part" data-part={part}>
        <span id={`${id}-${part}-label`}>{label}</span>
        <input
          id={first ? id : undefined}
          aria-labelledby={`${id}-${part}-label`}
          name={`${name}.${part}`}
          value={current[part]}
          autoComplete={autoComplete}
          aria-invalid={needed.has(part) || undefined}
          aria-describedby={first || needed.has(part) ? describedBy : undefined}
          disabled={disabled}
          onChange={(event) => set(part, event.target.value)}
        />
      </label>
    );
    return (
      // Leaving the field means focus leaving the whole group. Moving from Street to City
      // is still inside it, and reporting that as a blur would mark City invalid ("Enter
      // the city") before anyone had reached it.
      <div className="address" role="group" aria-label={groupLabel(field)} onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && onBlur()}>
        {input('street', text.addressStreet, 'address-line1', true)}
        {input('city', text.addressCity, 'address-level2')}
        {input('postcode', postcodeLabel, 'postal-code')}
        {showCountry && input('country', text.addressCountry, 'country-name')}
      </div>
    );
  },
});

