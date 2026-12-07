# Custom field types

A field type is registered once and then works everywhere a definition is used:

- the editable `<Form>`;
- the read-only `<Form mode="display">`;
- `renderText` and `renderMarkdown` (and any `Formatter`);
- the builder's palette, generated settings and default-value editor.

This guide builds a postal address field step by step. The complete example is [apps/playground/src/fields/address.tsx](../apps/playground/src/fields/address.tsx), and its tests are in `address.test.tsx` beside it. Every code block marked "from address.tsx" is quoted word for word from that file, and a test fails if they drift apart. For a shorter example, see the playground's [rating field](../apps/playground/src/fields/rating.tsx).

## The contract

| Member | Package | Required | What it is for |
| --- | --- | --- | --- |
| `type` | core | yes | The registry key, matched against `FieldDef.type`. A letter first, then letters, digits, `_` or `-`, with `.` or `:` between parts (`acme:address`), at most 64 characters. |
| `label` | core | yes | The name in the builder palette. |
| `emptyValue` | core | yes | The value when nothing has been entered. Use `null` rather than leaving it out. A plain object or array is copied for each field and each item of a repeating group, so none share it. |
| `toText(value, field)` | core | yes | Plain text for text output, markdown and the read-only view's fallback. |
| `checkField(field)` | core | no | Problems only this type can see in a field of a definition, as `{ path, message, severity }` with `path` relative to the field (`['validation', 'min']`). `checkDefinition` calls it for each field of the type, with any `props` that failed `propsSchema` left out (they are reported separately and their defaults apply), and prefixes the field's path. If it throws, one error is reported for the field. The built-in `number` uses it for sliders. |
| `isEmpty(value)` | core | no | Whether `required` should fail. Defaults to the generic check (`null`, `''`, `[]`, and so on). |
| `validate(value, field)` | core | no | The type's own rule, run after the generic ones pass. Returns a message or `undefined`. |
| `defaultProps` | core | no | Settings used when a field doesn't set them. A plain object. |
| `propsSchema` | core | no | A Zod schema for the settings. `checkDefinition` reports invalid `props` with it, and the builder generates its settings form from it. |
| `Edit` | react | yes | The control in the editable form. A component, not an element. |
| `Display` | react | no | A richer read-only view. `toText` is used when it's absent. |
| `labelPlacement` | react | no | `'after'` for checkbox-like controls. Defaults to `'before'`. |

`defineFieldType<V>({ ... })` (from `@loom-forms/react`) checks every member against the value type `V`.

## A field type, or a section?

An address could also be a section of four text fields with dotted IDs (`delivery.street`, `delivery.city`, …). Each approach suits different needs:

- **A section of fields:** each part has its own label, rules and `showIf`, and each is a separate line in the text output. Reach for this first: it needs no code.
- **A field type:** the parts behave as one answer. That means one `required`, one error message, one line block in text output, and one item in the builder palette. Write one when the parts only make sense together, or when the control isn't a plain input (a map, a signature, a rating).

## 1. Choose the value and its empty value

The value is what `onChange` receives and what `onSubmit` reports under the field's ID. Keep it JSON-serializable, because definitions store it as `defaultValue` and hosts store submissions.

From address.tsx:
<!-- quote: apps/playground/src/fields/address.tsx -->
```tsx
export interface Address {
  street: string;
  city: string;
  postcode: string;
  country: string;
}

/** The field's value: an address, or `null` (its empty value) when nothing has been entered. */
type AddressValue = Address | null;
```

`emptyValue` is `null` rather than an object with blank parts, because for an address "nothing entered" and "no address" are the same thing. An object is allowed (the built-in `date-range` uses `{ start: null, end: null }`): when a form starts, plain objects and arrays in `emptyValue` and in a field's `defaultValue` are copied, so no two fields, and no two items of a repeating group, share one. A plain object keeps a `null` prototype if it had one. Other values (a `Date`, a `Map`, a class instance) are used as they are, so every field shares them and they must never be mutated. Nesting deeper than 100 levels, and an object that contains itself, are also left as they are rather than followed.

**Values are untrusted.** They come from stored JSON and from callers, so every member must handle anything:

- `undefined`, which is what a missing answer looks like in `renderText`;
- an old shape, or the wrong type.

The example reads values through one helper.

From address.tsx:
<!-- quote: apps/playground/src/fields/address.tsx -->
```tsx
function toAddress(value: unknown): Address {
  const record = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const part = (key: keyof Address) => (typeof record[key] === 'string' ? (record[key] as string) : '');
  return { street: part('street'), city: part('city'), postcode: part('postcode'), country: part('country') };
}

const isBlank = (value: unknown) => PARTS.every((part) => toAddress(value)[part].trim() === '');
```

**Values are immutable.** `Edit` must call `onChange` with a new value, never change the one it was given.

## 2. Write it as text

`toText` is required, because it is how the type takes part in every text output.

- **Empty values:** return `''`. A field whose text is `''` is left out of `renderText` and `renderMarkdown`, and the read-only view shows its `emptyText` instead.
- **Several lines** are fine. Text output puts them under the label, indented. Markdown writes them with hard breaks.
- **Plain text only.** Markdown output always escapes `toText`, so `*`, `#` or `<` in a value come out literally. There is no separate markdown hook.

From address.tsx:
<!-- quote: apps/playground/src/fields/address.tsx -->
```tsx
function addressLines(input: unknown): string[] {
  const value = toAddress(input);
  const town = [value.postcode.trim(), value.city.trim()].filter(Boolean).join(' ');
  return [value.street.trim(), town, value.country.trim()].filter(Boolean);
}
```

```text
Delivery address:
  1 Main St
  12345 Springfield
```

## 3. Say when it is empty, and validate it

- **`isEmpty`** decides when `required` fails. Without it, an address with every part blank would not count as empty, because it isn't `null`. It also decides what a `""` starts as: if `isEmpty("")` is true and `emptyValue` is not `""`, an initial or default `""` for the field starts as `emptyValue` (copied, as described above), so the field starts empty instead of with `""`. This calls `isEmpty("")` while the form starts, so `isEmpty` must accept a string. A `showIf` condition then sees `emptyValue`, not `""`. A type that wants to keep `""` as an answer returns `false` for it. `checkDefinition` uses the same rule (and so calls `isEmpty("")` too) to warn about a `""` default on such a field.
- **`validate`** runs only after the generic rules pass, and never for a field hidden by `showIf`. Leave empty values to `required`, so an optional address can stay blank.

From address.tsx:
<!-- quote: apps/playground/src/fields/address.tsx -->
```tsx
  isEmpty: isBlank,

  validate: (value, _field, context) => {
    if (isBlank(value)) return undefined; // `required` covers empty addresses
    const missing = missingParts(toAddress(value));
    return missing.length === 0 ? undefined : addressMessages(context?.messages).addressMissing(missing);
  },

  toText: (value) => addressLines(value).join('\n'),
```

The message comes from the catalog in use, so it can be translated; see [Translating a type's text](#translating-a-types-text).

## 4. Settings: `propsSchema` and `defaultProps`

A field's `props` configure its type. `defaultProps` fills in what a field leaves out. Components receive the merged result as `props`, and `toText` and `validate` receive the raw `FieldDef`.

From address.tsx:
<!-- quote: apps/playground/src/fields/address.tsx -->
```tsx
const addressProps = z.strictObject({
  showCountry: z.boolean(),
  postcodeLabel: z.string().min(1).max(40),
});
type AddressProps = z.infer<typeof addressProps>;
const DEFAULT_PROPS: AddressProps = { showCountry: true, postcodeLabel: 'Postcode' };
```

**`checkDefinition(def, registry)`** checks each field's `props`, merged with the defaults, against `propsSchema`, and reports problems with paths such as `fields[3].props.postcodeLabel`. It also warns, at `fields[3].defaultValue`, about a `""` default that the field would start without (see `isEmpty` above).

**In the builder**, the type's settings are generated from the schema:

| Schema | Generated control |
| --- | --- |
| strings | text inputs |
| string enums | dropdowns |
| numbers and integers | number inputs, with their bounds |
| booleans | checkboxes |
| anything else | a JSON box, validated against the schema |

Here that gives a "Show country" checkbox and a "Postcode label" input. Values equal to `defaultProps` are left out of the definition, so the JSON stays minimal.

When the generated form isn't enough (the built-in select's options list is an example), replace it, or give new fields starting props, with the builder's `extensions`:

```tsx
<FormBuilder
  definition={definition}
  onChange={setDefinition}
  registry={registry}
  extensions={{ address: { PropsEditor: AddressSettings, initialProps: { showCountry: false } } }}
/>
```

`PropsEditor` receives `{ field, fieldType, props, onChange }`. `props` are the merged settings, and `onChange` takes the full object.

## 5. The `Edit` component

`Edit` receives:

| Prop | What it is |
| --- | --- |
| `value`, `onChange`, `onBlur` | The value, and the callbacks to report changes and leaving the field. |
| `props` | The merged settings. |
| `field` | The `FieldDef`. |
| `id`, `name` | The control's DOM id and the field ID for `name`. |
| `describedBy`, `invalid`, `required`, `disabled`, `error` | Accessibility and state. |

The wrapper around it renders the label, description and error. `Edit` is responsible for wiring the control to them:

- **`id` on the first focusable element.** The wrapper's `<label htmlFor>` points at it, and the form focuses it when a submit fails.
- **`describedBy`** goes on the control, so the description and error are read with it. For several controls, put it on the first one (where a failed submit puts focus) and on each one that is wrong, **not only on the group**: VoiceOver doesn't read a group's description when focus lands inside it.
- **`aria-invalid`** goes on the parts that are wrong: here street and city when they are missing.
- **`required`:** set `aria-required` on the control, not the native `required` attribute. An empty control with native `required` fails the browser's own constraint check, so VoiceOver announces it as "invalid data" before anything is typed. The form validates itself, so the native attribute adds nothing else.
- **Honour `disabled`**, and call `onBlur` when the user leaves the field, because errors appear once a field is left. For several controls, that means when focus leaves the group, not when it moves between parts: otherwise moving from Street to City would show "Enter the city" before City is reached. The example checks `event.relatedTarget` in the group's `onBlur`.

From address.tsx:
<!-- quote: apps/playground/src/fields/address.tsx -->
```tsx
    const current = toAddress(value);
    const set = (part: keyof Address, text: string) => {
      const next = { ...current, [part]: text };
      onChange(isBlank(next) ? null : next); // a new object every time, and null once cleared
    };
```

The example puts its inputs in a `role="group"` named after the field, with a visible label for each part. The default builder also uses `Edit` to edit a field's default value. So the address in the "Default value" panel is the same control, labelled "Default value".

## 6. `Display` and `labelPlacement`

`Display` is optional. Without it, the read-only view shows `toText`'s text. Give one when a richer view helps, such as stars for a rating or an `<address>` element here. It receives `{ field, props, value }`, and is only rendered for values that aren't empty.

From address.tsx:
<!-- quote: apps/playground/src/fields/address.tsx -->
```tsx
  Display: ({ value }) => (
    <address className="address-display">
      {addressLines(value).map((line, index) => (
        <span key={index}>{line}</span>
      ))}
    </address>
  ),
```

Set `labelPlacement: 'after'` for checkbox-like controls whose label follows them.

## 7. Register it

Add the type to a registry with `with()`, and pass the registry to `<Form>`, to `<FormBuilder>`, or once to `<LoomFormsProvider>`. The text functions take it as their last argument.

From apps/playground/src/registries.ts:
<!-- quote: apps/playground/src/registries.ts -->
```tsx
export const registries = {
  default: defaultRegistry.with(addressField, ratingField),
  baseui: baseUiRegistry.with(addressField, ratingField),
};
```

```tsx
<LoomFormsProvider registry={registries.default}>
  <Form definition={definition} onSubmit={save} />
</LoomFormsProvider>;

renderText(definition, values, registries.default);
```

The type then appears in the builder palette as "Address".

**With a design system**, `Edit` can render the design system's inputs, or stay neutral, as here, and inherit the look from the layout components. Some adapters need to know which types are groups. The playground's Base UI adapter lists `address` among the types whose label must not be a native `<label>`, because Base UI's `Field.Label` would otherwise point at a control that doesn't exist.

## Translating a type's text

Built-in text comes from message catalogs (see [i18n.md](i18n.md)). A custom type keeps its own text translatable the same way:

- **Define its keys and their English text,** prefixed with the type's name so they don't collide with other types' keys.
- **`validate` and `toText`** receive `context.messages` as their last argument: the whole catalog in use. Read your keys from it, falling back to the English text for any that are missing.
- **Components** read the same catalog with `useFormMessages()` from `@loom-forms/react`.

From address.tsx:
<!-- quote: apps/playground/src/fields/address.tsx -->
```tsx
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
```

An app then adds the type's keys to the catalog it already passes:

```tsx
<LoomFormsProvider messages={{ ...germanFormMessages, addressStreet: 'Straße', addressCity: 'Ort', addressMissing: () => 'Bitte Straße und Ort angeben' }}>
```

Settings defaults such as `postcodeLabel: 'Postcode'` are the author's text, not the library's: they are stored in the definition, and an author writing a German form types German into them.

## Registration errors

`createRegistry` and `registry.with()` check every type before adding it, and throw a `FieldTypeError` that names the type and lists every problem:

```text
Field type "address" is invalid: label must be a non-empty string; emptyValue is missing (use null for "no value")
```

- **Core checks:** the members in the table above. `type` follows the naming rule, `label` is non-empty, `emptyValue` is present, `toText` is a function, and `isEmpty`, `validate`, `checkField`, `defaultProps` and `propsSchema` have the right shape when given.
- **React checks:** `createFieldRegistry` and every registry derived from `defaultRegistry` also check that `Edit` (and `Display`) is a component (a function, a class, or `memo`, `forwardRef` or `lazy`) and that `labelPlacement` is valid. Passing `<MyInput />` instead of `MyInput` is reported as such.
- **Duplicates:** the same `type` twice in one `createRegistry` or `with()` call is an error. Replacing a type registered earlier is allowed. That is how you swap a built-in's `Edit`: `defaultRegistry.with({ ...textField, Edit: MyTextInput })`.
- **Built-in names:** `date`, `datetime` and `date-range` are the library's. `checkDefinition` goes by the type's name: it warns about `validation.min` and `max` on a field of one of these types, and checks the date operands of `showIf` conditions that read it. A type of yours that replaces one of them is checked the same way, so give a different kind of date its own name (`acme:when`). Starting a registry from `createFieldRegistry([...defaultFieldTypes, yourDate])` throws for the duplicate; use `defaultRegistry.with(yourDate)` to replace one on purpose.
- **Checking without registering:** `checkFieldType(fieldType)` returns the core problems as `{ member, message }` without throwing. Registration never calls the type's own functions.

Definitions are not affected by these rules. A definition can name any type. One that isn't registered renders a placeholder, and `checkDefinition` reports it as a warning.

## Checklist

Test a new type with its real registry, as the example's tests do:

- **Registration:** registering it doesn't throw, and `checkDefinition` reports no problems for a definition that uses it.
- **Editable form:** it fills in, `required` fails while it is empty, `validate`'s messages appear, and `onSubmit` receives the value you expect.
- **Clearing:** clearing every part returns the empty value.
- **Bad values:** `isEmpty` and `toText` cope with `undefined`, `null` and malformed values.
- **Text:** `toText` is `''` when empty. `renderText` and `renderMarkdown` read well, and markdown escapes hostile input.
- **Translation:** the type's own text comes from `context.messages` or `useFormMessages()`, with English fallbacks.
- **Read-only view:** it shows the value through `Display`, or the text.
- **Builder:** the type is in the palette, its generated settings change `props`, and its default value can be set.
- **Design systems:** repeat the form tests with each design-system adapter you ship.
