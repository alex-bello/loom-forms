import { createFieldRegistry, defaultFieldTypes, Form, type FormDef, type FormValues } from '@loom-forms/react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createPersonField, type Person } from './remoteSearch';

const PEOPLE: Person[] = [
  { id: 'u1', name: 'Alice Ng' },
  { id: 'u2', name: 'Alan Li' },
  { id: 'u3', name: 'Bo Chen' },
];
const form: FormDef = { id: 'f', version: 1, fields: [{ id: 'owner', type: 'acme:person', label: 'Owner', required: true }] };

function setup(search = vi.fn(async (query: string) => PEOPLE.filter((person) => person.name.toLowerCase().includes(query.toLowerCase())))) {
  const user = userEvent.setup();
  const submitted: FormValues[] = [];
  const registry = createFieldRegistry([...defaultFieldTypes, createPersonField(search)]);
  render(<Form definition={form} registry={registry} onSubmit={(values) => void submitted.push(values)} />);
  return { user, search, submitted, input: screen.getByRole('combobox', { name: /owner/i }) };
}

describe('the remote-search recipe', () => {
  it('searches once typing pauses, announces the count and picks with the keyboard', async () => {
    const { user, search, submitted, input } = setup();
    await user.type(input, 'al');
    expect(await screen.findByRole('listbox', { name: 'People' })).toBeVisible();
    expect(search).toHaveBeenCalledTimes(1);
    expect(search.mock.calls[0]![0]).toBe('al');
    expect(screen.getByRole('status')).toHaveTextContent('2 people found');
    expect(screen.getAllByRole('option')).toHaveLength(2);
    await user.keyboard('{ArrowDown}{Enter}');
    expect(screen.getByText(/Selected: Alan Li/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /submit/i }));
    expect(submitted).toEqual([{ owner: { id: 'u2', name: 'Alan Li' } }]);
  });

  it('picks with the mouse, and Escape closes the list', async () => {
    const { user, input } = setup();
    await user.type(input, 'bo');
    await user.click(await screen.findByRole('option', { name: 'Bo Chen' }));
    expect(screen.getByText(/Selected: Bo Chen/)).toBeInTheDocument();
    await user.type(input, 'al');
    await screen.findByRole('listbox');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('says when nothing matches', async () => {
    const { user, input } = setup();
    await user.type(input, 'zzz');
    expect(await screen.findByText('No people found')).toBeInTheDocument();
    expect(screen.queryByRole('option')).toBeNull();
  });

  it('shows an error with Try again, and recovers', async () => {
    const search = vi.fn<(query: string) => Promise<Person[]>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(PEOPLE);
    const { user, input } = setup(search);
    await user.type(input, 'a');
    expect(await screen.findByText('The search failed.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('3 people found')).toBeInTheDocument();
  });

  it('closes the list on blur and announces the pick', async () => {
    const { user, input } = setup();
    await user.type(input, 'al');
    await screen.findByRole('listbox');
    await user.tab();
    expect(screen.queryByRole('listbox')).toBeNull();
    await user.click(input);
    await user.clear(input);
    await user.type(input, 'bo');
    await user.click(await screen.findByRole('option', { name: 'Bo Chen' }));
    expect(screen.getByRole('status')).toHaveTextContent('Bo Chen selected');
  });

  it('does not offer stale options while a newer search is loading', async () => {
    let release: (people: Person[]) => void = () => {};
    const search = vi.fn(async (query: string) => (query === 'al' ? PEOPLE.slice(0, 2) : new Promise<Person[]>((resolve) => (release = resolve))));
    const { user, input } = setup(search);
    await user.type(input, 'al');
    await screen.findByRole('listbox');
    await user.type(input, 'x');
    expect(screen.queryByRole('listbox')).toBeNull();
    await user.keyboard('{Enter}');
    expect(screen.queryByText(/Selected:/)).toBeNull();
    await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
    release([]);
    expect(await screen.findByText('No people found')).toBeInTheDocument();
  });

  it('keeps required failing until someone is chosen', async () => {
    const { user, submitted } = setup();
    await user.click(screen.getByRole('button', { name: /submit/i }));
    expect(submitted).toEqual([]);
    expect(await screen.findByText('This field is required')).toBeInTheDocument();
  });
});
