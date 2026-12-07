import type { FieldDef } from '@loom-forms/core';
import type { AnyFieldType } from '@loom-forms/react';
import { useId, type ComponentType } from 'react';
import { useBuilderMessages, type BuilderMessages } from './messages';

/** Props of a field type's custom property editor. */
export interface PropsEditorProps {
  field: FieldDef;
  fieldType: AnyFieldType | undefined;
  /** The type's `defaultProps` overlaid with the field's `props`. */
  props: Record<string, unknown>;
  /**
   * Replaces the field's props. Values equal to the type's defaults are
   * removed before they are stored, so pass the full resolved object.
   */
  onChange(props: Record<string, unknown>): void;
}

/** Builder-only options for one field type, keyed by `type` in `<FormBuilder extensions>`. */
export interface BuilderExtension {
  /** Replaces the property form generated from `propsSchema`. */
  PropsEditor?: ComponentType<PropsEditorProps>;
  /**
   * Props a new field of this type starts with (for example one option for a
   * select). A function receives the builder's catalog, for props that hold text.
   */
  initialProps?: Record<string, unknown> | ((messages: BuilderMessages) => Record<string, unknown>);
}

export type BuilderExtensions = Readonly<Record<string, BuilderExtension>>;

/** An option as the editor shows it; keys it has no control for (`enabledIf`, `disabledMessage`) are carried along untouched. */
interface Option {
  value: string;
  label: string;
  [other: string]: unknown;
}

function readOptions(props: Record<string, unknown>): Option[] {
  const options = props.options;
  if (!Array.isArray(options)) return [];
  return options.map((option) => ({
    ...(typeof option === 'object' && option !== null && !Array.isArray(option) ? option : {}),
    value: typeof option?.value === 'string' ? option.value : String(option?.value ?? ''),
    label: typeof option?.label === 'string' ? option.label : String(option?.label ?? ''),
  }));
}

/** The built-in select's property editor: a list of options with value and label. */
export function SelectOptionsEditor({ field, props, onChange }: PropsEditorProps) {
  const id = useId();
  const messages = useBuilderMessages();
  const options = readOptions(props);
  const update = (next: Option[]) => onChange({ ...props, options: next });
  const set = (index: number, patch: Partial<Option>) => update(options.map((option, i) => (i === index ? { ...option, ...patch } : option)));
  const move = (index: number, by: number) => {
    const next = [...options];
    const [moved] = next.splice(index, 1);
    next.splice(index + by, 0, moved!);
    update(next);
  };
  const add = () => {
    const used = new Set(options.map((option) => option.value));
    let n = options.length + 1;
    while (used.has(`option${n}`)) n += 1;
    update([...options, { value: `option${n}`, label: messages.newOption(n) }]);
  };

  return (
    <fieldset className="lf-builder-options">
      <legend>{messages.options}</legend>
      {options.length === 0 && <p className="lf-builder-hint">{messages.optionsEmpty}</p>}
      <ol>
        {options.map((option, index) => {
          const name = option.label || option.value || messages.optionFallback(index + 1);
          return (
            <li key={index}>
              <label htmlFor={`${id}-${index}-label`}>{messages.optionLabel}</label>
              <input id={`${id}-${index}-label`} value={option.label} onChange={(event) => set(index, { label: event.target.value })} />
              <label htmlFor={`${id}-${index}-value`}>{messages.optionValue}</label>
              <input id={`${id}-${index}-value`} value={option.value} onChange={(event) => set(index, { value: event.target.value })} />
              <span className="lf-builder-row-actions">
                <button type="button" aria-label={messages.moveOptionUp(name)} disabled={index === 0} onClick={() => move(index, -1)}>
                  ↑
                </button>
                <button type="button" aria-label={messages.moveOptionDown(name)} disabled={index === options.length - 1} onClick={() => move(index, 1)}>
                  ↓
                </button>
                <button type="button" aria-label={messages.removeOption(name)} onClick={() => update(options.filter((_, i) => i !== index))}>
                  ✕
                </button>
              </span>
            </li>
          );
        })}
      </ol>
      <button type="button" onClick={add} aria-label={messages.addOptionTo(field.label ?? field.id)}>
        {messages.addOption}
      </button>
    </fieldset>
  );
}

/** Extensions for the built-in types; `<FormBuilder extensions>` is merged over these. */
export const defaultExtensions: BuilderExtensions = {
  select: {
    PropsEditor: SelectOptionsEditor,
    initialProps: (messages) => ({ options: [{ value: 'option1', label: messages.newOption(1) }] }),
  },
};
