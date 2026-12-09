import { screen, waitFor, within } from '@testing-library/react';
import type userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { SupportDesk } from '../server/app';
import { axeViolations } from '../test/axe';
import { createTestDesk, send, storedAnswers } from '../test/desk';
import { fetchWith as fakeFetch, renderApp as render } from '../test/render';

let desk: SupportDesk;
beforeEach(async () => {
  desk = await createTestDesk();
});

/** Renders the app at `path` as a requester, talking to the real server app (or `fetch`, to fake one). */
const renderApp = (path: string, fetch?: typeof globalThis.fetch) => render(desk, path, { fetch }).user;
const fetchWith = (intercept: Parameters<typeof fakeFetch>[1]) => fakeFetch(desk, intercept);

const textbox = (name: string | RegExp) => screen.getByRole('textbox', { name });
const ticketCount = () => (desk.db.prepare('SELECT COUNT(*) AS count FROM tickets').get() as { count: number }).count;

/** Fills in every Bug report answer, choosing High severity by keyboard unless `severity` is false. */
async function fillBugReport(user: ReturnType<typeof userEvent.setup>, { severity = true } = {}) {
  await screen.findByRole('heading', { level: 2, name: 'Bug report' });
  await user.type(textbox(/Summary/), 'Export button does nothing');
  if (severity) {
    // Severity by keyboard only: Tab into the group, then the arrow keys move and select.
    await user.tab();
    expect(screen.getByRole('radio', { name: 'Low' })).toHaveFocus();
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'High' })).toBeChecked();
  }
  await user.selectOptions(screen.getByRole('combobox', { name: /Product/ }), 'web');
  await user.type(screen.getAllByRole('textbox', { name: /Description/ })[0]!, 'Choose Export, then CSV');
  await user.click(screen.getByRole('button', { name: 'Add Step' }));
  await user.type(screen.getAllByRole('textbox', { name: /Description/ })[1]!, 'Open a report');
  await user.type(textbox(/What you expected/), 'A CSV file downloads.');
  await user.type(textbox(/What happened instead/), 'Nothing happens.');
}

describe('New request', () => {
  it('lists the request types stored on the server', async () => {
    renderApp('/');
    const list = await screen.findByRole('list');
    const links = within(list).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['Access request', 'Bug report', 'Refund request', 'Refund request (guided)', 'Application security scan request']);
    expect(links[1]).toHaveAttribute('href', '/new/bug-report');
    expect(within(list).getByText('Get access to one of our internal systems.')).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);
  });

  it('offers Retry when loading fails', async () => {
    let failures = 1;
    const user = renderApp(
      '/',
      fetchWith(() => (failures-- > 0 ? new Response('down', { status: 503 }) : undefined)),
    );
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(await axeViolations()).toEqual([]);
    await user.click(retry);
    expect(await screen.findByRole('link', { name: 'Bug report' })).toBeInTheDocument();
  });
});

describe('filing a request', () => {
  it('files a bug report with reordered steps and confirms it read-only', async () => {
    const user = renderApp('/new/bug-report');
    await fillBugReport(user);
    // The steps went in the wrong order: move the second one up, then add, fill in and remove a stray one.
    await user.click(screen.getByRole('button', { name: 'Move Step 2 up' }));
    await user.click(screen.getByRole('button', { name: 'Add Step' }));
    await user.type(screen.getAllByRole('textbox', { name: /Description/ })[2]!, 'A stray step');
    await user.click(screen.getByRole('button', { name: 'Remove Step 3' }));
    expect(await axeViolations()).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Submit request' }));

    const heading = await screen.findByRole('heading', { level: 1, name: /^Ticket #\d+ submitted$/ });
    expect(heading).toHaveFocus();
    const id = Number(/#(\d+)/.exec(heading.textContent!)![1]);
    expect(storedAnswers(desk, id)).toEqual({
      summary: 'Export button does nothing',
      severity: 'high',
      product: 'web',
      appVersion: '',
      steps: [{ description: 'Open a report' }, { description: 'Choose Export, then CSV' }],
      expected: 'A CSV file downloads.',
      actual: 'Nothing happens.',
    });
    // The confirmation renders the stored answers with the same definition, in display mode.
    expect(screen.getByText('Web app')).toBeInTheDocument();
    expect(screen.getByText('High')).toHaveClass('severity-badge');
    const [first, second] = ['Open a report', 'Choose Export, then CSV'].map((text) => screen.getByText(text));
    expect(first!.compareDocumentPosition(second!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText('A stray step')).not.toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);
  });

  it('files a form whose optional select and date have a "" default, untouched, as null answers', async () => {
    // A saved definition (hand-written or imported) can carry `defaultValue: ""`; the form must start those fields empty.
    const definition = {
      id: 'empty-defaults',
      version: 1,
      title: 'Empty defaults',
      fields: [
        { id: 'pick', type: 'select', label: 'Pick', defaultValue: '', props: { options: [{ value: 'a', label: 'A' }] } },
        { id: 'day', type: 'date', label: 'Day', defaultValue: '' },
      ],
    };
    const saved = await send(desk, 'POST', '/api/forms/empty-defaults/versions', { expectedVersion: null, definition }, 'admin');
    expect(saved.status).toBe(201);

    const user = renderApp('/new/empty-defaults');
    await screen.findByRole('heading', { level: 2, name: 'Empty defaults' });
    await user.click(screen.getByRole('button', { name: 'Submit request' }));

    const heading = await screen.findByRole('heading', { level: 1, name: /^Ticket #\d+ submitted$/ });
    expect(storedAnswers(desk, Number(/#(\d+)/.exec(heading.textContent!)![1]))).toEqual({ pick: null, day: null });
  });

  it('describes the severity question on the group and on each level', async () => {
    renderApp('/new/bug-report');
    const group = await screen.findByRole('radiogroup', { name: 'Severity' });
    expect(group).toHaveAccessibleDescription(/How badly does this affect your work/);
    expect(within(group).getByRole('radio', { name: 'Medium' })).toHaveAccessibleDescription(/How badly does this affect your work/);
  });

  it('blocks a bug report without a severity in the browser, then files it once one is chosen', async () => {
    const posts: Request[] = [];
    const user = renderApp(
      '/new/bug-report',
      fetchWith((request) => {
        if (request.method === 'POST') posts.push(request);
        return undefined;
      }),
    );
    await fillBugReport(user, { severity: false });
    const before = ticketCount();
    await user.click(screen.getByRole('button', { name: 'Submit request' }));

    const group = screen.getByRole('radiogroup', { name: 'Severity' });
    await waitFor(() => expect(group).toHaveFocus());
    expect(group).toHaveAttribute('aria-invalid', 'true');
    expect(group).toHaveAccessibleDescription(/This field is required/);
    expect(posts).toHaveLength(0);
    expect(ticketCount()).toBe(before);
    expect(await axeViolations()).toEqual([]);

    // From the focused group, Tab reaches the first level and the arrow keys choose.
    await user.tab();
    expect(screen.getByRole('radio', { name: 'Low' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Medium' })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Submit request' }));
    const heading = await screen.findByRole('heading', { level: 1, name: /^Ticket #\d+ submitted$/ });
    expect(posts).toHaveLength(1);
    expect(ticketCount()).toBe(before + 1);
    expect(storedAnswers(desk, Number(/#(\d+)/.exec(heading.textContent!)![1]))).toMatchObject({ severity: 'medium' });
  });

  it('shows conditional fields only while their condition holds, and never stores hidden ones', async () => {
    const user = renderApp('/new/refund-request');
    await screen.findByRole('heading', { level: 2, name: 'Refund request' });
    await user.type(textbox(/Order number/), 'AB-123456');
    await user.selectOptions(screen.getByRole('combobox', { name: /Reason/ }), 'damaged-in-transit');
    await user.click(screen.getByRole('checkbox', { name: /photos/ }));
    await user.selectOptions(screen.getByRole('combobox', { name: /What would you like/ }), 'refund');
    await user.type(screen.getByRole('spinbutton', { name: /Refund amount/ }), '12.5');

    // Changing the answers hides the photo checkbox and the amount again.
    await user.selectOptions(screen.getByRole('combobox', { name: /Reason/ }), 'late');
    await user.selectOptions(screen.getByRole('combobox', { name: /What would you like/ }), 'replacement');
    expect(screen.queryByRole('checkbox', { name: /photos/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('spinbutton', { name: /Refund amount/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Submit request' }));
    const heading = await screen.findByRole('heading', { level: 1, name: /submitted/ });
    const id = Number(/#(\d+)/.exec(heading.textContent!)![1]);
    expect(storedAnswers(desk, id)).toEqual({ order: { number: 'AB-123456' }, reason: 'late', resolution: 'replacement' });
  });

  it('lists server-side errors above the form, focused, and keeps the answers', async () => {
    const user = renderApp(
      '/new/bug-report',
      fetchWith((request) =>
        request.method === 'POST' && new URL(request.url).pathname === '/api/tickets'
          ? Response.json(
              {
                error: 'invalid',
                message: 'Some answers need fixing',
                fieldErrors: { summary: 'A ticket with this summary is already open', 'steps[1].description': 'Too vague' },
              },
              { status: 422 },
            )
          : undefined,
      ),
    );
    await fillBugReport(user);
    await user.click(screen.getByRole('button', { name: 'Submit request' }));

    const summary = await screen.findByRole('alert');
    await waitFor(() => expect(summary).toHaveFocus());
    expect(within(summary).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Summary: A ticket with this summary is already open',
      'Step 2: Description: Too vague',
    ]);
    expect(textbox(/Summary/)).toHaveValue('Export button does nothing');
    expect(await axeViolations()).toEqual([]);
  });

  it('offers Retry when the server cannot be reached or fails, and keeps the answers', async () => {
    const failures: Array<() => Response> = [
      () => {
        throw new TypeError('Failed to fetch');
      },
      () => Response.json({ error: 'internal', message: 'Something went wrong on the server' }, { status: 500 }),
    ];
    const user = renderApp(
      '/new/bug-report',
      fetchWith((request) => (request.method === 'POST' ? failures.shift()?.() : undefined)),
    );
    await fillBugReport(user);
    await user.click(screen.getByRole('button', { name: 'Submit request' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Could not reach the server.*Your answers are still here/);
    expect(await axeViolations()).toEqual([]);

    await user.click(within(alert).getByRole('button', { name: 'Retry' }));
    const second = await screen.findByRole('alert');
    expect(second).toHaveTextContent(/Something went wrong on the server/);
    // The Retry button that had focus is gone; focus moves to the new message, not <body>.
    await waitFor(() => expect(second).toHaveFocus());

    await user.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { level: 1, name: /submitted/ })).toBeInTheDocument();
  });

  it('does not offer Retry when the server refuses the request itself', async () => {
    const user = renderApp(
      '/new/bug-report',
      fetchWith((request) =>
        request.method === 'POST'
          ? Response.json({ error: 'not-found', message: 'This form version no longer exists.' }, { status: 404 })
          : undefined,
      ),
    );
    await fillBugReport(user);
    await user.click(screen.getByRole('button', { name: 'Submit request' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('This form version no longer exists.');
    expect(alert).not.toHaveTextContent(/still here/);
    expect(within(alert).queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('not found', () => {
  it('covers unknown request types', async () => {
    renderApp('/new/no-such-form');
    expect(await screen.findByRole('heading', { level: 1, name: 'Not found' })).toBeInTheDocument();
    expect(screen.getByText(/request type doesn’t exist/)).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);
  });

  it('covers unknown pages', async () => {
    renderApp('/nowhere');
    expect(await screen.findByRole('heading', { level: 1, name: 'Not found' })).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);
  });
});
