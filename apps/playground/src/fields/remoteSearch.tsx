import { defineFieldType, useAsyncSearch, type AsyncSearch } from '@loom-forms/react';
import { useId, useState } from 'react';

/*
 * The remote-search recipe in docs/custom-field-types.md: a combobox over
 * `useAsyncSearch`. The guide quotes this file, and a test checks the quotes.
 */

export interface Person {
  id: string;
  name: string;
}

const isPerson = (value: unknown): value is Person =>
  typeof value === 'object' && value !== null && typeof (value as Person).id === 'string' && typeof (value as Person).name === 'string';

export function createPersonField(search: AsyncSearch<Person>) {
  return defineFieldType<Person | null>({
    type: 'acme:person',
    label: 'Person',
    emptyValue: null,
    isEmpty: (value) => !isPerson(value),
    toText: (value) => (isPerson(value) ? value.name : ''),
    Edit: ({ id, value, onChange, onBlur, disabled, describedBy, invalid, required }) => {
      const { query, setQuery, results, status, retry } = useAsyncSearch(search);
      const [open, setOpen] = useState(false);
      const [active, setActive] = useState(0);
      const [picked, setPicked] = useState('');
      const listId = useId();
      const optionId = (index: number) => `${listId}-${index}`;
      // Never offer options for text the user has already changed, and keep `active` inside the list.
      const showList = open && results.length > 0 && status !== 'loading';
      const activeIndex = Math.min(active, results.length - 1);

      const choose = (person: Person) => {
        onChange(person);
        setPicked(person.name);
        setQuery('');
        setOpen(false);
      };
      const onKeyDown = (event: React.KeyboardEvent) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          setOpen(true);
          const step = event.key === 'ArrowDown' ? 1 : -1;
          setActive((current) => (Math.min(current, results.length - 1) + step + results.length) % Math.max(results.length, 1));
        } else if (event.key === 'Enter' && showList && results[activeIndex]) {
          event.preventDefault(); // choose an option, don't submit the form
          choose(results[activeIndex]);
        } else if (event.key === 'Escape') setOpen(false);
      };

      // Announced politely, and shown: what the user would otherwise have to see in the list.
      const message =
        picked && status === 'idle'
          ? `${picked} selected`
          : status === 'loading'
            ? 'Searching…'
            : status === 'error'
              ? 'The search failed.'
              : status === 'ready' && results.length === 0
                ? 'No people found'
                : status === 'ready'
                  ? `${results.length} ${results.length === 1 ? 'person' : 'people'} found`
                  : '';

      return (
        <div className="person-search">
          {isPerson(value) && (
            <p>
              Selected: {value.name}{' '}
              <button type="button" disabled={disabled} onClick={() => onChange(null)}>
                Clear
              </button>
            </p>
          )}
          <input
            id={id}
            role="combobox"
            aria-expanded={showList}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={showList ? optionId(activeIndex) : undefined}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            aria-required={required || undefined}
            autoComplete="off"
            disabled={disabled}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPicked('');
              setActive(0);
              setOpen(true);
            }}
            onKeyDown={onKeyDown}
            onBlur={() => {
              setOpen(false);
              onBlur();
            }}
          />
          <ul id={listId} role="listbox" aria-label="People" hidden={!showList}>
            {results.map((person, index) => (
              <li
                key={person.id}
                id={optionId(index)}
                role="option"
                aria-selected={index === activeIndex}
                onMouseDown={(event) => event.preventDefault()} // keep focus in the input
                onClick={() => choose(person)}
              >
                {person.name}
              </li>
            ))}
          </ul>
          <div role="status">{message}</div>
          {status === 'error' && (
            <button type="button" onClick={retry}>
              Try again
            </button>
          )}
        </div>
      );
    },
  });
}
