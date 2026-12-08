import { renderMarkdown } from '@loom-forms/react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupportDesk } from '../server/app';
import { axeViolations } from '../test/axe';
import { createTestDesk, send } from '../test/desk';
import { fetchWith, renderApp } from '../test/render';
import { clientRegistry } from './registry';

let desk: SupportDesk;
beforeEach(async () => {
  desk = await createTestDesk();
});

/** The ticket numbers in the list, top to bottom. */
const listedTickets = () =>
  within(screen.getByRole('table'))
    .getAllByRole('rowheader')
    .map((cell) => cell.textContent);

describe('roles', () => {
  it('switches role from the header, which shows Tickets only to staff and admins', async () => {
    const { user, roles } = renderApp(desk, '/');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByRole('link', { name: 'Tickets' })).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /Role.*demo only, not security/ })).toHaveValue('requester');

    await user.selectOptions(screen.getByRole('combobox', { name: /Role/ }), 'staff');
    expect(roles.get()).toBe('staff');
    await user.click(within(nav).getByRole('link', { name: 'Tickets' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Tickets' })).toBeInTheDocument();
    expect(await screen.findByRole('table')).toBeInTheDocument();
  });

  it('tells a requester which role the staff pages need', async () => {
    renderApp(desk, '/tickets');
    expect(screen.getByText(/Switch to Staff or Admin to view this page/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);
  });

  it('says the same when the server refuses (403)', async () => {
    renderApp(desk, '/tickets/1', {
      role: 'staff',
      fetch: fetchWith(desk, (request) =>
        request.url.includes('/api/tickets') ? Response.json({ error: 'forbidden', message: 'No' }, { status: 403 }) : undefined,
      ),
    });
    expect(await screen.findByText(/Switch to Staff or Admin to view this page/)).toBeInTheDocument();
  });

  it('guards ticket detail in the browser too: a requester sees no ticket, and nothing is fetched', async () => {
    const requests: string[] = [];
    renderApp(desk, '/tickets/1', {
      fetch: fetchWith(desk, (request) => {
        requests.push(new URL(request.url).pathname);
        return undefined;
      }),
    });
    expect(screen.getByText(/Switch to Staff or Admin to view this page/)).toBeInTheDocument();
    expect(screen.queryByText('Export button does nothing')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save triage' })).not.toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(requests.filter((path) => path.startsWith('/api/tickets'))).toEqual([]);
  });

  it('says the same when the server refuses the ticket list (403)', async () => {
    renderApp(desk, '/tickets', {
      role: 'staff',
      fetch: fetchWith(desk, (request) =>
        new URL(request.url).pathname === '/api/tickets' ? Response.json({ error: 'forbidden', message: 'No' }, { status: 403 }) : undefined,
      ),
    });
    expect(await screen.findByText(/Switch to Staff or Admin to view this page/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('lets admins use the staff pages', async () => {
    renderApp(desk, '/tickets', { role: 'admin' });
    expect(await screen.findByRole('table')).toBeInTheDocument();
  });
});

describe('ticket list', () => {
  it('shows every ticket with its status, untriaged ones as Open', async () => {
    renderApp(desk, '/tickets', { role: 'staff' });
    await screen.findByRole('table');
    expect(listedTickets()).toEqual(['#6', '#5', '#4', '#3', '#2', '#1']);
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(within(rows[3]!).getByText('Access request')).toBeInTheDocument();
    expect(within(rows[3]!).getByText('Open')).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);
  });

  it('filters by status through the URL, so the filter survives a reload', async () => {
    const { user, unmount } = renderApp(desk, '/tickets', { role: 'staff' });
    await screen.findByRole('table');
    await user.click(screen.getByRole('link', { name: 'Closed' }));
    await waitFor(() => expect(listedTickets()).toEqual(['#5', '#2']));
    expect(screen.getByRole('link', { name: 'Closed' })).toHaveAttribute('aria-current', 'page');
    unmount();

    // A reload is a fresh render at the same URL.
    renderApp(desk, '/tickets?status=in-progress', { role: 'staff' });
    await waitFor(() => expect(listedTickets()).toEqual(['#1']));
    expect(screen.getByRole('link', { name: 'In progress' })).toHaveAttribute('aria-current', 'page');
  });
});

describe('ticket detail', () => {
  it('shows the answers against the form version they were given for, with repeat items', async () => {
    // An admin renames a field after ticket #1 was filed against version 1.
    const v1 = (await desk.store.load('bug-report', 1))!;
    const v2 = { ...v1, fields: v1.fields.map((field) => ('id' in field && field.id === 'summary' ? { ...field, label: 'Headline' } : field)) };
    expect((await send(desk, 'POST', '/api/forms/bug-report/versions', { expectedVersion: 1, definition: v2 }, 'admin')).status).toBe(201);

    renderApp(desk, '/tickets/1', { role: 'staff' });
    expect(await screen.findByRole('heading', { level: 2, name: 'Bug report' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Ticket #1' })).toBeInTheDocument();
    expect(screen.getByText('Summary')).toBeInTheDocument();
    expect(screen.queryByText('Headline')).not.toBeInTheDocument();
    expect(screen.getByText('v1')).toBeInTheDocument();
    expect(screen.getByText('Step 2')).toBeInTheDocument();
    expect(screen.getByText('Choose Export, then CSV')).toBeInTheDocument();
    expect(screen.getAllByText('High').find((element) => element.classList.contains('severity-badge'))).toBeDefined();
    expect(await axeViolations()).toEqual([]);
  });

  it('copies exactly the markdown rendering of the answers, against the ticket’s own form version', async () => {
    // As above: version 2 renames Summary, after ticket #1 was filed against version 1.
    const v1 = (await desk.store.load('bug-report', 1))!;
    const v2 = { ...v1, fields: v1.fields.map((field) => ('id' in field && field.id === 'summary' ? { ...field, label: 'Headline' } : field)) };
    expect((await send(desk, 'POST', '/api/forms/bug-report/versions', { expectedVersion: 1, definition: v2 }, 'admin')).status).toBe(201);

    const { user } = renderApp(desk, '/tickets/1', { role: 'staff' });
    await user.click(await screen.findByRole('button', { name: 'Copy as markdown' }));
    expect(await screen.findByText('Copied')).toHaveAttribute('role', 'status');

    const ticket = await (await send(desk, 'GET', '/api/tickets/1', undefined, 'staff')).json();
    const expected = renderMarkdown(v1, ticket.values, clientRegistry, { title: true });
    const copied = await navigator.clipboard.readText();
    expect(copied).toBe(expected);
    expect(copied).toContain('**Severity:** High');
    expect(copied).toContain('Summary');
    expect(copied).not.toContain('Headline');
  });

  it('says so when the clipboard refuses, and doesn’t claim it copied', async () => {
    const { user } = renderApp(desk, '/tickets/1', { role: 'staff' });
    const button = await screen.findByRole('button', { name: 'Copy as markdown' });
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('Permission denied'));
    try {
      await user.click(button);
      expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t copy to the clipboard: Permission denied');
      expect(screen.queryByText('Copied')).not.toBeInTheDocument();
    } finally {
      writeText.mockRestore();
    }
  });

  it('shows Not found for a ticket that doesn’t exist', async () => {
    renderApp(desk, '/tickets/99', { role: 'staff' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Not found' })).toBeInTheDocument();
  });
});

describe('the scan request review', () => {
  it('refuses Pass at 69 with the same message as the server, and saves it at 70', async () => {
    const { user } = renderApp(desk, '/tickets/6', { role: 'staff' });
    const outcome = await screen.findByRole('combobox', { name: /Outcome/ });
    const slider = screen.getByRole('slider', { name: /Score/ });
    const pass = within(outcome).getByRole('option', { name: /^Pass/ }) as HTMLOptionElement;
    const reason = 'Pass needs a score of at least 70';

    expect(pass.disabled).toBe(true); // no score yet: Pass fails closed
    fireEvent.change(slider, { target: { value: '69' } });
    expect(pass).toHaveTextContent(`Pass (${reason})`);
    fireEvent.change(outcome, { target: { value: 'pass' } }); // the option is disabled, so a script, not the user, picks it; the save is what refuses
    await user.click(screen.getByRole('button', { name: 'Save review' }));
    expect(await screen.findAllByText(reason)).not.toHaveLength(0);
    expect(outcome).toBeInvalid();
    expect(((await (await send(desk, 'GET', '/api/tickets/6', undefined, 'staff')).json()) as { triage: unknown }).triage).toBeNull();

    fireEvent.change(slider, { target: { value: '70' } });
    expect(pass.disabled).toBe(false);
    // Pass asks who approved it; saving without that is refused by the same rule as the server's.
    await user.click(screen.getByRole('button', { name: 'Save review' }));
    expect(await screen.findAllByText('This field is required')).not.toHaveLength(0);
    await user.type(screen.getByRole('combobox', { name: /Approved by/ }), 'priya');
    await user.click(await screen.findByRole('option', { name: 'Priya Raman' }));
    await user.click(screen.getByRole('button', { name: 'Save review' }));
    expect(await screen.findByText('Review saved.')).toBeInTheDocument();
    expect(await (await send(desk, 'GET', '/api/tickets/6', undefined, 'staff')).json()).toMatchObject({
      reviewForm: { id: 'scan-request-review', version: 3 },
      triage: { score: 70, outcome: 'pass', approvedBy: 1 },
    });
  });
});

describe('the approver on the scan request review', () => {
  const pickApprover = async (user: ReturnType<typeof renderApp>['user'], search: string, name: string) => {
    await user.type(await screen.findByRole('combobox', { name: /Approved by/ }), search);
    await user.click(await screen.findByRole('option', { name }));
  };

  it('shows Approved by only when the outcome is pass, and does not store it otherwise', async () => {
    const { user } = renderApp(desk, '/tickets/6', { role: 'staff' });
    const outcome = await screen.findByRole('combobox', { name: /Outcome/ });
    fireEvent.change(screen.getByRole('slider', { name: /Score/ }), { target: { value: '90' } });
    expect(screen.queryByRole('combobox', { name: /Approved by/ })).not.toBeInTheDocument();

    await user.selectOptions(outcome, 'pass');
    await pickApprover(user, 'sam', 'Sam Okafor');
    await user.selectOptions(outcome, 'failed'); // the answer is hidden, so it is not submitted
    expect(screen.queryByRole('combobox', { name: /Approved by/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save review' }));
    expect(await screen.findByText('Review saved.')).toBeInTheDocument();
    const saved = (await (await send(desk, 'GET', '/api/tickets/6', undefined, 'staff')).json()) as { triage: Record<string, unknown> };
    expect(saved.triage).toMatchObject({ outcome: 'failed' });
    expect(saved.triage).not.toHaveProperty('approvedBy');
  });

  it('saves the chosen id, and after a reload shows the user’s name, then Unknown user (id) once they are deleted', async () => {
    const first = renderApp(desk, '/tickets/6', { role: 'staff' });
    fireEvent.change(await screen.findByRole('slider', { name: /Score/ }), { target: { value: '88' } });
    await first.user.selectOptions(screen.getByRole('combobox', { name: /Outcome/ }), 'pass');
    await pickApprover(first.user, 'priya', 'Priya Raman');
    expect(await axeViolations()).toEqual([]);
    await first.user.click(screen.getByRole('button', { name: 'Save review' }));
    expect(await screen.findByText('Review saved.')).toBeInTheDocument();
    expect(await (await send(desk, 'GET', '/api/tickets/6', undefined, 'staff')).json()).toMatchObject({ triage: { outcome: 'pass', approvedBy: 1 } });
    first.unmount();

    const reloaded = renderApp(desk, '/tickets/6', { role: 'staff' });
    const box = await screen.findByRole('combobox', { name: /Approved by/ });
    await waitFor(() => expect(box).toHaveValue('Priya Raman'));
    reloaded.unmount();

    desk.db.prepare('DELETE FROM users WHERE id = 1').run();
    renderApp(desk, '/tickets/6', { role: 'staff' });
    await waitFor(() => expect(screen.getByRole('combobox', { name: /Approved by/ })).toHaveValue('Unknown user (1)'));
  });

  it('refuses a pass without an approver, then saves once one is chosen', async () => {
    const { user } = renderApp(desk, '/tickets/5', { role: 'staff' });
    // The sample ticket was reviewed on version 1, with no approver; the form it is edited on (version 3) asks for one.
    const box = await screen.findByRole('combobox', { name: /Approved by/ });
    await user.click(screen.getByRole('button', { name: 'Save review' }));
    expect(await screen.findAllByText('This field is required')).not.toHaveLength(0);
    expect(box).toBeInvalid();
    await pickApprover(user, 'lee', 'Lee Tran');
    await user.click(screen.getByRole('button', { name: 'Save review' }));
    expect(await screen.findByText('Review saved.')).toBeInTheDocument();
    expect(await (await send(desk, 'GET', '/api/tickets/5', undefined, 'staff')).json()).toMatchObject({
      reviewForm: { id: 'scan-request-review', version: 3 },
      triage: { score: 82, outcome: 'pass', approvedBy: 3 },
    });
  });
});

describe('the scan model on the scan request review', () => {
  it('filters the model list as you type, and saves the chosen model’s value', async () => {
    const { user } = renderApp(desk, '/tickets/6', { role: 'staff' });
    const box = await screen.findByRole('combobox', { name: 'Scan model' });
    expect(box).toHaveAttribute('aria-expanded', 'false');

    const models = () => within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent);
    await user.type(box, 'dynamic');
    expect(models()).toEqual(['Dynamic analysis (baseline)', 'Dynamic analysis (authenticated)']);
    await user.type(box, ' analysis (auth');
    expect(models()).toEqual(['Dynamic analysis (authenticated)']);
    await user.keyboard('{ArrowDown}{Enter}'); // keyboard only: the list is already open on the first match
    expect(box).toHaveValue('Dynamic analysis (authenticated)');
    expect(await axeViolations()).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Save review' }));
    expect(await screen.findByText('Review saved.')).toBeInTheDocument();
    expect(await (await send(desk, 'GET', '/api/tickets/6', undefined, 'staff')).json()).toMatchObject({
      reviewForm: { id: 'scan-request-review', version: 3 },
      triage: { scanModel: 'dast-authenticated' },
    });
  });

  it('leaves a v1 review as saved: no model, and the page says the review form is now version 2', async () => {
    renderApp(desk, '/tickets/5', { role: 'staff' });
    await screen.findByRole('slider', { name: /Score/ });
    expect(screen.getByText(/Saved on Application security scan request review version 1\. The review form is now version 3; saving uses it\./)).toBeInTheDocument();
    // The ticket's own review has no scanModel, but the form it is edited on (the latest) asks for one.
    expect(screen.getByRole('combobox', { name: 'Scan model' })).toHaveValue('');
    expect(await (await send(desk, 'GET', '/api/tickets/5', undefined, 'staff')).json()).toMatchObject({
      reviewForm: { id: 'scan-request-review', version: 1 },
      triage: { score: 82, outcome: 'pass' },
    });
  });
});

describe('triage', () => {
  it('saves triage, and the ticket’s status follows it', async () => {
    const { user } = renderApp(desk, '/tickets/4', { role: 'staff' });
    const status = await screen.findByRole('combobox', { name: /Status/ });
    expect(status).toHaveValue('open'); // the triage form's default, for an untriaged ticket
    await user.selectOptions(status, 'closed');
    await user.type(screen.getByRole('textbox', { name: 'Assignee' }), 'Lee');
    await user.click(screen.getByRole('radio', { name: 'Low' }));
    expect(await axeViolations()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Save triage' }));

    expect(await screen.findByText('Triage saved.')).toHaveAttribute('role', 'status');
    expect(within(screen.getByText('Submitted').closest('dl')!).getByText('Closed')).toBeInTheDocument();
    const list = await (await send(desk, 'GET', '/api/tickets?status=closed', undefined, 'staff')).json();
    expect(list.tickets.map((ticket: { id: number }) => ticket.id)).toEqual([5, 4, 2]);
    // Back in the list, the ticket now shows as Closed.
    await user.click(screen.getByRole('link', { name: 'Back to tickets' }));
    await screen.findByRole('table');
    const row = screen.getByRole('rowheader', { name: '#4' }).closest('tr')!;
    expect(within(row).getByText('Closed')).toBeInTheDocument();
  });

  it('prefills saved triage, and lets an optional severity be cleared', async () => {
    const { user } = renderApp(desk, '/tickets/1', { role: 'staff' });
    expect(await screen.findByRole('textbox', { name: 'Assignee' })).toHaveValue('Priya');
    expect(screen.getByRole('radiogroup', { name: 'Confirmed severity' })).toBeInTheDocument();
    const medium = within(screen.getByRole('radiogroup', { name: 'Confirmed severity' })).getByRole('radio', { name: 'Medium' });
    expect(medium).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Clear Confirmed severity' }));
    expect(medium).not.toBeChecked();
    // The Clear button is gone with the value; focus stays in the field, not on <body>.
    expect(screen.getByRole('radiogroup', { name: 'Confirmed severity' })).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Clear Confirmed severity' })).not.toBeInTheDocument();
  });

  it('treats a stored "" severity as not set: nothing selected, nothing to clear', async () => {
    desk.db.prepare('UPDATE tickets SET triage = ? WHERE id = 4').run(JSON.stringify({ status: 'open', confirmedSeverity: '' }));
    renderApp(desk, '/tickets/4', { role: 'staff' });
    const group = await screen.findByRole('radiogroup', { name: 'Confirmed severity' });
    expect(within(group).getAllByRole('radio').filter((radio) => (radio as HTMLInputElement).checked)).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Clear Confirmed severity' })).not.toBeInTheDocument();
  });

  it('keeps unsaved triage edits when the role changes to one that can still see the page', async () => {
    const { user } = renderApp(desk, '/tickets/4', { role: 'staff' });
    await user.type(await screen.findByRole('textbox', { name: 'Assignee' }), 'Lee');
    await user.selectOptions(screen.getByRole('combobox', { name: /Role/ }), 'admin');
    expect(screen.getByRole('textbox', { name: 'Assignee' })).toHaveValue('Lee');
  });

  it('explains a failed save in whole sentences, keeping the changes', async () => {
    const { user } = renderApp(desk, '/tickets/4', { role: 'staff' });
    await user.type(await screen.findByRole('textbox', { name: 'Assignee' }), 'Lee');
    desk.db.prepare('DELETE FROM tickets WHERE id = 4').run(); // gone while the page was open
    await user.click(screen.getByRole('button', { name: 'Save triage' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/^Triage wasn’t saved\. No such ticket\. Your changes are still here\.$/);
    await waitFor(() => expect(alert).toHaveFocus());
    expect(screen.getByRole('textbox', { name: 'Assignee' })).toHaveValue('Lee');
  });

  it('says which role to switch to when the server refuses the save (403)', async () => {
    const { user } = renderApp(desk, '/tickets/4', {
      role: 'staff',
      fetch: fetchWith(desk, (request) =>
        request.method === 'PUT' ? Response.json({ error: 'forbidden', message: 'Staff only' }, { status: 403 }) : undefined,
      ),
    });
    await user.click(await screen.findByRole('button', { name: 'Save triage' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /^Triage wasn’t saved\. Switch to Staff or Admin to save triage, using the Role menu at the top\. Your changes are still here\.$/,
    );
  });

  it('lists the server’s objections above the form, focused', async () => {
    const { user } = renderApp(desk, '/tickets/4', {
      role: 'staff',
      fetch: fetchWith(desk, (request) =>
        request.method === 'PUT'
          ? Response.json({ error: 'invalid', message: 'Some answers need fixing', fieldErrors: { assignee: 'Not on the team' } }, { status: 422 })
          : undefined,
      ),
    });
    await user.type(await screen.findByRole('textbox', { name: 'Assignee' }), 'Someone');
    await user.click(screen.getByRole('button', { name: 'Save triage' }));
    const summary = await screen.findByRole('alert');
    await waitFor(() => expect(summary).toHaveFocus());
    expect(within(summary).getByRole('listitem')).toHaveTextContent('Assignee: Not on the team');
    expect(await axeViolations()).toEqual([]);
  });
});

describe('a review form on the ticket', () => {
  it('shows the ticket’s review form in place of the triage form, and saves it', async () => {
    const { user } = renderApp(desk, '/tickets/3', { role: 'staff' });
    const decision = await screen.findByRole('combobox', { name: /Decision/ });
    expect(screen.queryByRole('radiogroup', { name: 'Confirmed severity' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save triage' })).not.toBeInTheDocument();
    expect(screen.getByText('Not reviewed yet. This uses Access request review version 1.')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /Status/ })).toHaveValue('open');
    await user.selectOptions(decision, 'granted');
    await user.type(screen.getByRole('textbox', { name: 'Assignee' }), 'Priya');
    expect(await axeViolations()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Save review' }));

    expect(await screen.findByText('Review saved.')).toHaveAttribute('role', 'status');
    expect(screen.getByText('Saved on Access request review version 1.')).toBeInTheDocument();
    expect(screen.queryByText(/The review form is now version/)).not.toBeInTheDocument();
    expect(desk.db.prepare('SELECT review_form_id, review_version FROM tickets WHERE id = 3').get()).toMatchObject({
      review_form_id: 'access-request-review',
      review_version: 1,
    });
  });

  it('shows the saved version and says when a newer one exists, which saving then uses', async () => {
    await send(desk, 'PUT', '/api/tickets/3/triage', { values: { status: 'in-progress', assignee: 'Priya', decision: 'granted' } }, 'staff');
    const latest = (await desk.store.load('access-request-review'))!;
    await desk.store.save(
      { ...latest, fields: [...latest.fields, { id: 'ticketRef', type: 'text', label: 'Reference' }] },
      { expectedVersion: 1 },
    );
    const { user } = renderApp(desk, '/tickets/3', { role: 'staff' });
    expect(await screen.findByRole('textbox', { name: 'Assignee' })).toHaveValue('Priya');
    expect(screen.getByText(/Saved on Access request review version 1\. The review form is now version 2; saving uses it\./)).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Reference' }), 'REQ-9');
    await user.click(screen.getByRole('button', { name: 'Save review' }));
    expect(await screen.findByText('Review saved.')).toBeInTheDocument();
    expect(screen.getByText('Saved on Access request review version 2.')).toBeInTheDocument();
  });

  it('keeps the triage form, with its Save triage button and no review note, for a ticket whose form has none', async () => {
    renderApp(desk, '/tickets/4', { role: 'staff' });
    expect(await screen.findByRole('radiogroup', { name: 'Confirmed severity' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save triage' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save review' })).not.toBeInTheDocument();
    expect(screen.queryByText(/review form|Not reviewed yet|Saved on/i)).not.toBeInTheDocument();
  });

  it('does not offer a review form as a request type', async () => {
    renderApp(desk, '/', { role: 'requester' });
    expect(await screen.findByRole('link', { name: 'Access request' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /review/i })).not.toBeInTheDocument();
  });
});
