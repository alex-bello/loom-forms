/*
 * Example design-system adapter: renders loom-forms with Base UI primitives.
 *
 * In a real setup this file lives in your shadcn/Base UI component library and
 * exports a registry + components (or a preconfigured <LoomFormsProvider>).
 * Base UI's Field links labels, descriptions and errors to the control by
 * itself, so this wrapper ignores the descriptionId/errorId hints the plain
 * HTML wrapper uses, and controls ignore `describedBy`.
 */
import { Button } from '@base-ui/react/button';
import { Checkbox } from '@base-ui/react/checkbox';
import { Field } from '@base-ui/react/field';
import { Fieldset } from '@base-ui/react/fieldset';
import { Input } from '@base-ui/react/input';
import { NumberField } from '@base-ui/react/number-field';
import { Select } from '@base-ui/react/select';
import {
  checkboxField,
  dateField,
  datetimeField,
  dateRangeField,
  defaultRegistry,
  defineFieldType,
  getSelectOptions,
  isSelectOptionEnabled,
  numberField,
  selectField,
  textareaField,
  textField,
  useFormMessages,
  type DateRangeValue,
  type FieldEditProps,
  type FieldWrapperProps,
  type FormComponents,
  type RepeatItemProps,
  type RepeatProps,
  type SectionProps,
  type SubmitButtonProps,
} from '@loom-forms/react';
import { useRef, type CSSProperties } from 'react';
import './baseui.css';

/** Field types whose control is a button/group, so the label must not be a native <label>. */
const NON_NATIVE_LABEL_TYPES = new Set(['select', 'rating', 'address', 'date-range', 'total']);

function BaseUiFieldWrapper({
  field,
  name,
  label,
  description,
  error,
  descriptionId,
  errorId,
  labelPlacement,
  invalid,
  required,
  disabled,
  span,
  children,
}: FieldWrapperProps) {
  const requiredMark = required ? (
    <span className="bui-required" aria-hidden="true">
      *
    </span>
  ) : null;

  let body;
  if (labelPlacement === 'after') {
    // Enclosing label, as Base UI recommends for checkboxes and switches.
    body = (
      <Field.Label className="bui-label bui-label-inline">
        {children}
        <span>
          {label}
          {requiredMark}
        </span>
      </Field.Label>
    );
  } else {
    const nativeLabel = !NON_NATIVE_LABEL_TYPES.has(field.type);
    body = (
      <>
        {label && (
          <Field.Label className="bui-label" nativeLabel={nativeLabel} render={nativeLabel ? undefined : <div />}>
            {label}
            {requiredMark}
          </Field.Label>
        )}
        {children}
      </>
    );
  }

  return (
    <Field.Root
      name={name}
      invalid={invalid}
      disabled={disabled}
      className="bui-field"
      data-field-type={field.type}
      style={span > 1 ? ({ '--bui-span': span } as CSSProperties) : undefined}
    >
      {body}
      {/* The ids are the ones the form hands to controls as `describedBy`. Base UI links the control it
          binds by itself; a field of several plain inputs (the date range) points at these instead. */}
      {description && (
        <Field.Description id={descriptionId} className="bui-description">
          {description}
        </Field.Description>
      )}
      <Field.Error id={errorId} className="bui-error" match={invalid}>
        {error}
      </Field.Error>
    </Field.Root>
  );
}

function BaseUiSubmitButton({ isSubmitting, disabled, children }: SubmitButtonProps) {
  const messages = useFormMessages();
  return (
    <Button type="submit" className="bui-button" disabled={disabled || isSubmitting}>
      {isSubmitting ? messages.submitting : children}
    </Button>
  );
}

function TextEdit(p: FieldEditProps<string>) {
  const inputType = typeof p.props.inputType === 'string' ? p.props.inputType : 'text';
  return (
    <Input
      id={p.id}
      type={inputType}
      className="bui-input"
      placeholder={p.field.placeholder}
      // `aria-required`, never the native `required`: an empty native-required control fails the
      // browser's constraint check, so VoiceOver reads it as invalid before anything is typed.
      aria-required={p.required || undefined}
      value={typeof p.value === 'string' ? p.value : ''}
      onValueChange={(value) => p.onChange(value)}
      onBlur={p.onBlur}
    />
  );
}

const DATE_SHAPE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const DATETIME_SHAPE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$/;
/** Without a `max`, a browser's date control takes years of up to six digits, which the four-digit format refuses. */
const LATEST_DATE = '9999-12-31';
const LATEST_DATETIME = '9999-12-31T23:59';
/** A bound for the control: what the author wrote if it has the type's format, otherwise none. */
const bound = (value: unknown, shape: RegExp) => (typeof value === 'string' && shape.test(value) ? value : undefined);

/** Date and datetime-local use Base UI's Input like text does; the stored string is the control's own value. */
function DateInput({ type, ...p }: FieldEditProps<string | null> & { type: 'date' | 'datetime-local' }) {
  const shape = type === 'date' ? DATE_SHAPE : DATETIME_SHAPE;
  return (
    <Input
      id={p.id}
      type={type}
      className="bui-input"
      aria-required={p.required || undefined}
      min={bound(p.props.min, shape)}
      max={bound(p.props.max, shape) ?? (type === 'date' ? LATEST_DATE : LATEST_DATETIME)}
      value={typeof p.value === 'string' ? p.value : ''}
      onValueChange={(value) => p.onChange(value === '' ? null : value)}
      onBlur={p.onBlur}
    />
  );
}

const DateEdit = (p: FieldEditProps<string | null>) => <DateInput {...p} type="date" />;
const DatetimeEdit = (p: FieldEditProps<string | null>) => <DateInput {...p} type="datetime-local" />;

/**
 * Two plain inputs in a group. Base UI's Field binds one control, so these are
 * not bound to it: each carries the description and error ids from the wrapper
 * itself, and the field counts as left when focus leaves the group.
 */
function DateRangeEdit(p: FieldEditProps<DateRangeValue>) {
  const messages = useFormMessages();
  const stored = typeof p.value === 'object' && p.value !== null ? p.value : undefined;
  const text = (end: unknown) => (typeof end === 'string' ? end : '');
  const start = text(stored?.start);
  const end = text(stored?.end);
  const min = bound(p.props.min, DATE_SHAPE);
  const max = bound(p.props.max, DATE_SHAPE) ?? LATEST_DATE;
  const set = (part: 'start' | 'end', value: string) => p.onChange({ start: start || null, end: end || null, [part]: value === '' ? null : value });
  const part = (which: 'start' | 'end', label: string, value: string, lowest: string | undefined) => {
    const labelId = `${p.id}-${which}-label`;
    return (
      <label className="bui-date-range-part">
        <span id={labelId} className="bui-date-range-label">
          {label}
        </span>
        <input
          id={which === 'start' ? p.id : `${p.id}-end`}
          name={`${p.name}.${which}`}
          type="date"
          className="bui-input"
          aria-labelledby={labelId}
          aria-required={p.required || undefined}
          aria-invalid={p.invalid || undefined}
          aria-describedby={p.describedBy}
          disabled={p.disabled}
          min={lowest}
          max={max}
          value={value}
          onChange={(event) => set(which, event.target.value)}
        />
      </label>
    );
  };
  return (
    <div
      className="bui-date-range"
      role="group"
      aria-label={p.field.label ?? p.field.id}
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && p.onBlur()}
    >
      {part('start', messages.rangeStart, start, min)}
      {part('end', messages.rangeEnd, end, [start, min].filter((date) => date !== undefined && DATE_SHAPE.test(date)).sort().at(-1))}
    </div>
  );
}

function TextareaEdit(p: FieldEditProps<string>) {
  const rows = typeof p.props.rows === 'number' ? p.props.rows : undefined;
  return (
    <Field.Control
      id={p.id}
      className="bui-input bui-textarea"
      render={<textarea rows={rows} />}
      placeholder={p.field.placeholder}
      aria-required={p.required || undefined}
      value={typeof p.value === 'string' ? p.value : ''}
      onValueChange={(value) => p.onChange(value)}
      onBlur={p.onBlur}
    />
  );
}

const finiteOr = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);

/**
 * Base UI has no slider for an optional value, so this is a native range in its
 * `Input` (which links it to the field's label, description and error), with the
 * renderer's behaviour: "Not set" until the user acts, pointer-up and Home/End
 * count on an unset slider, and Clear returns to `null`.
 *
 * This repeats the logic of the built-in slider on purpose; see the open questions
 * in docs/form-library-design.md for when to share it as a hook instead.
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
  return (
    <div className="bui-slider" data-unset={value === null ? '' : undefined}>
      <Input
        ref={input}
        id={p.id}
        type="range"
        className="bui-slider-input"
        aria-required={p.required || undefined}
        aria-valuetext={readout}
        min={min}
        max={max}
        step={step}
        value={value ?? min}
        onValueChange={(text) => p.onChange(Number(text))}
        onPointerUp={(event) => value === null && p.onChange(Number(event.currentTarget.value))}
        onKeyDown={(event) => {
          if (value !== null) return;
          if (event.key === 'Home') p.onChange(min);
          else if (event.key === 'End') p.onChange(max);
        }}
        onBlur={p.onBlur}
      />
      <output className="bui-slider-value" htmlFor={p.id} role="none">
        {readout}
      </output>
      <Button
        className="bui-button bui-slider-clear"
        disabled={p.disabled || value === null}
        onClick={() => {
          p.onChange(null);
          input.current?.focus();
        }}
      >
        {messages.clear}
      </Button>
    </div>
  );
}

function NumberEdit(p: FieldEditProps<number | null>) {
  if (p.props.control === 'slider') return <SliderEdit {...p} />;
  return (
    <NumberField.Root
      id={p.id}
      className="bui-number"
      value={p.value ?? null}
      onValueChange={(value) => p.onChange(value)}
      min={p.field.validation?.min}
      max={p.field.validation?.max}
      step={typeof p.props.step === 'number' ? p.props.step : p.props.integer === true ? 1 : undefined}
      format={p.props.integer === true ? { maximumFractionDigits: 0 } : undefined}
    >
      <NumberField.Group className="bui-number-group">
        <NumberField.Decrement className="bui-number-button" aria-label="Decrease">
          −
        </NumberField.Decrement>
        <NumberField.Input className="bui-input bui-number-input" placeholder={p.field.placeholder} onBlur={p.onBlur} aria-required={p.required || undefined} />
        <NumberField.Increment className="bui-number-button" aria-label="Increase">
          +
        </NumberField.Increment>
      </NumberField.Group>
    </NumberField.Root>
  );
}

function CheckboxEdit(p: FieldEditProps<boolean>) {
  return (
    <Checkbox.Root
      id={p.id}
      className="bui-checkbox"
      checked={p.value === true}
      onCheckedChange={(checked) => p.onChange(checked)}
      onBlur={p.onBlur}
      aria-required={p.required || undefined}
    >
      <Checkbox.Indicator className="bui-checkbox-indicator">
        <CheckIcon />
      </Checkbox.Indicator>
    </Checkbox.Root>
  );
}

function SelectEdit(p: FieldEditProps<string | null>) {
  const options = getSelectOptions(p.props);
  const messages = useFormMessages();
  return (
    <Select.Root
      id={p.id}
      items={options}
      value={p.value ?? null}
      onValueChange={(value) => p.onChange(value)}
    >
      <Select.Trigger className="bui-input bui-select-trigger" onBlur={p.onBlur} aria-required={p.required || undefined}>
        <Select.Value className="bui-select-value" placeholder={p.field.placeholder ?? messages.selectPlaceholder} />
        <Select.Icon className="bui-select-icon">
          <ChevronIcon />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner className="bui-select-positioner" sideOffset={4} alignItemWithTrigger={false}>
          <Select.Popup className="bui-select-popup">
            <Select.List>
              {options.map((option) => {
                const enabled = isSelectOptionEnabled(option, p.form);
                return (
                  <Select.Item key={option.value} value={option.value} className="bui-select-item" disabled={!enabled}>
                    <Select.ItemIndicator className="bui-select-item-indicator">
                      <CheckIcon />
                    </Select.ItemIndicator>
                    <Select.ItemText>{enabled || !option.disabledMessage ? option.label : `${option.label} (${option.disabledMessage})`}</Select.ItemText>
                  </Select.Item>
                );
              })}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
      <path d="M3 8.5 6.5 12 13 4.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
      <path d="m4.5 6.5 3.5 3.5 3.5-3.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Built-in types with Base UI controls; core behavior (validation, toText) is unchanged. */
export const baseUiFieldTypes = [
  defineFieldType({ ...textField, Edit: TextEdit }),
  defineFieldType({ ...textareaField, Edit: TextareaEdit }),
  defineFieldType({ ...numberField, Edit: NumberEdit }),
  defineFieldType({ ...checkboxField, Edit: CheckboxEdit }),
  defineFieldType({ ...selectField, Edit: SelectEdit }),
  defineFieldType({ ...dateField, Edit: DateEdit }),
  defineFieldType({ ...datetimeField, Edit: DatetimeEdit }),
  defineFieldType({ ...dateRangeField, Edit: DateRangeEdit }),
];

export const baseUiRegistry = defaultRegistry.with(...baseUiFieldTypes);

/** Titled sections use Base UI's Fieldset (the legend is linked by aria-labelledby). */
function BaseUiSection({ section, title, description, columns, span, children }: SectionProps) {
  // `--bui-span` places the section in a section or step grid, `--lf-span` in the form body's grid (the library's own).
  // Both are reset on the body below, so the span never reaches the section's children.
  const spanStyle = { '--bui-span': span, '--lf-span': span } as CSSProperties;
  const body = (
    <div className="bui-section-body" style={{ '--bui-columns': columns } as CSSProperties}>
      {children}
    </div>
  );
  if (!title) {
    return (
      <div className="bui-section bui-section-plain" data-section={section.id} style={spanStyle}>
        {body}
      </div>
    );
  }
  return (
    <Fieldset.Root className="bui-section" data-section={section.id} style={spanStyle}>
      <Fieldset.Legend className="bui-section-title">{title}</Fieldset.Legend>
      {description && <p className="bui-section-description">{description}</p>}
      {body}
    </Fieldset.Root>
  );
}

/**
 * A repeating group as a section card. The form decides focus and
 * announcements; the adapter only has to put each ID it is given on the
 * matching element.
 */
function BaseUiRepeat({ repeat, title, description, error, invalid, ids, count, canAdd, onAdd, addLabel, children }: RepeatProps) {
  const describedBy = [description ? ids.description : undefined, error ? ids.error : undefined].filter(Boolean).join(' ');
  return (
    <Fieldset.Root
      className={title ? 'bui-section bui-repeat' : 'bui-section bui-section-plain bui-repeat'}
      data-repeat={repeat.id}
      data-invalid={invalid || undefined}
      aria-describedby={describedBy || undefined}
    >
      {title && <Fieldset.Legend className="bui-section-title">{title}</Fieldset.Legend>}
      {description && (
        <p id={ids.description} className="bui-section-description">
          {description}
        </p>
      )}
      {count > 0 && <div className="bui-repeat-items">{children}</div>}
      {error && (
        <p id={ids.error} className="bui-error">
          {error}
        </p>
      )}
      <Button type="button" id={ids.add} className="bui-button bui-button-outline" onClick={onAdd} disabled={!canAdd}>
        {addLabel}
      </Button>
    </Fieldset.Root>
  );
}

function BaseUiRepeatItem(p: RepeatItemProps) {
  const Heading = `h${Math.max(3, Math.min(p.headingLevel, 6))}` as 'h3' | 'h4' | 'h5' | 'h6';
  const action = (id: string, label: string, onClick: () => void, enabled: boolean) => (
    <Button type="button" id={id} className="bui-button bui-button-ghost" onClick={onClick} disabled={!enabled}>
      {label}
    </Button>
  );
  return (
    <div className="bui-repeat-item" role="group" aria-labelledby={p.ids.heading} data-index={p.index}>
      <div className="bui-repeat-item-header">
        <Heading id={p.ids.heading} className="bui-repeat-item-title" tabIndex={-1}>
          {p.heading}
        </Heading>
        <div className="bui-repeat-item-actions">
          {action(p.ids.moveUp, p.labels.moveUp, p.onMoveUp, p.canMoveUp)}
          {action(p.ids.moveDown, p.labels.moveDown, p.onMoveDown, p.canMoveDown)}
          {action(p.ids.remove, p.labels.remove, p.onRemove, p.canRemove)}
        </div>
      </div>
      <div className="bui-section-body" style={{ '--bui-columns': p.columns } as CSSProperties}>
        {p.children}
      </div>
    </div>
  );
}

export const baseUiComponents: Partial<FormComponents> = {
  FieldWrapper: BaseUiFieldWrapper,
  SubmitButton: BaseUiSubmitButton,
  Section: BaseUiSection,
  Repeat: BaseUiRepeat,
  RepeatItem: BaseUiRepeatItem,
};
