import { createHttpStore, type FormDef } from '@loom-forms/react';
import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { SupportDesk } from '../server/app';
import { ROLE_HEADER } from '../shared/roles';
import { axeViolations } from '../test/axe';
import { createTestDesk, fetchFor, send } from '../test/desk';
import { fetchWith, renderApp } from '../test/render';

let desk: SupportDesk;
beforeEach(async () => {
  desk = await createTestDesk();
});

/** The app as admin, on the editor for one stored form (or `new`), once the builder is up. */
async function openEditor(path: string, options: Parameters<typeof renderApp>[2] = { role: 'admin' }) {
  const app = renderApp(desk, path, options);
  await screen.findByRole('region', { name: 'Palette' });
  return app;
}

const palette = () => within(screen.getByRole('region', { name: 'Palette' }));
const save = () => screen.getByRole('button', { name: 'Save' });
const history = () => within(screen.getByRole('region', { name: 'Version history' }));

/** A second, independent client of the same server: another editor's store. */
const otherEditor = () =>
  createHttpStore({ baseUrl: '/api', headers: () => ({ [ROLE_HEADER]: 'admin' }), fetch: fetchFor(desk) });

/** Pastes `definition` into the builder's JSON tab and imports it: the quickest way to a definition with a given flaw. */
async function importDefinition(user: ReturnType<typeof renderApp>['user'], definition: unknown) {
  await user.click(screen.getByRole('tab', { name: 'JSON' }));
  const box = screen.getByRole('textbox', { name: 'Paste a definition' });
  await user.clear(box);
  await user.click(box);
  await user.paste(JSON.stringify(definition));
  await user.click(screen.getByRole('button', { name: 'Import pasted JSON' }));
}

const storedVersions = async (id: string) => (await desk.store.listVersions(id)).map((version) => version.version);

describe('Forms list', () => {
  it('lists every form with its latest version, and offers New form', async () => {
    renderApp(desk, '/admin/forms', { role: 'admin' });
    const table = await screen.findByRole('table', { name: 'Forms' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell').slice(0, 2).map((cell) => cell.textContent))).toEqual([
      ['access-request', 'v1'],
      ['bug-report', 'v1'],
      ['refund-request', 'v2'],
      ['refund-request-wizard', 'v1'],
      ['scan-request', 'v1'],
    ]);
    expect(within(rows[0]!).getByRole('rowheader')).toHaveTextContent('Access request');
    expect(within(rows[0]!).getByRole('link', { name: 'Access request' })).toHaveAttribute('href', '/admin/forms/access-request');
    expect(within(rows[0]!).getByText(/20\d\d/)).toBeInTheDocument(); // last updated
    expect(screen.getByRole('link', { name: 'New form' })).toHaveAttribute('href', '/admin/forms/new');
    expect(await axeViolations()).toEqual([]);
  });

  it('groups review forms apart from the request forms, in their own table', async () => {
    renderApp(desk, '/admin/forms', { role: 'admin' });
    const requestForms = await screen.findByRole('table', { name: 'Forms' });
    expect(within(requestForms).queryByText('access-request-review')).not.toBeInTheDocument();
    expect(within(requestForms).getAllByRole('row').slice(1)).toHaveLength(5);
    expect(screen.getByRole('heading', { level: 2, name: 'Review forms' })).toBeInTheDocument();
    const reviewForms = screen.getByRole('table', { name: 'Review forms' });
    const rows = within(reviewForms).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell').slice(0, 2).map((cell) => cell.textContent))).toEqual([
      ['access-request-review', 'v1'],
      ['scan-request-review', 'v3'],
    ]);
    expect(within(rows[0]!).getByRole('link', { name: 'Access request review' })).toHaveAttribute('href', '/admin/forms/access-request-review');
    expect(await axeViolations()).toEqual([]);
  });

  it('shows no review group when there are no review forms', async () => {
    desk.db.prepare("DELETE FROM form_versions WHERE form_id LIKE '%-review'").run();
    renderApp(desk, '/admin/forms', { role: 'admin' });
    await screen.findByRole('table', { name: 'Forms' });
    expect(screen.queryByRole('heading', { name: 'Review forms' })).not.toBeInTheDocument();
  });

  it('shows Forms in the header for admins only', async () => {
    const { user, roles } = renderApp(desk, '/');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByRole('link', { name: 'Forms' })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: /Role/ }), 'staff');
    expect(within(nav).queryByRole('link', { name: 'Forms' })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: /Role/ }), 'admin');
    expect(roles.get()).toBe('admin');
    await user.click(within(nav).getByRole('link', { name: 'Forms' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Forms' })).toBeInTheDocument();
  });
});

describe('roles', () => {
  it.each(['requester', 'staff'] as const)('tells %s to switch role on every admin page, and shows no editor', async (role) => {
    for (const path of ['/admin/forms', '/admin/forms/new', '/admin/forms/bug-report']) {
      const { unmount } = renderApp(desk, path, { role });
      expect(screen.getByText(/Switch to Admin to view this page/)).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Palette' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
      expect(await axeViolations()).toEqual([]);
      unmount();
    }
  });

  it('says so when the server refuses a save (403), keeping the edits', async () => {
    const { user } = await openEditor('/admin/forms/access-request', {
      role: 'admin',
      fetch: fetchWith(desk, (request) =>
        request.method === 'POST' ? Response.json({ error: 'forbidden', message: 'No' }, { status: 403 }) : undefined,
      ),
    });
    await user.click(palette().getByRole('button', { name: 'Text' }));
    await user.click(save());
    expect(await screen.findByRole('alert')).toHaveTextContent(/Switch to Admin to save forms.*Your edits are still here/);
    expect(await storedVersions('access-request')).toEqual([1]);
  });
});

describe('editing a stored form', () => {
  it('saves an added field as the next version, and tickets keep the version they were filed with (#36 AC10)', async () => {
    const { user, unmount } = await openEditor('/admin/forms/access-request');
    expect(screen.getByText('Editing from version 1.')).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);

    await user.click(palette().getByRole('button', { name: 'Text' }));
    expect(screen.getByText(/Unsaved changes/)).toBeInTheDocument();
    await user.click(save());

    expect(await screen.findByText('Saved as version 2.')).toBeInTheDocument();
    expect(screen.getByText('Editing from version 2.')).toBeInTheDocument();
    expect(screen.queryByText(/Unsaved changes/)).not.toBeInTheDocument();
    expect(history().getAllByRole('listitem').map((item) => item.textContent?.split(' · ')[0])).toEqual(['Version 2', 'Version 1']);
    expect(await storedVersions('access-request')).toEqual([1, 2]);
    expect((await desk.store.load('access-request'))!.fields.map((field) => field.id)).toEqual([
      'system',
      'workEmail',
      'justification',
      'text1',
    ]);

    await user.click(screen.getByRole('link', { name: 'Back to forms' }));
    const row = within(await screen.findByRole('table', { name: 'Forms' })).getByRole('row', { name: /Access request/ });
    expect(within(row).getByText('v2')).toBeInTheDocument();
    unmount();

    // A requester files a new ticket: it records version 2, and the answers to the new field are kept.
    const requester = renderApp(desk, '/new/access-request');
    await requester.user.selectOptions(await screen.findByRole('combobox', { name: /System/ }), 'crm');
    await requester.user.type(screen.getByRole('textbox', { name: /Work email/ }), 'ada@example.com');
    await requester.user.type(screen.getByRole('textbox', { name: /Why do you need access/ }), 'To check the weekly report numbers.');
    await requester.user.type(screen.getByRole('textbox', { name: 'Text' }), 'Extra');
    await requester.user.click(screen.getByRole('button', { name: 'Submit request' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Ticket #7 submitted' })).toBeInTheDocument();
    requester.unmount();
    const newest = (desk.db.prepare('SELECT definition_version AS v FROM tickets WHERE id = 7').get() as { v: number }).v;
    expect(newest).toBe(2);

    // A ticket filed before the edit still shows against version 1: without the new field.
    const staff = renderApp(desk, '/tickets/3', { role: 'staff' });
    // (Waits for the loaded page, not its heading: the "Loading" page has the same one.)
    expect(await screen.findByText('v1')).toBeInTheDocument();
    expect(screen.getByText('sam@example.com')).toBeInTheDocument();
    expect(screen.queryByText('Text')).not.toBeInTheDocument();
    staff.unmount();
    renderApp(desk, '/tickets/7', { role: 'staff' });
    expect(await screen.findByText('v2')).toBeInTheDocument();
    expect(screen.getByText('Extra')).toBeInTheDocument();
  });

  it('sends the base version with the save', async () => {
    const saves: unknown[] = [];
    const { user } = await openEditor('/admin/forms/bug-report', {
      role: 'admin',
      fetch: fetchWith(desk, async (request) => {
        if (request.method === 'POST') saves.push(await request.json().then((body: { expectedVersion: unknown }) => body.expectedVersion));
        return undefined;
      }),
    });
    await user.click(palette().getByRole('button', { name: 'Text' }));
    await user.click(save());
    await screen.findByText('Saved as version 2.');
    await user.click(palette().getByRole('button', { name: 'Text' }));
    await user.click(save());
    await screen.findByText('Saved as version 3.');
    expect(saves).toEqual([1, 2]);
  });

  it('is not found for a form that does not exist', async () => {
    renderApp(desk, '/admin/forms/nope', { role: 'admin' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Not found' })).toBeInTheDocument();
  });
});

describe('a conflicting save (#36 AC11)', () => {
  it('writes nothing, keeps the first save intact, and offers Reload latest and Copy my JSON', async () => {
    // Editor B opens version 1. Editor A, another store client, saves version 2 meanwhile.
    const { user } = await openEditor('/admin/forms/access-request');
    const editorA = otherEditor();
    const base = (await editorA.load('access-request'))!;
    const first: FormDef = { ...base, title: 'Access request (changed by A)' };
    expect((await editorA.save(first, { expectedVersion: 1 })).version).toBe(2);

    await user.click(palette().getByRole('button', { name: 'Text' }));
    await user.click(save());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Someone saved version 2 while you were editing');
    expect(alert).toHaveFocus();
    expect(within(alert).getByRole('button', { name: 'Reload latest' })).toBeInTheDocument();
    expect(within(alert).getByRole('button', { name: 'Copy my JSON' })).toBeInTheDocument();
    // Nothing was overwritten: A's version is the latest, and B's edit is not stored anywhere.
    expect(await storedVersions('access-request')).toEqual([1, 2]);
    expect(await desk.store.load('access-request')).toMatchObject({ version: 2, title: 'Access request (changed by A)' });
    expect((await desk.store.load('access-request'))!.fields).toHaveLength(3);
    // B's edits are still in the builder, and the save is still based on version 1.
    expect(screen.getByText('Editing from version 1.')).toBeInTheDocument();
    expect(screen.getByText(/Unsaved changes/)).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);
  });

  it('copies the local edits as JSON, so they are never lost silently', async () => {
    const { user } = await openEditor('/admin/forms/access-request');
    await otherEditor().save({ ...(await desk.store.load('access-request'))!, title: 'A was here' }, { expectedVersion: 1 });
    await user.click(palette().getByRole('button', { name: 'Text' }));
    await user.click(save());
    await user.click(await screen.findByRole('button', { name: 'Copy my JSON' }));
    expect(await screen.findByText('Your JSON is on the clipboard.')).toBeInTheDocument();
    const copied = JSON.parse(await navigator.clipboard.readText()) as FormDef;
    expect(copied.fields.map((field) => field.id)).toEqual(['system', 'workEmail', 'justification', 'text1']);
    expect(copied.title).toBe('Access request');
  });

  it('shows the JSON to copy by hand when the clipboard is not available', async () => {
    const { user } = await openEditor('/admin/forms/access-request');
    await otherEditor().save({ ...(await desk.store.load('access-request'))!, title: 'A was here' }, { expectedVersion: 1 });
    await user.click(palette().getByRole('button', { name: 'Text' }));
    await user.click(save());
    const copy = await screen.findByRole('button', { name: 'Copy my JSON' });
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    await user.click(copy);
    const box = await screen.findByRole('textbox', { name: /Couldn’t use the clipboard/ });
    expect(JSON.parse((box as HTMLTextAreaElement).value).fields).toHaveLength(4);
  });

  it('reloads the latest version after a confirm, discarding the local edits', async () => {
    const { user } = await openEditor('/admin/forms/access-request');
    await otherEditor().save({ ...(await desk.store.load('access-request'))!, title: 'A was here' }, { expectedVersion: 1 });
    await user.click(palette().getByRole('button', { name: 'Text' }));
    await user.click(save());
    await user.click(await screen.findByRole('button', { name: 'Reload latest' }));

    // Asks first; "Keep editing" changes nothing.
    expect(screen.getByText('This discards your edits.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByText(/Unsaved changes/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reload latest' }));
    await user.click(screen.getByRole('button', { name: 'Discard my edits and reload' }));
    expect(await screen.findByText(/Loaded version 2/)).toBeInTheDocument();
    expect(screen.getByText('Editing from version 2.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(/Unsaved changes/)).not.toBeInTheDocument();
    // The builder now shows A's version: the title A set, and no Text field.
    await user.click(screen.getByRole('tab', { name: 'JSON' }));
    const json = JSON.parse(screen.getByLabelText('Definition JSON').textContent ?? '') as FormDef;
    expect(json).toMatchObject({ title: 'A was here', version: 2 });
    expect(json.fields).toHaveLength(3);
    expect(history().getAllByRole('listitem')).toHaveLength(2);

    // And the next save builds on it.
    await user.click(screen.getByRole('tab', { name: 'Preview' }));
    await user.click(palette().getByRole('button', { name: 'Text' }));
    await user.click(save());
    expect(await screen.findByText('Saved as version 3.')).toBeInTheDocument();
  });
});

describe('definition problems', () => {
  const base = { id: 'access-request', version: 1, title: 'Access request' };

  it('blocks saving an error, lists it, and writes nothing (#36 AC3)', async () => {
    const { user } = await openEditor('/admin/forms/access-request');
    await importDefinition(user, {
      ...base,
      fields: [{ id: 'a', type: 'text', label: 'A', showIf: { field: 'ghost', equals: 'x' } }],
    });

    expect(save()).toBeDisabled();
    const problems = within(screen.getByRole('region', { name: 'Definition problems' }));
    expect(problems.getByText(/Error/)).toBeInTheDocument();
    expect(problems.getByText(/ghost/, { exact: false })).toBeInTheDocument();
    expect(save()).toHaveAccessibleDescription(/Save is off until the error below is fixed/);
    expect(await storedVersions('access-request')).toEqual([1]);
    expect(await axeViolations()).toEqual([]);

    // Fixing it turns Save back on.
    await importDefinition(user, { ...base, fields: [{ id: 'a', type: 'text', label: 'A' }] });
    await waitFor(() => expect(save()).toBeEnabled());
    expect(screen.queryByRole('region', { name: 'Definition problems' })).not.toBeInTheDocument();
  });

  it('shows a warning without blocking the save', async () => {
    const { user } = await openEditor('/admin/forms/access-request');
    await importDefinition(user, { ...base, fields: [{ id: 'a', type: 'mystery', label: 'A' }] });
    const problems = within(screen.getByRole('region', { name: 'Definition problems' }));
    expect(problems.getByText('Warning')).toBeInTheDocument();
    expect(problems.getByText(/Unknown field type "mystery"/)).toBeInTheDocument();
    expect(save()).toBeEnabled();
    await user.click(save());
    expect(await screen.findByText('Saved as version 2.')).toBeInTheDocument();
  });

  it('does not let a stored form change its ID', async () => {
    const { user } = await openEditor('/admin/forms/access-request');
    await importDefinition(user, { ...base, id: 'renamed', fields: [{ id: 'a', type: 'text', label: 'A' }] });
    expect(save()).toBeDisabled();
    expect(screen.getByRole('region', { name: 'Definition problems' })).toHaveTextContent(/ID can’t change|ID can't change/);
  });

  it('shows the server’s issues when it refuses a definition as invalid (422)', async () => {
    const { user } = await openEditor('/admin/forms/access-request', {
      role: 'admin',
      fetch: fetchWith(desk, (request) =>
        request.method === 'POST'
          ? Response.json(
              { error: 'invalid', message: 'Invalid', issues: [{ path: 'fields[0].id', message: 'Taken', severity: 'error' }] },
              { status: 422 },
            )
          : undefined,
      ),
    });
    await user.click(palette().getByRole('button', { name: 'Text' }));
    await user.click(save());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The server refused this definition');
    expect(alert).toHaveTextContent('fields[0].id');
    expect(alert).toHaveTextContent('Taken');
    expect(await storedVersions('access-request')).toEqual([1]);
  });
});

describe('a new form', () => {
  it('is saved under the ID from the builder and then offered to requesters (#36 AC5)', async () => {
    const { user } = await openEditor('/admin/forms/new');
    expect(screen.getByRole('heading', { level: 1, name: 'New form' })).toBeInTheDocument();
    expect(history().getByText('No versions yet. Saving stores version 1.')).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);

    const id = screen.getByRole('textbox', { name: /^Form ID/ });
    await user.clear(id);
    await user.type(id, 'laptop-request');
    const title = screen.getByRole('textbox', { name: /^Title/ });
    await user.clear(title);
    await user.type(title, 'Laptop request');
    await user.click(palette().getByRole('button', { name: 'Text' }));
    await user.click(save());

    // Now a stored form: its own page, loaded at version 1.
    expect(await screen.findByText('Saved as version 1.')).toBeInTheDocument();
    expect(await screen.findByText('Editing from version 1.')).toBeInTheDocument();
    expect(await storedVersions('laptop-request')).toEqual([1]);
    expect(history().getAllByRole('listitem')).toHaveLength(1);

    await user.click(screen.getByRole('link', { name: 'New request' }));
    await user.click(await screen.findByRole('link', { name: 'Laptop request' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Laptop request' })).toBeInTheDocument();
  });

  it('reports an ID that is already taken as a conflict, and writes nothing', async () => {
    const { user } = await openEditor('/admin/forms/new');
    const id = screen.getByRole('textbox', { name: /^Form ID/ });
    await user.clear(id);
    await user.type(id, 'bug-report');
    await user.click(save());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('A form with the ID “bug-report” already exists (version 1)');
    expect(within(alert).queryByRole('button', { name: 'Reload latest' })).not.toBeInTheDocument();
    expect(within(alert).getByRole('button', { name: 'Copy my JSON' })).toBeInTheDocument();
    expect(await storedVersions('bug-report')).toEqual([1]);
  });

  it('refuses an ID ending in "-review", which is reserved for review forms', async () => {
    const { user } = await openEditor('/admin/forms/new');
    const id = screen.getByRole('textbox', { name: /^Form ID/ });
    await user.clear(id);
    await user.type(id, 'laptop-request-review');
    expect(save()).toBeDisabled();
    expect(screen.getByRole('region', { name: 'Definition problems' })).toHaveTextContent('reserved for review forms');
    expect(await storedVersions('laptop-request-review')).toEqual([]);
  });

  it('does not let the ID be "new", which is this page', async () => {
    const { user } = await openEditor('/admin/forms/new');
    const id = screen.getByRole('textbox', { name: /^Form ID/ });
    await user.clear(id);
    await user.type(id, 'new');
    expect(save()).toBeDisabled();
    expect(screen.getByRole('region', { name: 'Definition problems' })).toHaveTextContent('reserved');
  });
});

describe('a review form in the editor', () => {
  it('reports a review form without the three-status Status select as an error, and blocks saving', async () => {
    const { user } = await openEditor('/admin/forms/access-request-review');
    expect(screen.queryByRole('region', { name: 'Definition problems' })).not.toBeInTheDocument(); // the seeded one is fine
    const base = { id: 'access-request-review', version: 1, title: 'Access request review' };

    await importDefinition(user, { ...base, fields: [{ id: 'notes', type: 'textarea', label: 'Notes' }] });
    expect(screen.getByRole('region', { name: 'Definition problems' })).toHaveTextContent('no field with the ID "status"');
    expect(save()).toBeDisabled();

    await importDefinition(user, {
      ...base,
      fields: [{ id: 'status', type: 'select', label: 'Status', props: { options: [{ value: 'open', label: 'Open' }] } }],
    });
    expect(screen.getByRole('region', { name: 'Definition problems' })).toHaveTextContent('not the three ticket statuses');
    expect(save()).toBeDisabled();
    expect(await storedVersions('access-request-review')).toEqual([1]);
  });

  it('does not apply that rule to an ordinary form without a Status field', async () => {
    const { user } = await openEditor('/admin/forms/access-request');
    await importDefinition(user, { id: 'access-request', version: 1, title: 'Access request', fields: [{ id: 'a', type: 'text', label: 'A' }] });
    expect(screen.queryByRole('region', { name: 'Definition problems' })).not.toBeInTheDocument();
    expect(save()).toBeEnabled();
  });
});

describe('the severity type in the builder (#36 AC13)', () => {
  it('appears in the palette with its settings, and a form using it can be filled in by a requester', async () => {
    const { user, unmount } = await openEditor('/admin/forms/new');
    const id = screen.getByRole('textbox', { name: /^Form ID/ });
    await user.clear(id);
    await user.type(id, 'incident');

    await user.click(palette().getByRole('button', { name: 'Severity' }));
    // Severity has no settings of its own, so its panel is the generated field properties (label, required, …).
    const panel = within(screen.getByRole('region', { name: 'Properties' }));
    expect(panel.getByText('Field: Severity')).toBeInTheDocument();
    expect(panel.getByRole('group', { name: 'Field properties' })).toBeInTheDocument();
    expect(panel.getByRole('textbox', { name: /^Label/ })).toHaveValue('Severity');
    // The preview draws it with the app's own control.
    expect(within(screen.getByRole('region', { name: 'Output' })).getByRole('radio', { name: 'Critical' })).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);

    await user.click(panel.getByRole('checkbox', { name: /^Required/ }));
    await user.click(save());
    expect(await screen.findByText('Saved as version 1.')).toBeInTheDocument();
    expect((await desk.store.load('incident'))!.fields).toMatchObject([{ type: 'severity', required: true }]);
    unmount();

    // A requester fills it in with the app's own control, and the server accepts the answer.
    const requester = renderApp(desk, '/new/incident');
    await requester.user.click(await screen.findByRole('radio', { name: 'Critical' }));
    await requester.user.click(screen.getByRole('button', { name: 'Submit request' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Ticket #7 submitted' })).toBeInTheDocument();
    const ticket = await (await send(desk, 'GET', '/api/tickets/7', undefined, 'staff')).json();
    expect(ticket).toMatchObject({ formId: 'incident', definitionVersion: 1, values: { severity1: 'critical' } });
  });
});
