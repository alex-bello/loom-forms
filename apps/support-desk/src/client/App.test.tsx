import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import type { SupportDesk } from '../server/app';
import { axeViolations } from '../test/axe';
import { createTestDesk, fetchFor, storedAnswers } from '../test/desk';
import { createApi } from './api';
import { App } from './App';

let desk: SupportDesk;
beforeEach(async () => {
  desk = await createTestDesk();
});

/** Renders the app at `path`, talking to the real server app (or `fetch`, to fake one). */
function renderApp(path: string, fetch: typeof globalThis.fetch = fetchFor(desk)) {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={[path]}>
      <App api={createApi({ fetch })} />
    </MemoryRouter>,
  );
  return user;
}

/** The server, except that requests matching `intercept` get its response instead. */
function fetchWith(intercept: (request: Request) => Response | undefined | Promise<Response | undefined>): typeof globalThis.fetch {
  const real = fetchFor(desk);
  return async (input, init) => {
    const request = new Request(new URL(String(input), 'http://localhost'), init);
    return (await intercept(request.clone())) ?? real(input, init);
  };
}

const textbox = (name: string | RegExp) => screen.getByRole('textbox', { name });

async function fillBugReport(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('heading', { level: 2, name: 'Bug report' });
  await user.type(textbox(/Summary/), 'Export button does nothing');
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
    expect(links.map((link) => link.textContent)).toEqual(['Access request', 'Bug report', 'Refund request']);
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
      product: 'web',
      appVersion: '',
      steps: [{ description: 'Open a report' }, { description: 'Choose Export, then CSV' }],
      expected: 'A CSV file downloads.',
      actual: 'Nothing happens.',
    });
    // The confirmation renders the stored answers with the same definition, in display mode.
    expect(screen.getByText('Web app')).toBeInTheDocument();
    const [first, second] = ['Open a report', 'Choose Export, then CSV'].map((text) => screen.getByText(text));
    expect(first!.compareDocumentPosition(second!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText('A stray step')).not.toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);
  });

  it('shows conditional fields only while their condition holds, and never stores hidden ones', async () => {
    const user = renderApp('/new/refund-request');
    await screen.findByRole('heading', { level: 2, name: 'Refund request' });
    await user.type(textbox(/Order number/), 'AB-123456');
    await user.selectOptions(screen.getByRole('combobox', { name: /Reason/ }), 'damaged');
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
    expect(storedAnswers(desk, id)).toEqual({ orderNumber: 'AB-123456', reason: 'late', resolution: 'replacement' });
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
