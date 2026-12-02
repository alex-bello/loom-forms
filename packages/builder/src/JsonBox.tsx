import { useId, useState } from 'react';
import { useBuilderMessages } from './messages';

export interface JsonBoxProps {
  label: string;
  /** The current value; `undefined` shows an empty box. */
  value: unknown;
  /**
   * Called with the parsed value when the text is valid JSON that `validate`
   * accepts, and with `undefined` when the box is emptied. Invalid text is
   * never applied: its error is shown instead.
   */
  onChange(value: unknown): void;
  /** Problems with a parsed value, as messages; empty or `undefined` if it is acceptable. */
  validate?(value: unknown): string[] | undefined;
  description?: string;
  rows?: number;
}

const format = (value: unknown) => (value === undefined ? '' : JSON.stringify(value, null, 2));

/**
 * A textarea for a JSON value. It keeps the author's text while they type
 * and applies it only when it parses and validates. Mount it with a `key`
 * that changes when the value changes from elsewhere.
 */
export function JsonBox({ label, value, onChange, validate, description, rows = 4 }: JsonBoxProps) {
  const id = useId();
  const messages = useBuilderMessages();
  const [text, setText] = useState(() => format(value));
  const [errors, setErrors] = useState<string[]>([]);

  const handleChange = (next: string) => {
    setText(next);
    if (next.trim() === '') {
      setErrors([]);
      onChange(undefined);
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(next);
    } catch (error) {
      setErrors([messages.notValidJson(error instanceof Error ? error.message : String(error))]);
      return;
    }
    const problems = validate?.(parsed) ?? [];
    setErrors(problems);
    if (problems.length === 0) onChange(parsed);
  };

  const describedBy = [description ? `${id}-description` : '', errors.length > 0 ? `${id}-errors` : ''].filter(Boolean).join(' ');
  return (
    <div className="lf-builder-json-box">
      <label htmlFor={id}>{label}</label>
      {description && (
        <p id={`${id}-description`} className="lf-builder-hint">
          {description}
        </p>
      )}
      <textarea
        id={id}
        rows={rows}
        spellCheck={false}
        value={text}
        aria-invalid={errors.length > 0 || undefined}
        aria-describedby={describedBy || undefined}
        onChange={(event) => handleChange(event.target.value)}
      />
      {/* The alert wraps the list: a role on the <ul> itself would replace its list semantics. */}
      {errors.length > 0 && (
        <div id={`${id}-errors`} role="alert">
          <ul className="lf-builder-errors">
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
