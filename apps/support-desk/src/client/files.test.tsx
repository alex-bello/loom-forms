import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupportDesk } from '../server/app';
import { axeViolations } from '../test/axe';
import { createTestDesk, send } from '../test/desk';
import { fetchWith, renderApp } from '../test/render';
import { FakeUploadRequest } from '../test/xhr';

let desk: SupportDesk;
beforeEach(async () => {
  desk = await createTestDesk();
  FakeUploadRequest.hold = false;
  FakeUploadRequest.held = [];
});
afterEach(() => vi.restoreAllMocks());

const picker = () => document.querySelector('input[type="file"]') as HTMLInputElement;
const status = () => screen.getByRole('status');
const palette = () => within(screen.getByRole('region', { name: 'Palette' }));
const pdf = (name = 'floor-plan.pdf', content = '%PDF-1.4 hello') => new File([content], name, { type: 'application/pdf' });

/** An admin adds a File upload field to the Access request form and saves it as version 2. */
async function adminAddsFileField() {
  const admin = renderApp(desk, '/admin/forms/access-request', { role: 'admin' });
  await screen.findByRole('region', { name: 'Palette' });
  await admin.user.click(palette().getByRole('button', { name: 'File upload' }));
  await admin.user.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByText('Saved as version 2.');
  expect((await desk.store.load('access-request'))!.fields.at(-1)).toMatchObject({ type: 'file' });
  admin.unmount();
}

/** A requester fills in the Access request form up to (not including) the file. */
async function fillAccessRequest(user: ReturnType<typeof renderApp>['user']) {
  await user.selectOptions(await screen.findByRole('combobox', { name: /System/ }), 'crm');
  await user.type(screen.getByRole('textbox', { name: /Work email/ }), 'ada@example.com');
  await user.type(screen.getByRole('textbox', { name: /Why do you need access/ }), 'To check the weekly report numbers.');
}

describe('file uploads (#75)', () => {
  it('lets an admin add a file field, a requester attach a file and staff download it', async () => {
    await adminAddsFileField();

    // The requester attaches a file: the field uploads it as soon as it is chosen.
    const requester = renderApp(desk, '/new/access-request');
    await fillAccessRequest(requester.user);
    await requester.user.upload(picker(), pdf());
    await waitFor(() => expect(status()).toHaveTextContent('Uploaded floor-plan.pdf'));
    expect(await axeViolations()).toEqual([]);
    await requester.user.click(screen.getByRole('button', { name: 'Submit request' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Ticket #7 submitted' })).toBeInTheDocument();
    requester.unmount();

    // The ticket holds a reference, and the server's own copy of the file.
    const stored = (desk.db.prepare('SELECT answers FROM tickets WHERE id = 7').get() as { answers: string }).answers;
    const ref = (JSON.parse(stored) as { file1: { id: string; name: string; size: number; type: string } }).file1;
    expect(ref).toMatchObject({ name: 'floor-plan.pdf', type: 'application/pdf', size: 14 });
    expect(desk.db.prepare('SELECT COUNT(*) AS count FROM files').get()).toEqual({ count: 1 });

    // Staff see the name with a download link, and the click saves the stored bytes under the stored name.
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((blob: Blob) => (blobs.push(blob), 'blob:test'));
    URL.revokeObjectURL = vi.fn();
    const saved: Array<{ href: string; download: string }> = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push({ href: this.href, download: this.download });
    });
    const staff = renderApp(desk, '/tickets/7', { role: 'staff' });
    const link = await screen.findByRole('link', { name: 'floor-plan.pdf' });
    expect(link).toHaveAttribute('href', `/api/files/${ref.id}`);
    expect(screen.getByRole('heading', { name: 'Attachments' })).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);
    await staff.user.click(link);
    await waitFor(() => expect(saved).toEqual([{ href: 'blob:test', download: 'floor-plan.pdf' }]));
    expect(await blobs[0]!.text()).toBe('%PDF-1.4 hello');
    expect(blobs[0]!.type).toBe('application/pdf');
  });

  it('says so when a download is refused, and keeps the page', async () => {
    await adminAddsFileField();
    const requester = renderApp(desk, '/new/access-request');
    await fillAccessRequest(requester.user);
    await requester.user.upload(picker(), pdf());
    await waitFor(() => expect(status()).toHaveTextContent('Uploaded'));
    await requester.user.click(screen.getByRole('button', { name: 'Submit request' }));
    await screen.findByRole('heading', { name: 'Ticket #7 submitted' });
    requester.unmount();

    const staff = renderApp(desk, '/tickets/7', {
      role: 'staff',
      fetch: fetchWith(desk, (request) => (request.url.includes('/api/files/') ? Response.json({ error: 'not-found', message: 'No such file' }, { status: 404 }) : undefined)),
    });
    await staff.user.click(await screen.findByRole('link', { name: 'floor-plan.pdf' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t download floor-plan.pdf. No such file.');
  });

  it('shows no attachments for a ticket without files', async () => {
    renderApp(desk, '/tickets/1', { role: 'staff' });
    await screen.findByText('v1');
    expect(screen.queryByRole('heading', { name: 'Attachments' })).not.toBeInTheDocument();
  });

  it('reports progress while uploading and aborts the request when the user cancels', async () => {
    await adminAddsFileField();
    FakeUploadRequest.hold = true;
    const requester = renderApp(desk, '/new/access-request');
    await screen.findByRole('combobox', { name: /System/ });
    await requester.user.upload(picker(), pdf());
    await waitFor(() => expect(FakeUploadRequest.held).toHaveLength(1));
    expect(status()).toHaveTextContent(/Uploading floor-plan.pdf… 40%|Uploading floor-plan.pdf… 50%/);
    const request = FakeUploadRequest.held[0]!;
    await requester.user.click(screen.getByRole('button', { name: /Cancel/ }));
    expect(request.aborted).toBe(true);
    expect(desk.db.prepare('SELECT COUNT(*) AS count FROM files').get()).toEqual({ count: 0 });
    expect(document.querySelector('progress')).toBeNull();
  });

  it('shows a generic failure when the server refuses the file, and stores nothing', async () => {
    await adminAddsFileField();
    const requester = renderApp(desk, '/new/access-request');
    await screen.findByRole('combobox', { name: /System/ });
    await requester.user.upload(picker(), new File(['<script>alert(1)</script>'], 'x.html', { type: 'text/html' }));
    await waitFor(() => expect(status()).toHaveTextContent('Could not upload x.html'));
    expect(document.body).not.toHaveTextContent('not accepted');
    expect(desk.db.prepare('SELECT COUNT(*) AS count FROM files').get()).toEqual({ count: 0 });
  });

  it('refuses a file over the server’s limit', async () => {
    await adminAddsFileField();
    const requester = renderApp(desk, '/new/access-request');
    await screen.findByRole('combobox', { name: /System/ });
    await requester.user.upload(picker(), pdf('big.pdf', 'x'.repeat(5 * 1024 * 1024 + 1)));
    await waitFor(() => expect(status()).toHaveTextContent('Could not upload big.pdf'));
    expect(desk.db.prepare('SELECT COUNT(*) AS count FROM files').get()).toEqual({ count: 0 });
  });

  it('refuses a ticket that points at a file that was never uploaded', async () => {
    await adminAddsFileField();
    const response = await send(desk, 'POST', '/api/tickets', {
      formId: 'access-request',
      definitionVersion: 2,
      values: { system: 'crm', workEmail: 'ada@example.com', justification: 'To check the weekly report numbers.', file1: { id: 'x', name: 'a.pdf', size: 1, type: 'application/pdf' } },
    });
    expect(response.status).toBe(422);
  });
});

