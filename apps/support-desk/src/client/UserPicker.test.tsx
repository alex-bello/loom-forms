import { Form, LoomFormsProvider, type FormDef } from '@loom-forms/react';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from '../shared/userPicker';
import { axeViolations } from '../test/axe';
import type { Api } from './api';
import { ApiError } from './api';
import { ApiProvider } from './context';
import { clientRegistry } from './registry';

const USERS: User[] = [
  { id: 1, name: 'Priya Raman' },
  { id: 2, name: 'Sam Okafor' },
  { id: 3, name: 'Priyanka Shah' },
];

interface Search {
  query: string;
  signal: AbortSignal;
  resolve(users: User[]): void;
  reject(error: unknown): void;
}

/** An api whose searches the test settles by hand, and whose `getUser` answers from `USERS` (or `missing`). */
function fakeApi({ missing = [] as number[] } = {}) {
  const searches: Search[] = [];
  const getUser = vi.fn(async (id: number) => (missing.includes(id) ? undefined : USERS.find((user) => user.id === id)));
  const api = {
    searchUsers: (query: string, signal?: AbortSignal) =>
      new Promise<User[]>((resolve, reject) => {
        searches.push({ query, signal: signal!, resolve, reject });
      }),
    getUser,
  } as unknown as Api;
  return { api, searches, getUser };
}

const definition: FormDef = {
  id: 'review',
  version: 1,
  fields: [{ id: 'approvedBy', type: 'user-picker', label: 'Approved by', required: true }],
};

function setup(options: { initial?: number | null; missing?: number[] } = {}) {
  const fake = fakeApi(options);
  const onSubmit = vi.fn();
  const view = render(
    <ApiProvider api={fake.api}>
      <LoomFormsProvider registry={clientRegistry}>
        <main>
          <Form definition={definition} initialValues={options.initial === undefined ? {} : { approvedBy: options.initial }} onSubmit={onSubmit} />
        </main>
      </LoomFormsProvider>
    </ApiProvider>,
  );
  const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
  return { ...fake, onSubmit, user, ...view, box: () => screen.getByRole('combobox', { name: /Approved by/ }) };
}

/** axe schedules its own timers, so it runs on real ones; nothing in these tests is waiting on a fake timer when it is called. */
async function axe() {
  vi.useRealTimers();
  try {
    return await axeViolations();
  } finally {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  }
}
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const optionNames = () => screen.queryAllByRole('option').map((option) => option.textContent);

describe('the user picker', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  it('is a labelled combobox that controls a listbox, closed and request-free until used', async () => {
    const { box, searches } = setup();
    expect(box()).toHaveAttribute('aria-expanded', 'false');
    expect(box()).toHaveAttribute('aria-autocomplete', 'list');
    expect(box()).toHaveAttribute('aria-required', 'true');
    expect(box()).toHaveAttribute('aria-controls');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(searches).toHaveLength(0);
    expect(await axe()).toEqual([]);
  });

  it('sends one request after typing stops, lists the matches and announces how many', async () => {
    const { user, box, searches } = setup();
    await user.type(box(), 'pri');
    expect(searches).toHaveLength(0); // the keystrokes are still inside the 300 ms
    await wait(200); // well short of the 300 ms (the clock also drifts a little in real time)
    expect(searches).toHaveLength(0);
    expect(screen.getByRole('status')).toHaveTextContent('Searching…');
    await wait(150);
    expect(searches.map((search) => search.query)).toEqual(['pri']);

    await act(async () => searches[0]!.resolve([USERS[0]!, USERS[2]!]));
    expect(optionNames()).toEqual(['Priya Raman', 'Priyanka Shah']);
    expect(box()).toHaveAttribute('aria-expanded', 'true');
    expect(box()).toHaveAttribute('aria-activedescendant', screen.getAllByRole('option')[0]!.id);
    expect(screen.getByRole('status')).toHaveTextContent('2 results available');
    expect(await axe()).toEqual([]);
  });

  it('chooses with the mouse, shows the name, and submits the id', async () => {
    const { user, box, searches, onSubmit } = setup();
    await user.type(box(), 'sam');
    await wait(300);
    await act(async () => searches[0]!.resolve([USERS[1]!]));
    await user.click(screen.getByRole('option', { name: 'Sam Okafor' }));
    expect(box()).toHaveValue('Sam Okafor');
    expect(box()).toHaveAttribute('aria-expanded', 'false');
    await user.click(screen.getByRole('button', { name: /Submit/ }));
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(onSubmit.mock.calls[0]![0]).toEqual({ approvedBy: 2 });
  });

  it('chooses with the keyboard: Down moves, Enter chooses without submitting, Escape puts the name back', async () => {
    const { user, box, searches, onSubmit } = setup({ initial: 1 });
    await wait(0);
    expect(box()).toHaveValue('Priya Raman');
    await user.clear(box());
    await user.type(box(), 'sa');
    await wait(300);
    await act(async () => searches.at(-1)!.resolve([USERS[1]!, USERS[2]!]));
    await user.keyboard('{ArrowDown}{Enter}');
    expect(box()).toHaveValue('Priyanka Shah');
    expect(onSubmit).not.toHaveBeenCalled();

    await user.type(box(), 'x');
    await user.keyboard('{Escape}');
    expect(box()).toHaveValue('Priyanka Shah');
  });

  it('says when nothing matches', async () => {
    const { user, box, searches } = setup();
    await user.type(box(), 'zzz');
    await wait(300);
    await act(async () => searches[0]!.resolve([]));
    expect(screen.getByText('No users found')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('No results');
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
    expect(await axe()).toEqual([]);
  });

  it('keeps the chosen user when a search fails, and searches again on Try again', async () => {
    const { user, box, searches } = setup({ initial: 2 });
    await wait(0);
    expect(box()).toHaveValue('Sam Okafor');
    await user.type(box(), 'x');
    await wait(300);
    await act(async () => searches[0]!.reject(new ApiError(500, 'internal', 'Something went wrong on the server')));
    expect(screen.getByRole('status')).toHaveTextContent('The search failed. Your chosen user is unchanged.');
    expect(screen.queryByText(/went wrong on the server/)).not.toBeInTheDocument(); // server text is not shown
    expect(await axe()).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(searches).toHaveLength(2);
    await act(async () => searches[1]!.resolve([USERS[0]!]));
    expect(optionNames()).toEqual(['Priya Raman']);

    // Leaving the box puts the chosen name back: the failed search changed nothing.
    await user.tab();
    expect(box()).toHaveValue('Sam Okafor');
  });

  it('ignores a reply that arrives after a newer one', async () => {
    const { user, box, searches } = setup();
    await user.type(box(), 'pri');
    await wait(300);
    await user.type(box(), 'y');
    await wait(300);
    expect(searches.map((search) => search.query)).toEqual(['pri', 'priy']);
    expect(searches[0]!.signal.aborted).toBe(true);

    await act(async () => searches[1]!.resolve([USERS[0]!]));
    await act(async () => searches[0]!.resolve(USERS)); // the older reply, late
    expect(optionNames()).toEqual(['Priya Raman']);
    expect(screen.getByRole('status')).toHaveTextContent('1 result available');
  });

  it('clears the choice when the box is emptied, and then refuses the required field', async () => {
    const { user, box, onSubmit } = setup({ initial: 1 });
    await wait(0);
    await user.clear(box());
    await user.click(screen.getByRole('button', { name: /Submit/ }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(box()).toBeInvalid();
    expect(box()).toHaveFocus();
  });

  it('shows "Unknown user (id)" for a user that no longer exists, and keeps the id', async () => {
    const { box, onSubmit, user } = setup({ initial: 7, missing: [7] });
    await wait(0);
    expect(box()).toHaveValue('Unknown user (7)');
    await user.click(screen.getByRole('button', { name: /Submit/ }));
    expect(onSubmit.mock.calls[0]![0]).toEqual({ approvedBy: 7 });
  });

  it('shows the name in display mode, and Unknown user (id) when it is gone', async () => {
    const { api } = fakeApi({ missing: [9] });
    render(
      <ApiProvider api={api}>
        <LoomFormsProvider registry={clientRegistry}>
          <Form mode="display" definition={definition} values={{ approvedBy: 1 }} />
          <Form mode="display" definition={{ ...definition, id: 'other' }} values={{ approvedBy: 9 }} />
        </LoomFormsProvider>
      </ApiProvider>,
    );
    await wait(0);
    expect(screen.getByText('Priya Raman')).toBeInTheDocument();
    expect(screen.getByText('Unknown user (9)')).toBeInTheDocument();
    expect(within(document.body).queryByText('Loading…')).not.toBeInTheDocument();
  });
});
