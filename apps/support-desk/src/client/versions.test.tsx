import { migrateSubmission, renderMarkdown } from '@loom-forms/react';
import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { SupportDesk } from '../server/app';
import { axeViolations } from '../test/axe';
import { createTestDesk, send, storedAnswers } from '../test/desk';
import { fetchWith, renderApp } from '../test/render';
import { clientRegistry } from './registry';

// Ticket #2 is a Refund request filed on version 1, and ticket #4 one filed on
// version 2, which the seed saved after version 1. Version 2's `migrations`
// rename `orderNumber` to `order.number` and the reason `damaged` to `damaged-in-transit`.
let desk: SupportDesk;
beforeEach(async () => {
  desk = await createTestDesk();
});

const NOTE = 'Submitted on version 1. The form is now version 2.';
const toggle = () => screen.getByRole('button', { name: 'Show migrated to latest' });

/** The staff ticket page, once the answers are showing. */
async function openTicket(id: number) {
  const rendered = renderApp(desk, `/tickets/${id}`, { role: 'staff' });
  await screen.findByRole('heading', { level: 1, name: `Ticket #${id}` });
  await screen.findByRole('button', { name: /^Save (triage|review)$/ });
  return rendered;
}

/** The migrated values the seeded v1 ticket should show: version 2's keys and option values. */
const MIGRATED = { order: { number: 'AB-123456' }, reason: 'damaged-in-transit', photosAvailable: true, resolution: 'refund', amount: 49.99 };

/** Adds a version 3 (a trivial relabel) through the API, as an admin would. */
async function saveVersion3() {
  const v2 = (await desk.store.load('refund-request'))!;
  const v3 = { ...v2, description: 'Ask for your money back, or a replacement.' };
  expect((await send(desk, 'POST', '/api/forms/refund-request/versions', { expectedVersion: 2, definition: v3 }, 'admin')).status).toBe(201);
}

describe('the version note and toggle (#36 AC7, AC14)', () => {
  it('says a ticket on an older version is behind, and starts on the original view', async () => {
    await openTicket(2);
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    expect(toggle()).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('v1')).toBeInTheDocument();
  });

  it('shows the version 1 labels and values, then the migrated version 2, and back', async () => {
    const { user } = await openTicket(2);
    const panel = () => screen.getByRole('button', { name: 'Show migrated to latest' }).closest('.panel') as HTMLElement;

    // The original: version 1's labels, with the answers under the keys version 1 used.
    expect(within(panel()).getByText('Arrived damaged')).toBeInTheDocument();
    expect(within(panel()).queryByText('Damaged in transit')).not.toBeInTheDocument();
    expect(within(panel()).getByText('AB-123456')).toBeInTheDocument();
    expect(within(panel()).getByText('Answers as filed, against version 1.')).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);

    await user.click(toggle());
    // The migrated view: version 2's definition, the renamed field's value in its new place, the mapped option value.
    await waitFor(() => expect(toggle()).toHaveAttribute('aria-pressed', 'true'));
    expect(within(panel()).getByText('Damaged in transit')).toBeInTheDocument();
    expect(within(panel()).queryByText('Arrived damaged')).not.toBeInTheDocument();
    expect(within(panel()).getByText('AB-123456')).toBeInTheDocument();
    expect(within(panel()).getByText(/Answers migrated to version 2, for display only/)).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);

    // Nothing was saved: the stored answers still use version 1's keys.
    expect(storedAnswers(desk, 2)).toEqual({ orderNumber: 'AB-123456', reason: 'damaged', photosAvailable: true, resolution: 'refund', amount: 49.99 });
    expect(desk.db.prepare('SELECT definition_version AS v FROM tickets WHERE id = 2').get()).toEqual({ v: 1 });

    await user.click(toggle());
    expect(toggle()).toHaveAttribute('aria-pressed', 'false');
    expect(within(panel()).getByText('Arrived damaged')).toBeInTheDocument();
    expect(within(panel()).queryByText('Damaged in transit')).not.toBeInTheDocument();
  });

  it('keeps the migrated values for the next press instead of asking the server again', async () => {
    const reads: string[] = [];
    const { user } = renderApp(desk, '/tickets/2', {
      role: 'staff',
      fetch: fetchWith(desk, (request) => {
        reads.push(new URL(request.url).pathname);
        return undefined;
      }),
    });
    await screen.findByRole('button', { name: 'Show migrated to latest' });
    await user.click(toggle());
    await waitFor(() => expect(toggle()).toHaveAttribute('aria-pressed', 'true'));
    await user.click(toggle());
    const before = reads.length;
    await user.click(toggle());
    expect(toggle()).toHaveAttribute('aria-pressed', 'true');
    expect(reads).toHaveLength(before);
  });

  it('shows no note and no toggle for a ticket already on the latest version', async () => {
    for (const id of [4, 1, 3]) {
      const { unmount } = await openTicket(id);
      expect(screen.queryByText(/Submitted on version/)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Show migrated to latest' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Copy as markdown' })).toBeInTheDocument();
      if (id === 4) {
        expect(screen.getByText('v2')).toBeInTheDocument();
        expect(await axeViolations()).toEqual([]);
      }
      unmount();
    }
  });

  it('names both versions when the form has moved on again, even for a ticket on version 2', async () => {
    await saveVersion3();
    await openTicket(4); // filed on version 2, which is no longer the latest
    expect(screen.getByText('Submitted on version 2. The form is now version 3.')).toBeInTheDocument();
    expect(toggle()).toBeInTheDocument();
  });
});

describe('Copy as markdown follows the view (#36 AC7)', () => {
  it('copies the original answers, or the migrated ones, whichever is showing', async () => {
    const v1 = (await desk.store.load('refund-request', 1))!;
    const v2 = (await desk.store.load('refund-request', 2))!;
    const original = renderMarkdown(v1, JSON.parse(JSON.stringify(storedAnswers(desk, 2))), clientRegistry, { title: true });
    const migrated = renderMarkdown(v2, MIGRATED, clientRegistry, { title: true });
    expect(original).not.toBe(migrated);

    const { user } = await openTicket(2);
    await user.click(screen.getByRole('button', { name: 'Copy as markdown' }));
    await screen.findByText('Copied');
    expect(await navigator.clipboard.readText()).toBe(original);
    expect(original).toContain('Arrived damaged');

    await user.click(toggle());
    await waitFor(() => expect(toggle()).toHaveAttribute('aria-pressed', 'true'));
    // “Copied” was about the other view, so it is cleared with it.
    expect(screen.queryByText('Copied')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Copy as markdown' }));
    await screen.findByText('Copied');
    expect(await navigator.clipboard.readText()).toBe(migrated);
    expect(migrated).toContain('Damaged in transit');

    await user.click(toggle());
    await user.click(screen.getByRole('button', { name: 'Copy as markdown' }));
    await screen.findByText('Copied');
    expect(await navigator.clipboard.readText()).toBe(original);
  });
});

describe('when the migration fails', () => {
  it('shows an inline error for a gap in the version history, and the original view keeps working', async () => {
    await saveVersion3();
    desk.db.exec('PRAGMA foreign_keys = OFF'); // ticket #4 is filed on the version a test removes
    desk.db.prepare("DELETE FROM form_versions WHERE form_id = 'refund-request' AND version = 2").run();

    const { user } = await openTicket(2);
    expect(screen.getByText('Submitted on version 1. The form is now version 3.')).toBeInTheDocument();
    await user.click(toggle());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/^Couldn’t migrate this ticket to the latest version\. Version 2 of "refund-request" is missing from its history\. The original answers are still shown\.$/);

    // The original view is untouched, and a failed migration doesn't leave the toggle pressed.
    expect(toggle()).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('Arrived damaged')).toBeInTheDocument();
    expect(screen.getByText('AB-123456')).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);

    // Copy and triage still work.
    await user.click(screen.getByRole('button', { name: 'Copy as markdown' }));
    expect(await screen.findByText('Copied')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save triage' }));
    expect(await screen.findByText('Triage saved.')).toBeInTheDocument();
  });

  it('says so when the latest version can’t be loaded, and clears the message once a retry works', async () => {
    let broken = true;
    const { user } = renderApp(desk, '/tickets/2', {
      role: 'staff',
      fetch: fetchWith(desk, (request) =>
        broken && new URL(request.url).pathname === '/api/forms/refund-request'
          ? Response.json({ error: 'not-found', message: 'No such form' }, { status: 404 })
          : undefined,
      ),
    });
    await screen.findByRole('button', { name: 'Show migrated to latest' });
    await user.click(toggle());
    expect(await screen.findByRole('alert')).toHaveTextContent('Version 2 of this form is no longer stored. The original answers are still shown.');
    expect(screen.getByText('Arrived damaged')).toBeInTheDocument();

    broken = false;
    await user.click(toggle());
    await waitFor(() => expect(toggle()).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Damaged in transit')).toBeInTheDocument();
  });

  it('can still show the migrated view when the ticket’s own version is no longer stored', async () => {
    desk.db.exec('PRAGMA foreign_keys = OFF');
    desk.db.prepare("DELETE FROM form_versions WHERE form_id = 'refund-request' AND version = 1").run();
    const { user } = await openTicket(2);
    expect(screen.getByText(/Version 1 of this form is no longer stored/)).toBeInTheDocument();
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    await user.click(toggle());
    await waitFor(() => expect(toggle()).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.getByText('Damaged in transit')).toBeInTheDocument();
    expect(screen.queryByText(/is no longer stored/)).not.toBeInTheDocument();
  });
});

describe('triage is unaffected', () => {
  it('saves from the migrated view, and the migrated view stays up', async () => {
    const { user } = await openTicket(2);
    await user.click(toggle());
    await waitFor(() => expect(toggle()).toHaveAttribute('aria-pressed', 'true'));
    await user.selectOptions(screen.getByRole('combobox', { name: /Status/ }), 'in-progress');
    await user.click(screen.getByRole('button', { name: 'Save triage' }));
    expect(await screen.findByText('Triage saved.')).toBeInTheDocument();
    expect(toggle()).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Damaged in transit')).toBeInTheDocument();
    const saved = await (await send(desk, 'GET', '/api/tickets/2', undefined, 'staff')).json();
    expect(saved).toMatchObject({ status: 'in-progress', definitionVersion: 1, latestVersion: 2 });
  });
});

describe('ticket list', () => {
  it('marks tickets on an older version, e.g. “v1 of 2”', async () => {
    renderApp(desk, '/tickets', { role: 'staff' });
    await screen.findByRole('table');
    const versionOf = (id: number) => {
      const row = screen.getByRole('rowheader', { name: `#${id}` }).closest('tr')!;
      return within(row).getAllByRole('cell')[1]!.textContent;
    };
    expect(versionOf(2)).toBe('v1 of 2');
    expect(versionOf(4)).toBe('v2');
    expect(versionOf(1)).toBe('v1');
    expect(await axeViolations()).toEqual([]);
  });
});

describe('the seed (#36 AC14)', () => {
  it('has Refund request versions 1 and 2, with the migrations the library applies', async () => {
    expect((await desk.store.listVersions('refund-request')).map((version) => version.version)).toEqual([1, 2]);
    const v2 = (await desk.store.load('refund-request', 2))!;
    expect(v2.migrations).toEqual(
      expect.arrayContaining([
        { op: 'rename', from: 'orderNumber', to: 'order.number' },
        { op: 'mapValues', field: 'reason', map: { damaged: 'damaged-in-transit' } },
      ]),
    );
    const ticket = (await (await send(desk, 'GET', '/api/tickets/2', undefined, 'staff')).json()) as {
      formId: string;
      definitionVersion: number;
      values: Record<string, unknown>;
    };
    expect(ticket.definitionVersion).toBe(1);
    expect(ticket.values).toMatchObject({ orderNumber: 'AB-123456', reason: 'damaged' });
    expect((await migrateSubmission(desk.store, ticket))!.values).toEqual(MIGRATED);
  });
});
