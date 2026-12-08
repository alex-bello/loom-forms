import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { SearchableOption } from '../shared/searchableSelect';

export interface ComboboxProps {
  /** On the input, so the field's label (`htmlFor`) names the combobox and a failed submit focuses it. */
  id: string;
  name?: string;
  options: readonly SearchableOption[];
  /** The chosen option's `value`, or null. */
  value: string | null;
  onChange(value: string | null): void;
  onBlur?(): void;
  placeholder?: string;
  describedBy?: string;
  invalid?: boolean;
  required?: boolean;
  disabled?: boolean;
}

/** Options whose label contains `query`, ignoring case and surrounding spaces. An empty query keeps all. */
export function filterOptions(options: readonly SearchableOption[], query: string): SearchableOption[] {
  const needle = query.trim().toLocaleLowerCase();
  return needle === '' ? [...options] : options.filter((option) => option.label.toLocaleLowerCase().includes(needle));
}

/**
 * A select you can type into, after the ARIA 1.2 combobox pattern with a
 * list popup: the input has `role="combobox"` and keeps DOM focus, the
 * options are a `listbox` it controls, and the highlighted option is named by
 * `aria-activedescendant`, so a screen reader follows the highlight while the
 * caret stays in the input.
 *
 * Keys: Down/Up open the list and move the highlight (wrapping); Home/End
 * jump to the first/last option while the list is open; Enter chooses the
 * highlighted option (and only then is it kept from submitting the form);
 * Escape closes the list and puts back the chosen label. Typing filters, and
 * emptying the box clears the choice. Text that matches nothing is never
 * stored: leaving the box puts back the last chosen label.
 */
export function Combobox({ id, name, options, value, onChange, onBlur, placeholder, describedBy, invalid, required, disabled }: ComboboxProps) {
  const listId = useId();
  const optionId = (index: number) => `${listId}-option-${index}`;
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  // What the person has typed since the last choice; null shows the chosen label instead.
  const [typed, setTyped] = useState<string | null>(null);
  const [active, setActive] = useState(0);

  const chosen = options.find((option) => option.value === value);
  const text = typed ?? chosen?.label ?? '';
  const matches = useMemo(() => filterOptions(options, typed ?? ''), [options, typed]);
  const listed = open && matches.length > 0;
  const activeIndex = Math.min(active, Math.max(matches.length - 1, 0));

  function show(index: number) {
    setActive(index);
    // jsdom has no layout, so `scrollIntoView` may be missing.
    list.current?.children[index]?.scrollIntoView?.({ block: 'nearest' });
  }
  function openAt(index: number) {
    setOpen(true);
    show(index);
  }
  function choose(option: SearchableOption) {
    onChange(option.value);
    setTyped(null);
    setOpen(false);
  }
  function close() {
    setOpen(false);
    setTyped(null);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    const last = matches.length - 1;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        if (!open) openAt(Math.max(matches.findIndex((option) => option.value === value), 0));
        else show(activeIndex >= last ? 0 : activeIndex + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        if (!open) openAt(Math.max(matches.findIndex((option) => option.value === value), 0));
        else show(activeIndex <= 0 ? last : activeIndex - 1);
        break;
      case 'Home':
      case 'End':
        // Only while the list is open; otherwise they move the caret in the text, as in any input.
        if (listed) {
          event.preventDefault();
          show(event.key === 'Home' ? 0 : last);
        }
        break;
      case 'Enter':
        // Enter submits the form when no list is open; with one open it chooses.
        if (listed && matches[activeIndex]) {
          event.preventDefault();
          choose(matches[activeIndex]);
        } else if (open) event.preventDefault();
        break;
      case 'Escape':
        if (open) {
          event.preventDefault();
          close();
        }
        break;
    }
  }

  return (
    <div className="combobox">
      <input
        id={id}
        name={name}
        type="text"
        role="combobox"
        className="lf-input"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={listed}
        aria-controls={listId}
        aria-activedescendant={listed ? optionId(activeIndex) : undefined}
        aria-required={required || undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        placeholder={placeholder}
        disabled={disabled}
        value={text}
        onChange={(event) => {
          const next = event.target.value;
          setTyped(next);
          setOpen(true);
          setActive(0);
          // An emptied box means "nothing chosen".
          if (next === '' && value !== null) onChange(null);
        }}
        onClick={() => !open && !disabled && setOpen(true)}
        onKeyDown={onKeyDown}
        onBlur={() => {
          close();
          onBlur?.();
        }}
      />
      {/* Always rendered, so `aria-controls` never points at nothing; hidden while there is nothing to list. */}
      <ul
        ref={list}
        id={listId}
        role="listbox"
        aria-label={placeholder ?? 'Options'}
        className="combobox-list"
        hidden={!listed}
      >
        {listed &&
          matches.map((option, index) => (
            <li
              key={option.value}
              id={optionId(index)}
              role="option"
              aria-selected={option.value === value}
              data-active={index === activeIndex || undefined}
              className="combobox-option"
              // Keep focus in the input: a click on the list must not blur it first.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(option)}
              onMouseMove={() => index !== activeIndex && setActive(index)}
            >
              {option.label}
            </li>
          ))}
      </ul>
      {open && matches.length === 0 && <p className="combobox-empty">No matches</p>}
      {/* Announces the count as the list changes. The region exists before its text does, so the change is read. */}
      <div role="status" className="visually-hidden">
        {open ? (matches.length === 0 ? 'No results' : `${matches.length} ${matches.length === 1 ? 'result' : 'results'} available`) : ''}
      </div>
    </div>
  );
}
