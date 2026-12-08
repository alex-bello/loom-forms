import {
  checkboxFieldType,
  dateFieldType,
  datetimeFieldType,
  dateRangeFieldType,
  getSelectOptions,
  isSelectOptionEnabled,
  numberFieldType,
  selectFieldType,
  textareaFieldType,
  textFieldType,
  type DateRangeValue,
} from '@loom-forms/core';
import { fileField } from './file';
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useFormMessages } from '../messages';
import { createFieldRegistry } from '../registry';
import { defineFieldType, type AnyFieldType, type FieldEditProps } from '../types';

/** The attributes every native control shares. */
function controlAttributes(p: FieldEditProps<unknown>) {
  return {
    id: p.id,
    name: p.name,
    // ARIA only, not the native `required`: an empty control with `required` fails the browser's
    // own constraint check, and VoiceOver announces it as "invalid data" before anything is typed.
    // The form validates itself (`noValidate`), so the native attribute adds nothing else.
    'aria-required': p.required || undefined,
    disabled: p.disabled,
    'aria-invalid': p.invalid || undefined,
    'aria-describedby': p.describedBy,
    onBlur: p.onBlur,
  };
}

function TextEdit(p: FieldEditProps<string>) {
  const inputType = typeof p.props.inputType === 'string' ? p.props.inputType : 'text';
  return (
    <input
      {...controlAttributes(p)}
      className="lf-input"
      type={inputType}
      placeholder={p.field.placeholder}
      value={typeof p.value === 'string' ? p.value : ''}
      onChange={(event) => p.onChange(event.target.value)}
    />
  );
}

function TextareaEdit(p: FieldEditProps<string>) {
  return (
    <textarea
      {...controlAttributes(p)}
      className="lf-input lf-textarea"
      rows={typeof p.props.rows === 'number' ? p.props.rows : undefined}
      placeholder={p.field.placeholder}
      value={typeof p.value === 'string' ? p.value : ''}
      onChange={(event) => p.onChange(event.target.value)}
    />
  );
}

function parseNumber(text: string): number | null {
  if (text.trim() === '') return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Keeps the typed text in local state so in-between input like "1." or "-"
 * survives, and only reports a number (or null) upward. The draft is reset
 * when the value changes from outside to something the draft doesn't mean.
 */
function NumberInputEdit(p: FieldEditProps<number | null>) {
  const [draft, setDraft] = useState(() => (p.value == null ? '' : String(p.value)));
  const [lastValue, setLastValue] = useState(p.value);
  if (p.value !== lastValue) {
    setLastValue(p.value);
    if (parseNumber(draft) !== p.value) setDraft(p.value == null ? '' : String(p.value));
  }
  // Whole numbers only: the spinner steps by one, unless the author chose a whole-number step.
  const authored = typeof p.props.step === 'number' ? p.props.step : undefined;
  const step = p.props.integer === true && !Number.isInteger(authored) ? 1 : authored;
  return (
    <input
      {...controlAttributes(p)}
      className="lf-input"
      type="number"
      step={step ?? 'any'}
      min={p.field.validation?.min}
      max={p.field.validation?.max}
      placeholder={p.field.placeholder}
      value={draft}
      onChange={(event) => {
        setDraft(event.target.value);
        p.onChange(parseNumber(event.target.value));
      }}
    />
  );
}

const finiteOr = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);

/**
 * A native range between `validation.min` and `max` (a definition without them
 * is reported by `checkDefinition`; 0 and 100 keep the control usable meanwhile).
 * A range always has a position, so "not set" is shown separately: the thumb
 * rests at the minimum and the value stays `null` until the user acts. A native
 * range fires no change event when it is released or keyed without moving, so
 * pointer-up and Home/End on an unset slider set the value themselves.
 * "Clear" returns to `null` and puts focus back on the slider.
 */
function SliderEdit(p: FieldEditProps<number | null>) {
  const messages = useFormMessages();
  const input = useRef<HTMLInputElement>(null);
  const min = finiteOr(p.field.validation?.min, 0);
  const max = Math.max(min, finiteOr(p.field.validation?.max, 100));
  // `integer` keeps a whole-number step (5 gives 1, 6, 11, …); a fractional or missing one becomes 1.
  const step =
    typeof p.props.step === 'number' && p.props.step > 0 && (p.props.integer !== true || Number.isInteger(p.props.step)) ? p.props.step : 1;
  const unit = typeof p.props.unit === 'string' && p.props.unit !== '' ? p.props.unit : undefined;
  const value = typeof p.value === 'number' && Number.isFinite(p.value) ? p.value : null;
  const readout = value === null ? messages.notSet : unit ? `${value} ${unit}` : String(value);
  const set = (text: string) => p.onChange(Number(text));
  return (
    <div className="lf-slider" data-unset={value === null ? '' : undefined}>
      <input
        {...controlAttributes(p)}
        ref={input}
        className="lf-slider-input"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value ?? min}
        aria-valuetext={readout}
        onChange={(event) => set(event.target.value)}
        onPointerUp={(event: PointerEvent<HTMLInputElement>) => value === null && set(event.currentTarget.value)}
        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
          if (value !== null) return;
          if (event.key === 'Home') p.onChange(min);
          else if (event.key === 'End') p.onChange(max);
        }}
      />
      <output className="lf-slider-value" htmlFor={p.id} role="none">
        {readout}
      </output>
      <button
        type="button"
        className="lf-slider-clear"
        disabled={p.disabled || value === null}
        onClick={() => {
          p.onChange(null);
          input.current?.focus();
        }}
      >
        {messages.clear}
      </button>
    </div>
  );
}

/** The slider when `props.control` asks for one, otherwise the number input. */
function NumberEdit(p: FieldEditProps<number | null>) {
  return p.props.control === 'slider' ? <SliderEdit {...p} /> : <NumberInputEdit {...p} />;
}

function CheckboxEdit(p: FieldEditProps<boolean>) {
  return (
    <input
      {...controlAttributes(p)}
      className="lf-checkbox"
      type="checkbox"
      checked={p.value === true}
      onChange={(event) => p.onChange(event.target.checked)}
    />
  );
}

function SelectEdit(p: FieldEditProps<string | null>) {
  const options = getSelectOptions(p.props);
  const messages = useFormMessages();
  return (
    <select
      {...controlAttributes(p)}
      className="lf-input lf-select"
      value={p.value ?? ''}
      onChange={(event) => p.onChange(event.target.value === '' ? null : event.target.value)}
    >
      <option value="">{p.field.placeholder ?? messages.selectPlaceholder}</option>
      {options.map((option) => {
        const enabled = isSelectOptionEnabled(option, p.form);
        // A native option cannot carry a description, so the reason goes in its text.
        // A chosen option that has become disabled stays selected, so the answer is
        // not silently changed; the error on submit says why it cannot stand.
        return (
          <option key={option.value} value={option.value} disabled={!enabled}>
            {enabled || !option.disabledMessage ? option.label : `${option.label} (${option.disabledMessage})`}
          </option>
        );
      })}
    </select>
  );
}

const DATE_SHAPE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const DATETIME_SHAPE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$/;

/**
 * The latest value a date can have. Without a `max`, a browser's date control
 * takes years of up to six digits and reports values (`20261-12-03`) that the
 * four-digit format refuses, with only "Enter a valid date" to say so. With a
 * `max` it stops at four.
 */
const LATEST_DATE = '9999-12-31';
const LATEST_DATETIME = '9999-12-31T23:59';

/**
 * `props.min` / `props.max` as an attribute value: the string the author wrote
 * when it has the type's format, otherwise none. (A bound that is not a date is
 * reported by `checkDefinition`; a browser would ignore it anyway, and it must not
 * be mistaken for a date when the end of a range takes its lower limit from it.)
 */
const bound = (value: unknown, shape: RegExp): string | undefined => (typeof value === 'string' && shape.test(value) ? value : undefined);

/** A date or datetime value for a native control; anything else (a stored `null`, say) shows as empty. */
const controlValue = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * The native date and datetime-local controls read and write exactly the
 * strings the types store (`YYYY-MM-DD`, `YYYY-MM-DDTHH:mm`), and report `''`
 * while a date is incomplete or cleared. `''` becomes `null`, the types' empty value.
 */
function DateEdit(p: FieldEditProps<string | null>) {
  return (
    <input
      {...controlAttributes(p)}
      className="lf-input"
      type="date"
      min={bound(p.props.min, DATE_SHAPE)}
      max={bound(p.props.max, DATE_SHAPE) ?? LATEST_DATE}
      value={controlValue(p.value)}
      onChange={(event) => p.onChange(event.target.value === '' ? null : event.target.value)}
    />
  );
}

function DatetimeEdit(p: FieldEditProps<string | null>) {
  return (
    <input
      {...controlAttributes(p)}
      className="lf-input"
      type="datetime-local"
      min={bound(p.props.min, DATETIME_SHAPE)}
      max={bound(p.props.max, DATETIME_SHAPE) ?? LATEST_DATETIME}
      value={controlValue(p.value)}
      onChange={(event) => p.onChange(event.target.value === '' ? null : event.target.value)}
    />
  );
}

/** The later of the dates given: for a start and `props.min`, the earliest the end may be. */
const latest = (...dates: Array<string | undefined>): string | undefined =>
  dates.filter((date): date is string => date !== undefined && DATE_SHAPE.test(date)).sort().at(-1);

/**
 * Two date controls in a group named by the field's label, each named by its own
 * label ("Start date", "End date"). The wrapper's label points at the first one,
 * where a failed submit puts focus. The description and error go on both
 * controls, because a group's own description isn't read when focus is inside
 * it, and either control may be the one that is wrong. The field counts as left
 * only when focus leaves the group: tabbing from start to end must not report a
 * missing end date before anyone has reached it. The end cannot be picked
 * before the start (or `props.min`).
 */
function DateRangeEdit(p: FieldEditProps<DateRangeValue>) {
  const messages = useFormMessages();
  const stored = typeof p.value === 'object' && p.value !== null ? p.value : undefined;
  const start = controlValue(stored?.start);
  const end = controlValue(stored?.end);
  const min = bound(p.props.min, DATE_SHAPE);
  const max = bound(p.props.max, DATE_SHAPE) ?? LATEST_DATE;
  // A new object every time, with `null` for a cleared end, as the type's empty value has.
  const set = (part: 'start' | 'end', text: string) =>
    p.onChange({ start: start || null, end: end || null, [part]: text === '' ? null : text });
  const part = (which: 'start' | 'end', label: string, value: string, limits: { min?: string; max?: string }) => {
    const labelId = `${p.id}-${which}-label`;
    return (
      <label className="lf-date-range-part" data-part={which}>
        <span id={labelId} className="lf-date-range-label">
          {label}
        </span>
        <input
          {...controlAttributes(p)}
          id={which === 'start' ? p.id : `${p.id}-end`}
          name={`${p.name}.${which}`}
          onBlur={undefined}
          aria-labelledby={labelId}
          className="lf-input"
          type="date"
          min={limits.min}
          max={limits.max}
          value={value}
          onChange={(event) => set(which, event.target.value)}
        />
      </label>
    );
  };
  return (
    <div
      className="lf-date-range"
      role="group"
      aria-label={p.field.label ?? p.field.id}
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && p.onBlur()}
    >
      {part('start', messages.rangeStart, start, { min, max })}
      {part('end', messages.rangeEnd, end, { min: latest(start, min), max })}
    </div>
  );
}

export const textField = defineFieldType({ ...textFieldType, Edit: TextEdit });
export const textareaField = defineFieldType({ ...textareaFieldType, Edit: TextareaEdit });
export const numberField = defineFieldType({ ...numberFieldType, Edit: NumberEdit });
export const checkboxField = defineFieldType({ ...checkboxFieldType, Edit: CheckboxEdit, labelPlacement: 'after' });
export const selectField = defineFieldType({ ...selectFieldType, Edit: SelectEdit });
export const dateField = defineFieldType({ ...dateFieldType, Edit: DateEdit });
export const datetimeField = defineFieldType({ ...datetimeFieldType, Edit: DatetimeEdit });
export { fileField };
export const dateRangeField = defineFieldType({ ...dateRangeFieldType, Edit: DateRangeEdit });

/** The built-in field types with unstyled native controls. */
export const defaultFieldTypes: readonly AnyFieldType[] = [
  textField,
  textareaField,
  numberField,
  checkboxField,
  selectField,
  dateField,
  datetimeField,
  dateRangeField,
  fileField,
];

/** Registry used by `<Form>` when neither a prop nor a provider supplies one. */
export const defaultRegistry = createFieldRegistry(defaultFieldTypes);
