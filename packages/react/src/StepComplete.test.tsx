import type { FileRef, FormDef } from '@loom-forms/core';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Form } from './Form';
import { axeViolations } from './test/axe';
import type { UploadFunction } from './types';

const wizard: FormDef = {
  id: 'signup',
  version: 1,
  layout: 'wizard',
  fields: [
    {
      kind: 'step',
      id: 'about',
      title: 'About you',
      fields: [
        { id: 'name', type: 'text', label: 'Name', required: true },
        { id: 'secret', type: 'text', label: 'Secret', showIf: { field: 'name', equals: 'never' } },
      ],
    },
    { kind: 'step', id: 'docs', title: 'Documents', fields: [{ id: 'scan', type: 'file', label: 'Scan' }] },
    { kind: 'step', id: 'contact', title: 'Contact', fields: [{ id: 'email', type: 'text', label: 'Email' }] },
  ],
};

const next = () => screen.getByRole('button', { name: 'Next' });
const failure = 'This step could not be completed. Please try again.';
const user = () => userEvent.setup({ applyAccept: false });

/** A callback the test settles by hand. */
function pending() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function fillName(u: ReturnType<typeof user>) {
  await u.type(screen.getByLabelText(/Name/), 'Ada');
}

describe('onStepComplete', () => {
  it('is called once with the step ID and the answers so far, without hidden fields, then moves on', async () => {
    const onStepComplete = vi.fn();
    const u = user();
    render(<Form definition={wizard} onStepComplete={onStepComplete} />);
    await fillName(u);
    await u.click(next());
    expect(onStepComplete).toHaveBeenCalledTimes(1);
    expect(onStepComplete).toHaveBeenCalledWith('about', expect.objectContaining({ name: 'Ada' }));
    expect(onStepComplete.mock.calls[0]![1]).not.toHaveProperty('secret');
    expect(await screen.findByRole('heading', { name: 'Documents' })).toBeInTheDocument();
  });

  it('is not called when the step is invalid, and the step stays', async () => {
    const onStepComplete = vi.fn();
    render(<Form definition={wizard} onStepComplete={onStepComplete} />);
    await user().click(next());
    expect(onStepComplete).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'About you' })).toBeInTheDocument();
  });

  it('is not called by Back, and not by Submit on the last step', async () => {
    const onStepComplete = vi.fn();
    const onSubmit = vi.fn();
    const u = user();
    render(<Form definition={wizard} onStepComplete={onStepComplete} onSubmit={onSubmit} />);
    await fillName(u);
    await u.click(next());
    await u.click(next());
    expect(onStepComplete).toHaveBeenCalledTimes(2);
    await u.click(screen.getByRole('button', { name: 'Back' }));
    expect(onStepComplete).toHaveBeenCalledTimes(2);
    await u.click(next());
    await u.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onStepComplete).toHaveBeenCalledTimes(3);
  });

  it('waits for an async callback: navigation is disabled meanwhile, then the next step shows', async () => {
    const run = pending();
    const onStepComplete = vi.fn(() => run.promise);
    const u = user();
    render(<Form definition={wizard} onStepComplete={onStepComplete} />);
    await fillName(u);
    await u.click(next());
    expect(next()).toBeDisabled();
    expect(screen.getByRole('heading', { name: 'About you' })).toBeInTheDocument();
    await act(async () => run.resolve());
    expect(await screen.findByRole('heading', { name: 'Documents' })).toBeInTheDocument();
    expect(onStepComplete).toHaveBeenCalledTimes(1);
  });

  it('cannot fire twice: a second Next, or Enter in a field, while it runs does nothing', async () => {
    const run = pending();
    const onStepComplete = vi.fn(() => run.promise);
    const u = user();
    render(<Form definition={wizard} onStepComplete={onStepComplete} />);
    await fillName(u);
    await u.click(next());
    await u.click(next());
    await u.type(screen.getByLabelText(/Name/), '{Enter}');
    expect(onStepComplete).toHaveBeenCalledTimes(1);
    await act(async () => run.resolve());
    await screen.findByRole('heading', { name: 'Documents' });
    expect(onStepComplete).toHaveBeenCalledTimes(1);
  });

  it('makes the fields read-only while it runs, and disables Back and the indicator', async () => {
    const run = pending();
    const onStepComplete = vi.fn().mockResolvedValueOnce(undefined).mockImplementationOnce(() => run.promise);
    const u = user();
    render(<Form definition={wizard} onStepComplete={onStepComplete} />);
    await fillName(u);
    await u.click(next());
    await screen.findByRole('heading', { name: 'Documents' });
    await u.click(next());
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /About you/ })).toBeDisabled();
    expect(next()).toBeDisabled();
    await u.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('heading', { name: 'Documents' })).toBeInTheDocument();
    await act(async () => run.resolve());
    expect(await screen.findByRole('heading', { name: 'Contact' })).toBeInTheDocument();
    expect(screen.getByLabelText(/Email/)).toBeEnabled();
  });

  it('disables the step’s fields while it runs and enables them again after a failure', async () => {
    const run = pending();
    const u = user();
    render(<Form definition={wizard} onStepComplete={() => run.promise} />);
    await fillName(u);
    await u.click(next());
    expect(screen.getByLabelText(/Name/)).toBeDisabled();
    await act(async () => run.reject(new Error('x')));
    await screen.findByRole('alert');
    expect(screen.getByLabelText(/Name/)).toBeEnabled();
  });

  it('clears the failure message when going Back', async () => {
    const onStepComplete = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('x'));
    const u = user();
    render(<Form definition={wizard} onStepComplete={onStepComplete} />);
    await fillName(u);
    await u.click(next());
    await screen.findByRole('heading', { name: 'Documents' });
    await u.click(next());
    await screen.findByRole('alert');
    await u.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps the step, shows the fixed message and focuses it when the callback rejects; the error text is never shown', async () => {
    const onStepComplete = vi.fn().mockRejectedValue(new Error('db password is hunter2'));
    const u = user();
    render(<Form definition={wizard} onStepComplete={onStepComplete} />);
    await fillName(u);
    await u.click(next());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(failure);
    expect(document.body).not.toHaveTextContent('hunter2');
    expect(alert).toHaveFocus();
    expect(screen.getByRole('heading', { name: 'About you' })).toBeInTheDocument();
    expect(screen.getByLabelText(/Name/)).toHaveValue('Ada');
    expect(next()).toBeEnabled();
  });

  it('treats a synchronous throw the same way, and a retry that succeeds clears the message', async () => {
    const onStepComplete = vi.fn().mockImplementationOnce(() => {
      throw new Error('nope');
    });
    const u = user();
    render(<Form definition={wizard} onStepComplete={onStepComplete} />);
    await fillName(u);
    await u.click(next());
    expect(await screen.findByRole('alert')).toHaveTextContent(failure);
    await u.click(next());
    expect(await screen.findByRole('heading', { name: 'Documents' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(onStepComplete).toHaveBeenCalledTimes(2);
  });

  it('takes the message from the catalog', async () => {
    const u = user();
    render(<Form definition={wizard} onStepComplete={() => Promise.reject(new Error('x'))} messages={{ stepCompleteFailed: 'Oups' }} />);
    await fillName(u);
    await u.click(next());
    expect(await screen.findByRole('alert')).toHaveTextContent('Oups');
  });

  it('has no axe violations with the error shown', async () => {
    const u = user();
    const { container } = render(<Form definition={wizard} onStepComplete={() => Promise.reject(new Error('x'))} />);
    await fillName(u);
    await u.click(next());
    await screen.findByRole('alert');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('is ignored in a standard form', async () => {
    const onStepComplete = vi.fn();
    const onSubmit = vi.fn();
    render(<Form definition={{ ...wizard, layout: 'standard', fields: [{ id: 'name', type: 'text', label: 'Name' }] }} onStepComplete={onStepComplete} onSubmit={onSubmit} />);
    await user().click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onStepComplete).not.toHaveBeenCalled();
  });
});

describe('Next while a file uploads', () => {
  function slowUpload() {
    const calls: Array<{ resolve(value: FileRef): void }> = [];
    const upload: UploadFunction = () => new Promise<FileRef>((resolve) => calls.push({ resolve }));
    return { upload, calls };
  }
  const pdf = new File([new Uint8Array(100)], 'report.pdf', { type: 'application/pdf' });

  it('blocks Next like submit: says why, focuses the field, does not call the callback; works once the upload is done', async () => {
    const up = slowUpload();
    const onStepComplete = vi.fn();
    const u = user();
    render(<Form definition={wizard} upload={up.upload} onStepComplete={onStepComplete} />);
    await fillName(u);
    await u.click(next());
    await screen.findByRole('heading', { name: 'Documents' });
    await u.upload(document.querySelector('input[type="file"]') as HTMLInputElement, pdf);
    onStepComplete.mockClear();
    await u.click(next());
    expect(screen.getByRole('heading', { name: 'Documents' })).toBeInTheDocument();
    expect(document.body).toHaveTextContent('Wait for report.pdf to finish uploading');
    expect(screen.getByRole('button', { name: /Cancel/ })).toHaveFocus();
    expect(onStepComplete).not.toHaveBeenCalled();
    await act(async () => up.calls[0]!.resolve({ id: 'f_1', name: 'report.pdf', size: 100, type: 'application/pdf' }));
    await waitFor(() => expect(document.body).toHaveTextContent('Uploaded report.pdf'));
    await u.click(next());
    expect(onStepComplete).toHaveBeenCalledWith('docs', expect.objectContaining({ scan: expect.objectContaining({ id: 'f_1' }) }));
    expect(await screen.findByRole('heading', { name: 'Contact' })).toBeInTheDocument();
  });

  it('blocks Next without a callback too', async () => {
    const up = slowUpload();
    const u = user();
    render(<Form definition={wizard} upload={up.upload} />);
    await fillName(u);
    await u.click(next());
    await u.upload(document.querySelector('input[type="file"]') as HTMLInputElement, pdf);
    await u.click(next());
    expect(screen.getByRole('heading', { name: 'Documents' })).toBeInTheDocument();
    expect(document.body).toHaveTextContent('Wait for report.pdf to finish uploading');
    await act(async () => up.calls[0]!.resolve({ id: 'f_1', name: 'report.pdf', size: 100, type: 'application/pdf' }));
    await waitFor(() => expect(document.body).toHaveTextContent('Uploaded report.pdf'));
    await u.click(next());
    expect(await screen.findByRole('heading', { name: 'Contact' })).toBeInTheDocument();
  });

  it('does not block Next on another step after the user left a step with a running upload', async () => {
    const up = slowUpload();
    const u = user();
    render(<Form definition={wizard} upload={up.upload} />);
    await fillName(u);
    await u.click(next());
    await u.upload(document.querySelector('input[type="file"]') as HTMLInputElement, pdf);
    await u.click(screen.getByRole('button', { name: 'Back' }));
    await u.click(next());
    expect(await screen.findByRole('heading', { name: 'Documents' })).toBeInTheDocument();
  });
});
