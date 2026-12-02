import {
  checkboxFieldType,
  getSelectOptions,
  numberFieldType,
  selectFieldType,
  textareaFieldType,
  textFieldType,
} from '@loom-forms/core';
import { useState } from 'react';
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
function NumberEdit(p: FieldEditProps<number | null>) {
  const [draft, setDraft] = useState(() => (p.value == null ? '' : String(p.value)));
  const [lastValue, setLastValue] = useState(p.value);
  if (p.value !== lastValue) {
    setLastValue(p.value);
    if (parseNumber(draft) !== p.value) setDraft(p.value == null ? '' : String(p.value));
  }
  const step = typeof p.props.step === 'number' ? p.props.step : undefined;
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
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

export const textField = defineFieldType({ ...textFieldType, Edit: TextEdit });
export const textareaField = defineFieldType({ ...textareaFieldType, Edit: TextareaEdit });
export const numberField = defineFieldType({ ...numberFieldType, Edit: NumberEdit });
export const checkboxField = defineFieldType({ ...checkboxFieldType, Edit: CheckboxEdit, labelPlacement: 'after' });
export const selectField = defineFieldType({ ...selectFieldType, Edit: SelectEdit });

/** The built-in field types with unstyled native controls. */
export const defaultFieldTypes: readonly AnyFieldType[] = [textField, textareaField, numberField, checkboxField, selectField];

/** Registry used by `<Form>` when neither a prop nor a provider supplies one. */
export const defaultRegistry = createFieldRegistry(defaultFieldTypes);
