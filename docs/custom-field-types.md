# Custom field types

A field type is registered once and then works everywhere a definition is used:

- the editable `<Form>`;
- the read-only `<Form mode="display">`;
- `renderText` and `renderMarkdown` (and any `Formatter`);
- the builder's palette, generated settings and default-value editor.

This guide builds a postal address field step by step. The complete example is [apps/playground/src/fields/address.tsx](../apps/playground/src/fields/address.tsx), and its tests are in `address.test.tsx` beside it. Every code block marked "From" and a file name (such as `From address.tsx:`) is quoted word for word from that file, and a test fails if they drift apart. For a shorter example, see the playground's [rating field](../apps/playground/src/fields/rating.tsx).

## The contract

| Member | Package | Required | What it is for |
| --- | --- | --- | --- |
| `type` | core | yes | The registry key, matched against `FieldDef.type`. A letter first, then letters, digits, `_` or `-`, with `.` or `:` between parts (`acme:address`), at most 64 characters. |
| `label` | core | yes | The name in the builder palette. |
| `emptyValue` | core | yes | The value when nothing has been entered. Use `null` rather than leaving it out. A plain object or array is copied for each field and each item of a repeating group, so none share it. |
| `toText(value, field, context)` | core | yes | Plain text for text output, markdown and the read-only view's fallback. `context.messages` is the catalog in use, and `context.form` the rest of the form (see [Validating against other values](#validating-against-other-values)). |
| `checkField(field)` | core | no | Problems only this type can see in a field of a definition, as `{ path, message, severity }` with `path` relative to the field (`['validation', 'min']`). `checkDefinition` calls it for each field of the type, with any `props` that failed `propsSchema` left out (they are reported separately and their defaults apply), and prefixes the field's path. If it throws, one error is reported for the field. The built-in `number` uses it for sliders. |
| `isEmpty(value)` | core | no | Whether `required` should fail. Defaults to the generic check (`null`, `''`, `[]`, and so on). |
| `validate(value, field, context)` | core | no | The type's own rule, run after the generic ones pass. Returns a message or `undefined`. It is synchronous. `context.form` gives it the rest of the form (see [Validating against other values](#validating-against-other-values)). |
| `defaultProps` | core | no | Settings used when a field doesn't set them. A plain object. |
| `propsSchema` | core | no | A Zod schema for the settings. `checkDefinition` reports invalid `props` with it, and the builder generates its settings form from it. |
| `Edit` | react | yes | The control in the editable form. A component, not an element. |
| `Display` | react | no | A richer read-only view. `toText` is used when it's absent. It also gets the rest of the form as `form`. |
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
| `form` | What the field can read of the form around it: `read(id)`, `evaluate(condition)`, `values` and `setting(name)` (see [Validating against other values](#validating-against-other-values)). Always set inside `<Form>`, but absent if you render an `Edit` yourself, so a control that reads it must work without it. |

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

`Display` is optional. Without it, the read-only view shows `toText`'s text. Give one when a richer view helps, such as stars for a rating or an `<address>` element here. It receives `{ field, props, value, form }`, and is only rendered for values that aren't empty (a field whose `toText` is `''`). `form` is the same context as `Edit` gets, scoped the same way. It is set by `<Form mode="display">` and absent if you render a `Display` yourself, so a component that reads it must work without it.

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
  default: defaultRegistry.with(addressField, ratingField, endDateField, totalField),
  baseui: baseUiRegistry.with(addressField, ratingField, endDateField, totalField),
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

## Validating against other values

`validate` and `toText` receive `context` as their last argument, and `Edit` and `Display` get what `context.form` holds as their `form` prop. `context.form` holds the rest of the form:

- `validate` gets it while a form is validated (by `<Form>`, `validateForm`, or `validateField` given a form context).
- `toText` gets it from `renderText`, `renderMarkdown` and every other `Formatter`, and from the read-only view, for each field's own text.
- `Edit` gets it from `<Form>`, and `Display` from `<Form mode="display">`.

`evaluate` and `read` are scoped to the field: for a field in a repeating group they read that item's values. `values` is always the whole form's values, so a rule that compares siblings inside a repeating group should use `read`, `evaluate` or a `validation.rules` entry, not `values`. The example below suits a top-level field:

| Member | What it gives |
| --- | --- |
| `read(id)` | The value of one field, as a `showIf` condition reads it: `undefined` if the field is unknown or hidden, and for a field of a repeating group only from inside the same group, where it reads the current item. The id of a repeating group itself reads as its array of items. A field with no key in `values` reads `undefined`, and one that holds its empty value reads that value (`null`, `''`): nothing is checked for emptiness. The value is untrusted, so check its type before using it. |
| `values` | Every value in the form as entered, **unfiltered**: hidden fields are included, and a field of a repeating group is reached through its indexed path. Read one with `getPath(values, 'trip.start')`. Prefer `read(id)` when a hidden field should not count. |
| `evaluate(condition)` | Whether a `showIf`-style condition holds, with hidden or empty fields reading as missing. |
| `setting(name)` | One of the form's `settings`, or `undefined`. |

`context.form` is absent when a type is called on its own (`validateField` without a form context, `toText` called by hand, a unit test), so a rule that reads it must still work without it, as the example does by passing then. Treat everything read from `values` and `read` as untrusted, like the type's own value. A `Formatter` passed to `renderWith` gets the finished entries and no `form`: the text of each field has already been worked out with its own `context.form`.

The playground's `end-date` type fails an end date that precedes another field's date, named by its `startField` prop.

From endDate.tsx:
<!-- quote: apps/playground/src/fields/endDate.tsx -->
```tsx
  validate: (value, field, context) => {
    const end = asDate(value);
    if (end === undefined) return undefined; // `required` covers an empty date
    const startField = typeof field.props?.startField === 'string' ? field.props.startField : 'start';
    // `form` is absent when the type is called on its own, so a type that reads it must cope.
    const start = asDate(getPath(context?.form?.values, startField));
    return start !== undefined && end < start ? `The end date must not be before ${start}` : undefined;
  },
```

**Validation stays synchronous.** There is no async `validate`. A check that needs the network (does this user exist? is this name taken?) belongs on the server: validate the submission again there, with the same definition and `validateForm`, and report the failure to the form from your `onSubmit`. Use the control for what it can do before submit (search, suggest), and never rely on it for existence.

**`checkField(field)`** is the definition-time counterpart: it reports problems in how a field is configured. Here it could warn when `startField` names no field of the form. It sees only the field, so use it for the field's own settings. A rule involving other fields' values goes in `validate`.

## A field computed from other fields: the `total` recipe

Some fields show a value worked out from others: a total, a count, a balance. The playground's `total` type adds up the number fields named in `props.sourceFields` and shows the result live. The complete file is [apps/playground/src/fields/total.tsx](../apps/playground/src/fields/total.tsx). It needs nothing from the library beyond `form.read` (see [Validating against other values](#validating-against-other-values)): nothing is stored, and the number is worked out each time it is shown.

**Its settings** are the IDs of the fields to add up, in `props.sourceFields` (at most 50 IDs, each 1 to 100 characters). Anything that is not a non-empty string is dropped. A field in a definition looks like this, with `a` and `b` number fields:

```json
{ "id": "sum", "type": "total", "label": "Total", "props": { "sourceFields": ["a", "b"] } }
```

The IDs are checked against nothing: an unknown ID, a repeating group's own ID, or a field of another group is not reported by `checkDefinition`, and counts 0. An ID listed twice is added twice. Like any `showIf` reference, a field of a repeating group is read only from inside the same group, so a total inside the group sums that item's fields, and **a total outside the group cannot sum its line items** (it shows 0). The quoted code uses the `FieldFormContext` type, imported from `@loom-forms/react` (as is `defineFieldType`).

From total.tsx:
<!-- quote: apps/playground/src/fields/total.tsx -->
```tsx
const sourcesOf = (props: Record<string, unknown> | undefined): string[] =>
  Array.isArray(props?.sourceFields) ? props.sourceFields.filter((source): source is string => typeof source === 'string' && source !== '') : [];
```

**The sum** reads each source with `form.read`, so it follows `showIf` and repeating groups exactly as a condition does.

From total.tsx:
<!-- quote: apps/playground/src/fields/total.tsx -->
```tsx
function sum(sources: readonly string[], form: FieldFormContext | undefined): number {
  let total = 0;
  for (const source of sources) {
    const value = form?.read(source);
    if (typeof value === 'number' && Number.isFinite(value)) total += value;
  }
  // Two huge finite sources can still overflow to Infinity: show 0, like any other value that is not a number.
  if (!Number.isFinite(total)) return 0;
  // Rounded so that 0.1 + 0.2 shows 0.3 and not 0.30000000000000004.
  return Number(total.toFixed(10));
}

const show = (props: Record<string, unknown> | undefined, form: FieldFormContext | undefined): string => String(sum(sourcesOf(props), form));
```

What it counts and what it shows:

- **Only finite numbers are added.** A source that is empty, hidden by `showIf`, unknown, not a number (a string, `NaN`, `Infinity`) or without a form to read from counts as **0**. Because `read` returns `undefined` for a hidden field, a hidden source never contributes, even though its value is still in `form.values`.
- **A source that is itself a `total` counts as 0.** A total's value is `null`, so `read` gives nothing to add. Totals do not chain: list the underlying number fields in each total.
- **The sum is rounded to 10 decimal places** (`toFixed(10)`, then back to a number), so `0.1 + 0.2` shows `0.3`. It is printed with plain `String`: no thousands separators, currency, locale or fixed number of decimals, a whole number has no decimal point (`6`, not `6.00`), and a very small or large figure prints the way `String` does (`1e-7`). An overflow to `Infinity` shows `0`, a wrong-looking figure rather than an error, so keep the sources within a sane range. The sources' `props.unit` is ignored, so do not mix units or currencies in one total. A host that wants a formatted figure wraps the same sum in its own `Intl.NumberFormat` in its own type.
- **No source fields** shows `0`, and `checkField` warns about it.

**The type** holds no value. `emptyValue` is `null`, and `isEmpty` always returns `false`, so a `required` on a total can never fail it and block the submit. For a `null` value the generic limits (`min`, `max`, `minLength`, `maxLength`, `pattern`) check nothing either, so `required` and those limits have no effect. **`validation.rules` are different:** because `isEmpty` is `false`, a total is never skipped as empty, so when the form is validated every rule on it is evaluated, and a failing rule's `message` becomes an error on the total and blocks the submit. Do not put rules on a total. `checkField` warns about no sources, about `required`, and about any `validation` at all (rules included), but its message for `validation` says the whole block is never validated, which is not true of `validation.rules`: go by this description.

From total.tsx:
<!-- quote: apps/playground/src/fields/total.tsx -->
```tsx
  emptyValue: null,
  // Its value is always null and nothing can fill it in, so `required` must never fail it and block the submit.
  isEmpty: () => false,
  defaultProps: { sourceFields: [] },
  propsSchema: z.strictObject({ sourceFields: z.array(z.string().min(1).max(100)).max(50) }),
```

**Three places show it, with the same function.** `toText` serves text and markdown output (and the read-only view's fallback), `Display` serves `<Form mode="display">`, and `Edit` serves the editable form. Each is given the form, so the number is the same everywhere. The text is `0`, never `''`, so a total is always printed and never left out as empty.

From total.tsx:
<!-- quote: apps/playground/src/fields/total.tsx -->
```tsx
  // `context.form` is supplied by renderText, renderMarkdown, every formatter and display mode; without it the total is 0.
  toText: (_value, field, context) => show(field.props, context?.form),

  Display: ({ props, form }) => <span className="total">{show(props, form)}</span>,
```

**The editable control** is an `<output>`, which is the element for a computed result, and its implicit role is `status`. `aria-live="polite"` is meant to have the new sum announced without interrupting the user as they type, and `htmlFor` ties it to the sources' controls. Those have the field's own `id` with its field ID swapped for each source's, so a source in the same repeating-group item is found. It sets `aria-label` itself as well as relying on the wrapper's label, because an adapter whose label is not a native `<label>` would otherwise leave it unnamed. The playground's axe test reports no violations, but the announcement has **not been confirmed with a screen reader**. An `<output>` is already a live region, so it may announce often while someone types quickly.

From total.tsx:
<!-- quote: apps/playground/src/fields/total.tsx -->
```tsx
  Edit: ({ id, field, props, form }) => {
    // The sources' controls: the field's own id with its field id swapped for each source's (same group, same form).
    const prefix = id.endsWith(field.id) ? id.slice(0, id.length - field.id.length) : undefined;
    const sources = sourcesOf(props);
    const htmlFor = prefix === undefined || sources.length === 0 ? undefined : sources.map((source) => prefix + source).join(' ');
    return (
      // The name is set here as well as by the wrapper's label: an adapter whose label is not a native <label> still names it.
      <output id={id} className="total" htmlFor={htmlFor} aria-label={field.label} aria-live="polite">
        {show(props, form)}
      </output>
    );
  },
```

**Register it** like any other type (see [7. Register it](#7-register-it)); it then appears in the builder palette as "Total", with `sourceFields` edited as JSON.

**The submitted value is `null`, and a server must not trust it.** For a visible total, the total's key is still in the submitted values, holding `null` (`{ a: 4, b: null, sum: null }`, where `a` and `b` are number fields and `sum` the total), because every visible field has a value; a hidden total's key is removed, like any hidden field's. The form never sends the number, and a client could send anything under that key. `validateForm` does not reject a non-null value under a total by itself (the type has no check of its own; only `validation` set on the field can), and a hidden total is not validated at all. `getSubmittedValues` keeps a visible total's key as sent. A server that needs the figure therefore:

1. **clears every total's key first.** `locateValues(def, values)` lists every value location, one per item for a field inside a repeating group; for each whose `field.type` is the total's type, `setPath(values, location.path, null)` sets it to `null` (the path of a total in a group looks like `items[2].sum`). The client's form always holds `null` there, so from here on every step sees what the client's form saw. If a total kept the client's number, a `showIf` or a validation rule that reads the total would be decided by it (a client could hide a required field to skip its validation and have its value removed), and a total used as a source would put that number into the figure;
2. validates the values with `validateForm` and rejects the submission if it returns any error. That also rejects a repeating group with more items than step 1 covers, because `validateForm` limits a group to its `maxItems`, and never to more than 100;
3. removes hidden values with `getSubmittedValues`, which takes a hidden total's key with them. Only the totals whose key is still there (the visible ones) get a figure;
4. works the figure out again, for every such total, from those values, with the rules of the recipe above: only finite numbers count; a hidden source, an unknown one, one in another group, and a source that is itself a total (it reads the `null` from step 1) count 0; a total inside a repeating group sums that item's sources; the sum is rounded to 10 decimals; and an overflow gives 0. `getFormVisibility(def, values, registry).read(id, item)` (exported by `@loom-forms/core`; `item` is `{ repeat, index }` for a field inside a group, where `repeat` is the group's definition (`RepeatDef`) and `index` the item's position, and omitted otherwise) reads what the client's `form.read` read. Work out every figure before writing any of them back, so that no total reads another's stored figure;
5. stores each figure under its total's ID, in place of the `null`.

Money belongs in integer minor units (cents) in the number fields, with `props.integer` set so `validateForm` rejects a fraction, and `validation.min` and `validation.max` that keep the values small. A sum of integers is exact while it stays below 2^53 (about 9 × 10^15), so the rounding in step 4 changes nothing for them; keep it anyway if you want the stored figure to match the one the client displayed for other numbers.

## Remote-backed controls: `useAsyncSearch`

A control that looks things up remotely (a person picker, an address finder) needs the same plumbing every time, so the library provides it once:

```tsx
const { query, setQuery, results, status, error, retry } = useAsyncSearch(search, { delayMs: 300 });
```

- `search(query, { signal })` returns a promise of results. Pass `signal` to `fetch` so a superseded request is cancelled for real.
- **One request** is sent after typing pauses for `delayMs` (300 by default). A newer request **aborts** the previous one, and a reply that arrives after a newer one is **ignored**.
- `status` is `idle` (nothing typed), `loading`, `ready` or `error`. **`results` are kept** while the next request loads and when it fails, so the list doesn't flash empty. `retry()` repeats the current query at once. Clearing the query returns to `idle` and sends nothing.
- Leaving the page (unmounting) cancels a pending or running request.
- The latest `search` function is always used for the next request, so it needs no memoizing. A reply that is not an array counts as an error.
- `error` is whatever the request rejected with, and may carry server text: log it, and show a fixed message instead (the recipe does).

The recipe below is a combobox built on it. It follows the ARIA combobox pattern: the input has `role="combobox"` and points at the list with `aria-controls` and `aria-activedescendant`; arrow keys move through options, Enter picks one (and doesn't submit the form), Escape closes the list; and a `role="status"` region announces "Searching…", the count, "No people found" or "The search failed." with a "Try again" button.

From remoteSearch.tsx:
<!-- quote: apps/playground/src/fields/remoteSearch.tsx -->
```tsx
      const { query, setQuery, results, status, retry } = useAsyncSearch(search);
```

From remoteSearch.tsx:
<!-- quote: apps/playground/src/fields/remoteSearch.tsx -->
```tsx
          <input
            id={id}
            role="combobox"
            aria-expanded={showList}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={showList ? optionId(activeIndex) : undefined}
            aria-describedby={describedBy}
```

From remoteSearch.tsx:
<!-- quote: apps/playground/src/fields/remoteSearch.tsx -->
```tsx
          <div role="status">{message}</div>
          {status === 'error' && (
            <button type="button" onClick={retry}>
              Try again
            </button>
          )}
```

The complete file, [apps/playground/src/fields/remoteSearch.tsx](../apps/playground/src/fields/remoteSearch.tsx), exports `createPersonField(search)`, which makes the type for any search function:

```tsx
const personField = createPersonField(async (query, { signal }) => {
  const response = await fetch(`/api/people?q=${encodeURIComponent(query)}`, { signal });
  if (!response.ok) throw new Error(`search failed: ${response.status}`);
  const body: unknown = await response.json();
  // The server's reply is untrusted data: keep only well-formed people, and treat anything else as a failed search.
  if (!Array.isArray(body)) throw new Error('search failed: unexpected reply');
  return body.filter((item): item is Person => typeof item?.id === 'string' && typeof item?.name === 'string');
});
```

The support desk's `user-picker` ([userPicker.tsx](../apps/support-desk/src/client/fields/userPicker.tsx)) is the same recipe over a real endpoint (`GET /api/users?q=`), storing only the user's id and checking it on the server; its sibling `searchable-select` ([Combobox.tsx](../apps/support-desk/src/client/Combobox.tsx)) filters a fixed list with no request.

The value is a small reference (`{ id, name }`), not a user record, so it stays JSON-serializable. The server must still check that the `id` exists and that the submitter may choose it, and look the `name` up from the `id` rather than trusting the submitted one, which a client can forge. The control picks nothing while a newer search is loading, so Enter never chooses an option for text the user has since changed.

## Uploads in a custom type, and the `file` recipe

Most apps need no custom type for files: the built-in `file` type calls the `upload` function you give `<Form>` or `<LoomFormsProvider>`, and shows progress, Cancel, Retry and errors itself. Wiring `upload` to a server endpoint:

```tsx
const upload: UploadFunction = (file, { signal, onProgress }) =>
  new Promise<FileRef>((resolve, reject) => {
    const aborted = () => new DOMException('Upload aborted', 'AbortError');
    if (signal.aborted) return reject(aborted());
    const request = new XMLHttpRequest(); // fetch has no upload progress
    const onAbort = () => request.abort();
    const settle = (finish: () => void) => {
      signal.removeEventListener('abort', onAbort);
      finish();
    };
    signal.addEventListener('abort', onAbort, { once: true });
    request.open('POST', '/api/uploads');
    request.timeout = 5 * 60_000; // a stalled connection ends in `ontimeout` rather than waiting for Cancel
    request.upload.onprogress = (event) => event.lengthComputable && onProgress?.(event.loaded / event.total);
    request.onload = () =>
      settle(() => {
        try {
          if (request.status < 200 || request.status >= 300) throw new Error(`upload failed: ${request.status}`);
          const { id } = JSON.parse(request.responseText) as { id?: unknown }; // the reply may not be JSON at all
          if (typeof id !== 'string' || id === '') throw new Error('upload failed: no id in the reply');
          resolve({ id, name: file.name, size: file.size, type: file.type });
        } catch (error) {
          reject(error); // an exception in an event handler would leave the field uploading forever
        }
      });
    const failed = () => settle(() => reject(new Error('upload failed')));
    request.onerror = failed;
    request.ontimeout = failed;
    request.onabort = () => settle(() => reject(aborted()));
    request.send(file);
  });

<LoomFormsProvider upload={upload}>…</LoomFormsProvider>;
```

The server stores the bytes, decides the `id`, and checks size and type itself: the reference's `size` and `type` are only what the client claims. See the README for the field's states and messages. The [support desk](../apps/support-desk/README.md) has a complete server side for this (`POST /api/files`, a size limit, an allow list of types, a sanitised stored name, and `GET /api/files/:id` for staff with `nosniff`), in [files.ts](../apps/support-desk/src/server/files.ts), and its [client uploader](../apps/support-desk/src/client/upload.ts).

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
- **Other values:** a rule that reads `context.form` passes when the form is absent, and is tested through `validateForm` with the other field's value present, missing and malformed. A type that shows something computed from other fields (the `total` recipe) is tested in the editable form, display mode, `renderText` and `renderMarkdown`, with a hidden source, a source in a repeating group, and no form.
- **Remote controls:** with fake timers, one request after typing stops, a stale reply ignored, an error that keeps the results and offers Try again, and results announced in a `role="status"` region. The server, not the control, checks that a chosen value exists.
- **Bad values:** `isEmpty` and `toText` cope with `undefined`, `null` and malformed values.
- **Text:** `toText` is `''` when empty. `renderText` and `renderMarkdown` read well, and markdown escapes hostile input.
- **Translation:** the type's own text comes from `context.messages` or `useFormMessages()`, with English fallbacks.
- **Read-only view:** it shows the value through `Display`, or the text.
- **Builder:** the type is in the palette, its generated settings change `props`, and its default value can be set.
- **Design systems:** repeat the form tests with each design-system adapter you ship.
