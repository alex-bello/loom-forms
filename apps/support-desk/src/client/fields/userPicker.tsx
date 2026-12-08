import { defineFieldType, useAsyncSearch, type FieldEditProps } from '@loom-forms/react';
import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { isUserId, userPickerCore, type User } from '../../shared/userPicker';
import { useApi } from '../context';

/**
 * The user-picker field type for the browser: the shared core rules plus a
 * remote-search combobox to edit it and the user's name to show it. Registered
 * in client/registry.ts. What is stored is the user's id; the name is only
 * looked up (`GET /api/users/:id`) to show it.
 */
export const userPickerField = defineFieldType<number | null>({
  ...userPickerCore,
  Edit: UserPickerEdit,
  Display: ({ value }) => (isUserId(value) ? <UserName id={value} /> : null),
});

/** What is known about the chosen id: still looking, the name, `missing` (no such user any more) or `failed` (could not ask). */
type Resolved = { id: number; name: string } | { id: number; state: 'loading' | 'missing' | 'failed' };

/** The name for a user id, looked up once per id. A name already known (just picked) is passed in `known` to save the request. */
function useUserName(id: number | null, known?: User): string | undefined {
  const { getUser } = useApi();
  const [resolved, setResolved] = useState<Resolved>();
  useEffect(() => {
    if (id === null) return;
    if (known?.id === id) {
      setResolved({ id, name: known.name });
      return;
    }
    const controller = new AbortController();
    setResolved({ id, state: 'loading' });
    getUser(id, controller.signal).then(
      (user) => !controller.signal.aborted && setResolved(user ? { id, name: user.name } : { id, state: 'missing' }),
      () => !controller.signal.aborted && setResolved({ id, state: 'failed' }),
    );
    return () => controller.abort();
    // `getUser` is the api's, stable for the page; `known` only short-cuts the request for the id it names.
  }, [id, known?.id, known?.name]);
  if (id === null || resolved?.id !== id) return id === null ? undefined : 'Loading…';
  if ('name' in resolved) return resolved.name;
  return resolved.state === 'loading' ? 'Loading…' : resolved.state === 'missing' ? `Unknown user (${id})` : `User #${id}`;
}

function UserName({ id }: { id: number }) {
  return <>{useUserName(id)}</>;
}

/**
 * A combobox after the ARIA 1.2 list pattern (the same markup and keys as
 * client/Combobox.tsx), whose options come from the server: `useAsyncSearch`
 * sends one request after typing pauses, drops out-of-order replies and keeps
 * the last results when a request fails. A failed search never touches the
 * chosen user. Emptying the box clears the choice; leaving it with other text
 * puts the chosen name back.
 */
function UserPickerEdit({ id, name, value, onChange, onBlur, describedBy, invalid, required, disabled }: FieldEditProps<number | null>) {
  const { searchUsers } = useApi();
  const { setQuery, results, status, retry } = useAsyncSearch<User>((query, { signal }) => searchUsers(query, signal));
  const listId = useId();
  const optionId = (index: number) => `${listId}-option-${index}`;
  const userId = isUserId(value) ? value : null;
  const [picked, setPicked] = useState<User>();
  const chosenName = useUserName(userId, picked);
  // What has been typed since the last choice; null shows the chosen name.
  const [typed, setTyped] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  // Never list results for text that has changed since they were asked for.
  const listed = open && typed !== null && status === 'ready' && results.length > 0;
  const activeIndex = Math.min(active, Math.max(results.length - 1, 0));

  function choose(user: User) {
    setPicked(user);
    onChange(user.id);
    stop();
  }
  /** Closes the list and puts the chosen name back in the box. */
  function stop() {
    setOpen(false);
    setTyped(null);
    setQuery('');
  }
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    const last = results.length - 1;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        if (!listed) break;
        event.preventDefault();
        setActive(event.key === 'ArrowDown' ? (activeIndex >= last ? 0 : activeIndex + 1) : activeIndex <= 0 ? last : activeIndex - 1);
        break;
      case 'Enter':
        // Enter submits the form unless the list is open, when it chooses.
        if (listed && results[activeIndex]) {
          event.preventDefault();
          choose(results[activeIndex]);
        } else if (open) event.preventDefault();
        break;
      case 'Escape':
        if (open) {
          event.preventDefault();
          stop();
        }
        break;
    }
  }

  const searching = typed !== null && typed.trim() !== '';
  const message = !open || !searching
    ? ''
    : status === 'loading'
      ? 'Searching…'
      : status === 'error'
        ? 'The search failed. Your chosen user is unchanged.'
        : status === 'ready'
          ? results.length === 0
            ? 'No results'
            : `${results.length} ${results.length === 1 ? 'result' : 'results'} available`
          : '';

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
        disabled={disabled}
        value={typed ?? chosenName ?? ''}
        onChange={(event) => {
          const next = event.target.value;
          setTyped(next);
          setOpen(true);
          setActive(0);
          setQuery(next);
          // An emptied box means "nobody chosen".
          if (next === '' && userId !== null) onChange(null);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          stop();
          onBlur();
        }}
      />
      {/* Always rendered, so `aria-controls` never points at nothing; hidden while there is nothing to list. */}
      <ul id={listId} role="listbox" aria-label="Users" className="combobox-list" hidden={!listed}>
        {listed &&
          results.map((user, index) => (
            <li
              key={user.id}
              id={optionId(index)}
              role="option"
              aria-selected={user.id === userId}
              data-active={index === activeIndex || undefined}
              className="combobox-option"
              // Keep focus in the input: a click on the list must not blur it first.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(user)}
              onMouseMove={() => index !== activeIndex && setActive(index)}
            >
              {user.name}
            </li>
          ))}
      </ul>
      {open && searching && status === 'ready' && results.length === 0 && <p className="combobox-empty">No users found</p>}
      {open && searching && status === 'loading' && <p className="combobox-empty">Searching…</p>}
      {open && searching && status === 'error' && (
        <p className="combobox-empty">
          The search failed.{' '}
          <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={retry}>
            Try again
          </button>
        </p>
      )}
      {/* Announces the state as it changes. The region exists before its text does, so the change is read. */}
      <div role="status" className="visually-hidden">
        {message}
      </div>
    </div>
  );
}
