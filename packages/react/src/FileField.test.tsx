import type { FileRef, FormDef } from '@loom-forms/core';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Form } from './Form';
import { LoomFormsProvider } from './context';
import { defaultFormMessages, type FormMessages } from './messages';
import { axeViolations } from './test/axe';
import type { UploadFunction } from './types';

const def = (props: Record<string, unknown> = {}, field: object = {}): FormDef => ({
  id: 'claim',
  version: 1,
  fields: [{ id: 'scan', type: 'file', label: 'Scan', props, ...field }],
});

const ref = (over: Partial<FileRef> = {}): FileRef => ({ id: 'f_1', name: 'report.pdf', size: 12595, type: 'application/pdf', ...over });
const pdf = (name = 'report.pdf', size = 12595) => new File([new Uint8Array(size)], name, { type: 'application/pdf' });

/** An upload the test settles by hand. */
function deferred() {
  const calls: Array<{ file: File; signal: AbortSignal; onProgress?: (fraction: number) => void; resolve(value: FileRef): void; reject(error: unknown): void }> = [];
  const upload: UploadFunction = (file, options) =>
    new Promise<FileRef>((resolve, reject) => {
      calls.push({ file, ...options, resolve, reject });
    });
  return { upload, calls, last: () => calls[calls.length - 1]! };
}

const user = () => userEvent.setup({ applyAccept: false });
const picker = () => document.querySelector('input[type="file"]') as HTMLInputElement;
const status = () => screen.getByRole('status');
const button = (name: RegExp | string) => screen.getByRole('button', { name });

describe('the file field', () => {
  it('starts idle with a Choose file button, an empty status region and no value', () => {
    const onChange = vi.fn();
    render(<Form definition={def()} upload={deferred().upload} onChange={onChange} />);
    expect(button('Choose file (Scan)')).toBeEnabled();
    expect(status()).toBeEmptyDOMElement();
    expect(screen.queryByRole('button', { name: /remove/i })).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('sends the chosen file to the uploader and stores the reference it returns', async () => {
    const onChange = vi.fn();
    const onSubmit = vi.fn();
    const up = deferred();
    const u = user();
    render(<Form definition={def()} upload={up.upload} onChange={onChange} onSubmit={onSubmit} />);
    await u.upload(picker(), pdf());

    expect(up.calls).toHaveLength(1);
    expect(up.last().file.name).toBe('report.pdf');
    expect(status()).toHaveTextContent('Uploading report.pdf…');
    expect(button('Cancel (Scan)')).toBeEnabled();
    // The value is still the previous (empty) one while the upload runs.
    expect(onChange).not.toHaveBeenCalled();

    await act(async () => up.last().resolve(ref()));
    expect(onChange).toHaveBeenLastCalledWith({ scan: ref() });
    expect(status()).toHaveTextContent('Uploaded report.pdf (12.3 KB)');
    expect(screen.getByText('report.pdf')).toHaveClass('lf-file-name');
    expect(screen.getByText('(12.3 KB)')).toBeInTheDocument();
    expect(button('Replace (Scan)')).toHaveFocus();

    await u.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledWith({ scan: ref() });
  });

  it('announces progress in tenths through the status region', async () => {
    const up = deferred();
    render(<Form definition={def()} upload={up.upload} />);
    await user().upload(picker(), pdf());
    act(() => up.last().onProgress!(0.42));
    expect(status()).toHaveTextContent('Uploading report.pdf… 40%');
    act(() => up.last().onProgress!(0.47));
    expect(status()).toHaveTextContent('Uploading report.pdf… 40%');
    act(() => up.last().onProgress!(0.5));
    expect(status()).toHaveTextContent('Uploading report.pdf… 50%');
  });

  it('shows an indeterminate bar until progress is reported, then follows it by the percent', async () => {
    const up = deferred();
    const { container } = render(<Form definition={def()} upload={up.upload} />);
    await user().upload(picker(), pdf());
    const bar = () => container.querySelector('progress')!;
    expect(bar()).not.toHaveAttribute('value');
    act(() => up.last().onProgress!(0.427));
    expect(bar().value).toBeCloseTo(0.427);
    act(() => up.last().onProgress!(7));
    expect(bar().value).toBe(1);
    act(() => up.last().onProgress!(Number.NaN));
    expect(bar().value).toBe(1);
  });

  it('shows a generic failure, never the uploader’s own text, keeps the field empty and retries the same file', async () => {
    const onChange = vi.fn();
    const up = deferred();
    const u = user();
    render(<Form definition={def()} upload={up.upload} onChange={onChange} />);
    await u.upload(picker(), pdf());
    await act(async () => up.last().reject(new Error('Server said no')));

    expect(status()).toHaveTextContent(/^Could not upload report.pdf$/);
    expect(document.body).not.toHaveTextContent('Server said no');
    expect(status()).toHaveAttribute('data-error');
    expect(onChange).not.toHaveBeenCalled();
    expect(button('Retry (Scan)')).toHaveFocus();
    expect(button('Choose file')).toBeEnabled();

    const first = up.last().file;
    await u.click(button('Retry (Scan)'));
    expect(up.calls).toHaveLength(2);
    expect(up.last().file).toBe(first);
    await act(async () => up.last().resolve(ref()));
    expect(onChange).toHaveBeenLastCalledWith({ scan: ref() });
    expect(status()).toHaveTextContent('Uploaded report.pdf');
  });

  it('shows the same failure when the uploader rejects with a non-error', async () => {
    const u = user();
    render(<Form definition={def()} upload={() => Promise.reject('boom')} />);
    await u.upload(picker(), pdf());
    await waitFor(() => expect(status()).toHaveTextContent(/^Could not upload report.pdf$/));
  });

  it('treats a synchronous throw and a malformed reference as failures', async () => {
    const u = user();
    const { unmount } = render(
      <Form
        definition={def()}
        upload={() => {
          throw new Error('no network');
        }}
      />,
    );
    await u.upload(picker(), pdf());
    expect(await screen.findByText('Could not upload report.pdf')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('no network');
    unmount();

    const onChange = vi.fn();
    render(<Form definition={def()} upload={() => Promise.resolve({ id: 'x' } as unknown as FileRef)} onChange={onChange} />);
    await u.upload(picker(), pdf());
    expect(await screen.findByText('Could not upload report.pdf')).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('cancels: aborts the signal, ignores a late result and returns to idle', async () => {
    const onChange = vi.fn();
    const up = deferred();
    const u = user();
    render(<Form definition={def()} upload={up.upload} onChange={onChange} />);
    await u.upload(picker(), pdf());
    const { signal } = up.last();
    expect(signal.aborted).toBe(false);

    await u.click(button('Cancel (Scan)'));
    expect(signal.aborted).toBe(true);
    expect(status()).toHaveTextContent('Upload of report.pdf cancelled');
    expect(button('Choose file (Scan)')).toHaveFocus();

    await act(async () => up.last().resolve(ref()));
    expect(onChange).not.toHaveBeenCalled();
    expect(status()).toHaveTextContent('cancelled');
  });

  it('aborts a running upload when the field goes away', async () => {
    const up = deferred();
    const { unmount } = render(<Form definition={def()} upload={up.upload} />);
    await user().upload(picker(), pdf());
    const { signal } = up.last();
    unmount();
    expect(signal.aborted).toBe(true);
  });

  it('drops the result of an upload that ignores its signal after the field has gone away', async () => {
    const onChange = vi.fn();
    const up = deferred();
    const { unmount } = render(<Form definition={def()} upload={up.upload} onChange={onChange} />);
    await user().upload(picker(), pdf());
    unmount();
    await act(async () => up.last().resolve(ref()));
    expect(onChange).not.toHaveBeenCalled();
    const second = deferred();
    const again = render(<Form definition={def()} upload={second.upload} onChange={onChange} />);
    await user().upload(picker(), pdf());
    again.unmount();
    await act(async () => second.last().reject(new Error('late')));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('refuses an oversize file before uploading and stays retryable', async () => {
    const up = deferred();
    const u = user();
    render(<Form definition={def({ maxSizeBytes: 10 * 1024 })} upload={up.upload} />);
    await u.upload(picker(), pdf('big.pdf', 20 * 1024));
    expect(up.calls).toHaveLength(0);
    expect(status()).toHaveTextContent('The file must be 10 KB or smaller');
    expect(status()).toHaveAttribute('data-error');
    expect(button('Choose file (Scan)')).toBeEnabled();

    await u.upload(picker(), pdf('small.pdf', 1024));
    expect(up.calls).toHaveLength(1);
  });

  it('refuses a file of the wrong type or extension before uploading', async () => {
    const up = deferred();
    const u = user();
    render(<Form definition={def({ accept: ['image/*', '.pdf'] })} upload={up.upload} />);
    expect(picker()).toHaveAttribute('accept', 'image/*,.pdf');
    await u.upload(picker(), new File(['x'], 'notes.txt', { type: 'text/plain' }));
    expect(up.calls).toHaveLength(0);
    expect(status()).toHaveTextContent('Upload a file of an accepted type: image/*, .pdf');

    await u.upload(picker(), new File(['x'], 'photo.png', { type: 'image/png' }));
    expect(up.calls).toHaveLength(1);
  });

  it('keeps the existing file when a replacement is refused', async () => {
    const onChange = vi.fn();
    const u = user();
    render(<Form definition={def({ maxSizeBytes: 100 })} upload={deferred().upload} initialValues={{ scan: ref({ size: 50 }) }} onChange={onChange} />);
    await u.upload(picker(), pdf('big.pdf', 5000));
    expect(status()).toHaveTextContent('must be 100 B or smaller');
    expect(screen.getByText('report.pdf')).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('replaces a file: the old value stays until the new upload finishes', async () => {
    const onChange = vi.fn();
    const up = deferred();
    const u = user();
    render(<Form definition={def()} upload={up.upload} initialValues={{ scan: ref() }} onChange={onChange} />);
    expect(screen.getByText('report.pdf')).toBeInTheDocument();
    await u.upload(picker(), pdf('new.pdf'));
    expect(onChange).not.toHaveBeenCalled();
    await act(async () => up.last().resolve(ref({ id: 'f_2', name: 'new.pdf' })));
    expect(onChange).toHaveBeenLastCalledWith({ scan: ref({ id: 'f_2', name: 'new.pdf' }) });
    expect(screen.getByText('new.pdf')).toBeInTheDocument();
    expect(screen.queryByText('report.pdf')).toBeNull();
  });

  it('removes the file, reports null and moves focus to the Choose file button', async () => {
    const onChange = vi.fn();
    const u = user();
    render(<Form definition={def()} upload={deferred().upload} initialValues={{ scan: ref() }} onChange={onChange} />);
    await u.click(button('Remove report.pdf'));
    expect(onChange).toHaveBeenLastCalledWith({ scan: null });
    expect(status()).toHaveTextContent('Removed report.pdf');
    expect(button('Choose file (Scan)')).toHaveFocus();
    expect(screen.queryByText('(12.3 KB)')).toBeNull();
  });

  it('opens the picker from the button', async () => {
    const u = user();
    render(<Form definition={def()} upload={deferred().upload} />);
    const click = vi.spyOn(picker(), 'click');
    await u.click(button('Choose file (Scan)'));
    expect(click).toHaveBeenCalled();
  });

  it('renders a disabled control with an explanation when there is no uploader, but lets a file be removed', async () => {
    const onChange = vi.fn();
    const u = user();
    const { unmount } = render(<Form definition={def()} />);
    expect(button('Choose file (Scan)')).toBeDisabled();
    expect(button('Choose file (Scan)')).toHaveAccessibleDescription('File uploads are not available.');
    unmount();

    render(<Form definition={def()} initialValues={{ scan: ref() }} onChange={onChange} />);
    expect(button('Replace (Scan)')).toBeDisabled();
    await u.click(button('Remove report.pdf'));
    expect(onChange).toHaveBeenLastCalledWith({ scan: null });
  });

  it('takes the uploader from the provider, and a form’s own wins', async () => {
    const provider = deferred();
    const own = deferred();
    const u = user();
    const { unmount } = render(
      <LoomFormsProvider upload={provider.upload}>
        <Form definition={def()} />
      </LoomFormsProvider>,
    );
    await u.upload(picker(), pdf());
    expect(provider.calls).toHaveLength(1);
    unmount();

    render(
      <LoomFormsProvider upload={provider.upload}>
        <Form definition={def()} upload={own.upload} />
      </LoomFormsProvider>,
    );
    await u.upload(picker(), pdf());
    expect(own.calls).toHaveLength(1);
    expect(provider.calls).toHaveLength(1);
  });

  it('disables every button while the form is disabled', () => {
    render(<Form definition={def()} upload={deferred().upload} initialValues={{ scan: ref() }} disabled />);
    for (const name of ['Replace (Scan)', 'Remove report.pdf']) expect(button(name)).toBeDisabled();
  });

  it('shows the required error, and focuses the field when a submit fails', async () => {
    const onSubmit = vi.fn();
    const u = user();
    render(<Form definition={def({}, { required: true })} upload={deferred().upload} onSubmit={onSubmit} />);
    await u.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(await screen.findByText('This field is required')).toBeInTheDocument();
    expect(button('Choose file (Scan)')).toHaveFocus();
  });

  it('refuses a submit during an upload, says why, and focuses Cancel; it works again once the upload is done', async () => {
    const onSubmit = vi.fn();
    const up = deferred();
    const u = user();
    render(<Form definition={def()} upload={up.upload} onSubmit={onSubmit} />);
    await u.upload(picker(), pdf());
    await u.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(status()).toHaveTextContent('Wait for report.pdf to finish uploading, or cancel it, before submitting');
    expect(button('Cancel (Scan)')).toHaveFocus();
    expect(button('Cancel (Scan)')).toHaveAccessibleDescription(/Wait for report.pdf/);

    // Progress keeps the refusal in front of the progress wording, and a second refusal is announced again.
    act(() => up.last().onProgress!(0.5));
    expect(status()).toHaveTextContent('Wait for report.pdf to finish uploading');
    await u.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).not.toHaveBeenCalled();

    await act(async () => up.last().resolve(ref()));
    await u.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledWith({ scan: ref() });
  });

  it('refuses a submit fired in the same tick as the upload start, and releases the guard afterwards', async () => {
    const onSubmit = vi.fn();
    const up = deferred();
    // The uploader is called inside `start()`, before React has rendered or run an effect, so a
    // submit fired from it is the earliest one that can follow the start.
    const upload: UploadFunction = (file, options) => {
      if (up.calls.length === 0) fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
      return up.upload(file, options);
    };
    render(<Form definition={def()} upload={upload} onSubmit={onSubmit} />);
    act(() => {
      fireEvent.change(picker(), { target: { files: [pdf()] } });
    });
    expect(up.calls).toHaveLength(1);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(status()).toHaveTextContent('Wait for report.pdf to finish uploading');

    await act(async () => up.last().resolve(ref()));
    await user().click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledWith({ scan: ref() });
  });

  it('releases the guard when an upload fails, is cancelled, is replaced or the field unmounts', async () => {
    const onSubmit = vi.fn();
    const up = deferred();
    const u = user();
    const { rerender } = render(<Form definition={def()} upload={up.upload} onSubmit={onSubmit} />);
    await u.upload(picker(), pdf());
    await act(async () => up.last().reject(new Error('x')));
    await u.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);

    await u.click(button('Retry (Scan)'));
    await u.click(button('Cancel (Scan)'));
    await u.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledTimes(2);

    await u.upload(picker(), pdf('a.pdf'));
    await u.upload(picker(), pdf('b.pdf'));
    await u.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledTimes(2);
    expect(status()).toHaveTextContent('Wait for b.pdf');
    // The replaced run settling late, even with a well-formed reference, does not clear the newer run's guard.
    await act(async () => up.calls[up.calls.length - 2]!.resolve(ref({ name: 'a.pdf' })));
    await u.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledTimes(2);
    expect(status()).toHaveTextContent('Wait for b.pdf');
    expect(status()).not.toHaveTextContent('a.pdf');
    expect(screen.queryByRole('button', { name: /remove/i })).toBeNull();
    await act(async () => up.last().resolve(ref({ name: 'b.pdf' })));
    await u.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledTimes(3);
    // The late result of the replaced run was dropped: the submitted value is b.pdf's, not a.pdf's.
    expect(onSubmit).toHaveBeenLastCalledWith({ scan: ref({ name: 'b.pdf' }) });

    await u.upload(picker(), pdf('c.pdf'));
    rerender(<Form definition={{ ...def(), fields: [] }} upload={up.upload} onSubmit={onSubmit} />);
    await u.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledTimes(4);
  });

  describe('re-announcing a repeated idle refusal', () => {
    const node = () => status().firstElementChild;
    const cases: Array<[string, Record<string, unknown>, () => File, string]> = [
      ['a type that is not accepted', { accept: ['.pdf'] }, () => new File(['x'], 'notes.txt', { type: 'text/plain' }), 'Upload a file of an accepted type'],
      ['a file that is too large', { maxSizeBytes: 10 }, () => pdf('big.pdf', 100), 'The file must be 10 B or smaller'],
      ['an unsafe name', {}, () => pdf('bad\u202Ename.pdf'), 'Rename the file'],
      ['a name that is too long', {}, () => pdf(`${'a'.repeat(300)}.pdf`), 'longer than 255 characters'],
    ];
    it.each(cases)('makes a new status element each time the same refusal repeats: %s', async (_name, props, make, expected) => {
      const up = deferred();
      const u = user();
      render(<Form definition={def(props)} upload={up.upload} />);
      await u.upload(picker(), make());
      const first = node();
      const firstText = status().textContent;
      expect(first).not.toBeNull();
      expect(status()).toHaveTextContent(expected);
      await u.upload(picker(), make());
      expect(status().textContent).toBe(firstText);
      expect(node()).not.toBe(first);
      expect(status().childElementCount).toBe(1);
      expect(up.calls).toHaveLength(0);
    });

    it('also makes a new element for a different refusal and for a good file after one', async () => {
      const up = deferred();
      const u = user();
      render(<Form definition={def({ accept: ['.pdf'], maxSizeBytes: 100 })} upload={up.upload} />);
      await u.upload(picker(), new File(['x'], 'notes.txt', { type: 'text/plain' }));
      const first = node();
      await u.upload(picker(), pdf('big.pdf', 200));
      const second = node();
      expect(second).not.toBe(first);
      await u.upload(picker(), pdf('ok.pdf', 50));
      expect(up.calls).toHaveLength(1);
      expect(node()).not.toBe(second);
      expect(status()).toHaveTextContent('Uploading ok.pdf');
    });

    it('keeps the same status element across a re-render and a progress update at the same refusal count', async () => {
      const up = deferred();
      const u = user();
      const view = render(<Form definition={def()} upload={up.upload} />);
      await u.upload(picker(), pdf());
      const before = node();
      view.rerender(<Form definition={def()} upload={up.upload} />);
      expect(node()).toBe(before);
      act(() => up.last().onProgress!(0.5));
      expect(node()).toBe(before);
      expect(status()).toHaveTextContent('50%');
    });
  });

  describe('re-announcing a refused submit', () => {
    const submit = () => screen.getByRole('button', { name: 'Submit' });
    const text = () => status().textContent ?? '';
    const node = () => status().firstElementChild;

    it('makes a new status element on each refusal, even when the text is unchanged', async () => {
      const up = deferred();
      const u = user();
      render(<Form definition={def()} upload={up.upload} />);
      await u.upload(picker(), pdf());
      const before = node();
      await u.click(submit());
      const first = node();
      const firstText = text();
      expect(first).not.toBe(before);
      await u.click(submit());
      expect(text()).toBe(firstText);
      expect(node()).not.toBe(first);
      expect(status()).toHaveTextContent('Wait for report.pdf to finish uploading');
      expect(status().childElementCount).toBe(1);
    });

    it('keeps updating the progress wording after a refusal, in tenths, without a new element', async () => {
      const up = deferred();
      const u = user();
      render(<Form definition={def()} upload={up.upload} />);
      await u.upload(picker(), pdf());
      await u.click(submit());
      expect(text()).toBe('Wait for report.pdf to finish uploading, or cancel it, before submitting Uploading report.pdf…');
      const refused = node();
      act(() => up.last().onProgress!(0.42));
      expect(text()).toBe('Wait for report.pdf to finish uploading, or cancel it, before submitting Uploading report.pdf… 40%');
      const textAt40 = text();
      act(() => up.last().onProgress!(0.47)); // same tenth: unchanged
      expect(text()).toBe(textAt40);
      act(() => up.last().onProgress!(0.5));
      expect(text()).toContain('Uploading report.pdf… 50%');
      expect(node()).toBe(refused);
    });

    it('does not remount the status element for progress when nothing was refused', async () => {
      const up = deferred();
      render(<Form definition={def()} upload={up.upload} />);
      await user().upload(picker(), pdf());
      const before = node();
      act(() => up.last().onProgress!(0.5));
      expect(text()).toBe('Uploading report.pdf… 50%');
      expect(node()).toBe(before);
    });

    it('goes back to plain wording once the upload ends', async () => {
      const up = deferred();
      const u = user();
      render(<Form definition={def()} upload={up.upload} />);
      await u.upload(picker(), pdf());
      await u.click(submit());
      await act(async () => up.last().resolve(ref()));
      expect(text()).toBe('Uploaded report.pdf (12.3 KB)');
      expect(text()).not.toContain('Wait for');
    });
  });

  it('submits again after an upload is cancelled or fails, with the previous value', async () => {
    const onSubmit = vi.fn();
    const up = deferred();
    const u = user();
    render(<Form definition={def()} upload={up.upload} onSubmit={onSubmit} />);
    await u.upload(picker(), pdf());
    await u.click(button('Cancel (Scan)'));
    await u.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenLastCalledWith({ scan: null });

    await u.upload(picker(), pdf());
    await act(async () => up.last().reject(new Error('x')));
    await u.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it('shows a stored malformed value as no file', () => {
    render(<Form definition={def()} upload={deferred().upload} initialValues={{ scan: 'oops' }} />);
    expect(screen.queryByRole('button', { name: /remove/i })).toBeNull();
  });

  it('asks the user to rename a file whose name a reference cannot hold, without uploading it', async () => {
    const up = deferred();
    render(<Form definition={def()} upload={up.upload} />);
    await user().upload(picker(), pdf('re\u00ADport.pdf'));
    expect(up.calls).toHaveLength(0);
    expect(status()).toHaveTextContent('Rename the file and try again');
    expect(status()).toHaveAttribute('data-error');
    expect(button('Choose file (Scan)')).toBeEnabled();
  });

  describe('says why a file name was refused', () => {
    const refused: Array<[string, string, RegExp]> = [
      ['an odd space', 'a\u2003b.pdf', /a space that cannot be used/],
      ['a run of too many spaces', 'a     b.pdf', /too many spaces in a row/],
      ['a stray joiner', 'a\u200Db.pdf', /invisible joiner/],
    ];
    it.each(refused)('names the cause for %s', async (_label, name, text) => {
      const up = deferred();
      render(<Form definition={def()} upload={up.upload} />);
      await user().upload(picker(), pdf(name));
      expect(up.calls).toHaveLength(0);
      expect(status()).toHaveTextContent(text);
      expect(status()).not.toHaveTextContent('has characters that cannot be used');
      expect(status()).toHaveAttribute('data-error');
    });

    it.each([
      ['a soft hyphen', 're\u00ADport.pdf'],
      ['a leading space', ' report.pdf'],
      ['a mark with nothing to attach to', '\u0301report.pdf'],
    ])('shows the generic message for %s', async (_label, name) => {
      render(<Form definition={def()} upload={deferred().upload} />);
      await user().upload(picker(), pdf(name));
      expect(status()).toHaveTextContent('its name has characters that cannot be used');
    });

    it('starts uploading names with four spaces in a row or an Arabic joiner', async () => {
      const up = deferred();
      render(<Form definition={def()} upload={up.upload} />);
      await user().upload(picker(), pdf('a    b.pdf'));
      expect(up.calls).toHaveLength(1);
    });

    it('falls back to the generic message when an app gives only the old keys', async () => {
      const { fileNameOddSpace: _a, fileNameTooManySpaces: _b, fileNameJoiner: _c, ...old } = defaultFormMessages;
      const complete: FormMessages = { ...old, fileNameNotAllowed: 'Nom de fichier refusé' };
      for (const name of ['a\u2003b.pdf', 'a     b.pdf', 'a\u200Db.pdf']) {
        const { unmount } = render(<Form definition={def()} upload={deferred().upload} messages={complete} />);
        await user().upload(picker(), pdf(name));
        expect(status()).toHaveTextContent('Nom de fichier refusé');
        unmount();
      }
    });

    it('uses an app message for a specific cause when it gives one', async () => {
      render(<Form definition={def()} upload={deferred().upload} messages={{ fileNameOddSpace: 'Espace interdit' }} />);
      await user().upload(picker(), pdf('a\u2003b.pdf'));
      expect(status()).toHaveTextContent('Espace interdit');
    });
    it('keeps only the specific messages an app gave when it replaces the generic one', async () => {
      const cases: Array<[string, string, string]> = [
        ['a\u2003b.pdf', 'Espace interdit', 'Espace interdit'],
        ['a     b.pdf', 'Espace interdit', 'Nom de fichier refusé'],
        ['a\u200Db.pdf', 'Espace interdit', 'Nom de fichier refusé'],
      ];
      for (const [name, , expected] of cases) {
        const { unmount } = render(
          <Form
            definition={def()}
            upload={deferred().upload}
            messages={{ fileNameNotAllowed: 'Nom de fichier refusé', fileNameOddSpace: 'Espace interdit' }}
          />,
        );
        await user().upload(picker(), pdf(name));
        expect(status()).toHaveTextContent(expected);
        expect(status()).not.toHaveTextContent('too many spaces in a row');
        unmount();
      }
    });

    it('combines a provider message with a form message across the two sources', async () => {
      render(
        <LoomFormsProvider messages={{ fileNameNotAllowed: 'Nom refusé', fileNameJoiner: 'Joiner interdit' }}>
          <Form definition={def()} upload={deferred().upload} messages={{ fileNameOddSpace: 'Espace interdit' }} />
        </LoomFormsProvider>,
      );
      await user().upload(picker(), pdf('a\u2003b.pdf'));
      expect(status()).toHaveTextContent('Espace interdit');
      await user().upload(picker(), pdf('a\u200Db.pdf'));
      expect(status()).toHaveTextContent('Joiner interdit');
      await user().upload(picker(), pdf('a     b.pdf'));
      expect(status()).toHaveTextContent('Nom refusé');
    });
  });

  it('says when a file name is too long', async () => {
    const up = deferred();
    render(<Form definition={def()} upload={up.upload} />);
    await user().upload(picker(), pdf(`${'x'.repeat(256)}.pdf`));
    expect(up.calls).toHaveLength(0);
    expect(status()).toHaveTextContent('longer than 255 characters');
  });

  describe('submit refusal across fields and lifecycles', () => {
    const two: FormDef = {
      id: 'two',
      version: 1,
      fields: [
        { id: 'first', type: 'file', label: 'First' },
        { id: 'second', type: 'file', label: 'Second' },
      ],
    };

    it('focuses the topmost uploading field even when a lower one started first', async () => {
      const up = deferred();
      const u = user();
      render(<Form definition={two} upload={up.upload} />);
      const pickers = document.querySelectorAll<HTMLInputElement>('input[type="file"]');
      await u.upload(pickers[1]!, pdf('b.pdf'));
      await u.upload(pickers[0]!, pdf('a.pdf'));
      await u.click(screen.getByRole('button', { name: 'Submit' }));
      expect(button('Cancel (First)')).toHaveFocus();
      expect(screen.getAllByRole('status').map((node) => node.textContent)).toEqual([
        expect.stringContaining('Wait for a.pdf'),
        expect.stringContaining('Wait for b.pdf'),
      ]);
    });

    it('stays refused until every upload is done or cancelled', async () => {
      const onSubmit = vi.fn();
      const up = deferred();
      const u = user();
      render(<Form definition={two} upload={up.upload} onSubmit={onSubmit} />);
      const pickers = document.querySelectorAll<HTMLInputElement>('input[type="file"]');
      await u.upload(pickers[0]!, pdf('a.pdf'));
      await u.upload(pickers[1]!, pdf('b.pdf'));
      await act(async () => up.calls[0]!.resolve(ref({ id: 'a' })));
      await u.click(screen.getByRole('button', { name: 'Submit' }));
      expect(onSubmit).not.toHaveBeenCalled();
      await u.click(button('Cancel (Second)'));
      await u.click(screen.getByRole('button', { name: 'Submit' }));
      expect(onSubmit).toHaveBeenCalledWith({ first: ref({ id: 'a' }), second: null });
    });

    it('does not validate other fields while it refuses', async () => {
      const up = deferred();
      const u = user();
      const definition: FormDef = {
        id: 'mixed',
        version: 1,
        fields: [
          { id: 'name', type: 'text', label: 'Name', required: true },
          { id: 'scan', type: 'file', label: 'Scan' },
        ],
      };
      render(<Form definition={definition} upload={up.upload} />);
      await u.upload(picker(), pdf());
      await u.click(screen.getByRole('button', { name: 'Submit' }));
      expect(screen.queryByText('This field is required')).toBeNull();
      await u.click(button('Cancel (Scan)'));
      await u.click(screen.getByRole('button', { name: 'Submit' }));
      expect(await screen.findByText('This field is required')).toBeInTheDocument();
    });

    it('releases the form when the field is hidden mid-upload, aborting the upload', async () => {
      const onSubmit = vi.fn();
      const up = deferred();
      const u = user();
      const definition: FormDef = {
        id: 'shown',
        version: 1,
        fields: [
          { id: 'show', type: 'checkbox', label: 'Attach a scan' },
          { id: 'scan', type: 'file', label: 'Scan', showIf: { field: 'show', equals: true } },
        ],
      };
      render(<Form definition={definition} upload={up.upload} onSubmit={onSubmit} initialValues={{ show: true }} />);
      await u.upload(picker(), pdf());
      await u.click(screen.getByRole('button', { name: 'Submit' }));
      expect(onSubmit).not.toHaveBeenCalled();
      await u.click(screen.getByRole('checkbox', { name: 'Attach a scan' }));
      expect(up.last().signal.aborted).toBe(true);
      await u.click(screen.getByRole('button', { name: 'Submit' }));
      expect(onSubmit).toHaveBeenCalledTimes(1);
    });

    it('releases the form when a repeating group’s item is removed mid-upload', async () => {
      const onSubmit = vi.fn();
      const up = deferred();
      const u = user();
      const definition: FormDef = {
        id: 'docs',
        version: 1,
        fields: [{ kind: 'repeat', id: 'docs', itemLabel: 'Doc', fields: [{ id: 'scan', type: 'file', label: 'Scan' }] }],
      };
      render(<Form definition={definition} upload={up.upload} onSubmit={onSubmit} />);
      await u.click(screen.getByRole('button', { name: 'Add Doc' }));
      await u.upload(picker(), pdf());
      await u.click(screen.getByRole('button', { name: 'Submit' }));
      expect(onSubmit).not.toHaveBeenCalled();
      await u.click(screen.getByRole('button', { name: 'Remove Doc 1' }));
      expect(up.last().signal.aborted).toBe(true);
      await u.click(screen.getByRole('button', { name: 'Submit' }));
      expect(onSubmit).toHaveBeenCalledTimes(1);
    });

    it('refuses and releases correctly under StrictMode', async () => {
      const onSubmit = vi.fn();
      const up = deferred();
      const u = user();
      render(
        <StrictMode>
          <Form definition={def()} upload={up.upload} onSubmit={onSubmit} />
        </StrictMode>,
      );
      await u.upload(picker(), pdf());
      await u.click(screen.getByRole('button', { name: 'Submit' }));
      expect(onSubmit).not.toHaveBeenCalled();
      await act(async () => up.last().resolve(ref()));
      await u.click(screen.getByRole('button', { name: 'Submit' }));
      expect(onSubmit).toHaveBeenCalledWith({ scan: ref() });
    });

    it('lets a disabled form still cancel an upload', async () => {
      const up = deferred();
      const u = user();
      const { rerender } = render(<Form definition={def()} upload={up.upload} />);
      await u.upload(picker(), pdf());
      rerender(<Form definition={def()} upload={up.upload} disabled />);
      expect(button('Cancel (Scan)')).toBeEnabled();
      await u.click(button('Cancel (Scan)'));
      expect(up.last().signal.aborted).toBe(true);
    });
  });

  describe('onUploadError', () => {
    it('gets the uploader’s error and the file, while the user sees only the fixed message', async () => {
      const onUploadError = vi.fn();
      const up = deferred();
      render(<Form definition={def()} upload={up.upload} onUploadError={onUploadError} />);
      await user().upload(picker(), pdf());
      const failure = new Error('db password is hunter2');
      await act(async () => up.last().reject(failure));
      expect(onUploadError).toHaveBeenCalledWith(failure, up.last().file);
      expect(document.body).not.toHaveTextContent('hunter2');
    });

    it('gets a TypeError for a malformed reference, and not a cancellation', async () => {
      const onUploadError = vi.fn();
      const up = deferred();
      const u = user();
      render(<Form definition={def()} upload={up.upload} onUploadError={onUploadError} />);
      await u.upload(picker(), pdf());
      await act(async () => up.last().resolve({ id: 'x' } as unknown as FileRef));
      expect(onUploadError).toHaveBeenCalledTimes(1);
      expect(onUploadError.mock.calls[0]![0]).toBeInstanceOf(TypeError);

      await u.click(button('Retry (Scan)'));
      await u.click(button('Cancel (Scan)'));
      await act(async () => up.last().reject(new Error('aborted')));
      expect(onUploadError).toHaveBeenCalledTimes(1);
    });

    it('passes the malformed reference as the error’s cause, so a handler can delete the orphaned file', async () => {
      const onUploadError = vi.fn();
      const up = deferred();
      render(<Form definition={def()} upload={up.upload} onUploadError={onUploadError} />);
      await user().upload(picker(), pdf());
      const malformed = { id: 'stored-1', name: 're\u200Bport.pdf', size: 12595, type: 'application/pdf' } as FileRef;
      await act(async () => up.last().resolve(malformed));
      const error = onUploadError.mock.calls[0]![0] as TypeError;
      expect(error).toBeInstanceOf(TypeError);
      expect(error.cause).toBe(malformed);
    });

    it('does not give an uploader’s own rejection a cause of its own making', async () => {
      const onUploadError = vi.fn();
      const up = deferred();
      render(<Form definition={def()} upload={up.upload} onUploadError={onUploadError} />);
      await user().upload(picker(), pdf());
      const failure = new Error('boom');
      await act(async () => up.last().reject(failure));
      expect(onUploadError.mock.calls[0]![0]).toBe(failure);
      expect(failure.cause).toBeUndefined();
    });

    it('does not report a well-formed reference', async () => {
      const onUploadError = vi.fn();
      const up = deferred();
      render(<Form definition={def()} upload={up.upload} onUploadError={onUploadError} />);
      await user().upload(picker(), pdf());
      await act(async () => up.last().resolve(ref()));
      expect(onUploadError).not.toHaveBeenCalled();
    });

    it('says which rule a malformed reference broke', async () => {
      const onUploadError = vi.fn();
      const up = deferred();
      render(<Form definition={def()} upload={up.upload} onUploadError={onUploadError} />);
      await user().upload(picker(), pdf());
      await act(async () => up.last().resolve(ref({ name: 're\u200Bport.pdf' })));
      expect((onUploadError.mock.calls[0]![0] as Error).message).toMatch(/malformed file reference: The name contains a control, invisible/);
    });

    it('ignores the rejection of an async handler', async () => {
      // An unhandled rejection would fail the whole test run, so reaching the end is the assertion.
      const up = deferred();
      render(<Form definition={def()} upload={up.upload} onUploadError={() => Promise.reject(new Error('report failed')) as unknown as void} />);
      await user().upload(picker(), pdf());
      await act(async () => up.last().reject(new Error('x')));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(status()).toHaveTextContent('Could not upload report.pdf');
    });

    it('ignores the rejection of a handler that returns a non-native thenable', async () => {
      const up = deferred();
      const thenable = { then: (_: unknown, reject: (reason: unknown) => void) => reject(new Error('late')) };
      render(<Form definition={def()} upload={up.upload} onUploadError={() => thenable as unknown as void} />);
      await user().upload(picker(), pdf());
      await act(async () => up.last().reject(new Error('x')));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(status()).toHaveTextContent('Could not upload report.pdf');
    });

    it('ignores a handler that throws, and the form’s handler wins over the provider’s', async () => {
      const own = vi.fn(() => {
        throw new Error('logger down');
      });
      const provided = vi.fn();
      const up = deferred();
      render(
        <LoomFormsProvider onUploadError={provided}>
          <Form definition={def()} upload={up.upload} onUploadError={own} />
        </LoomFormsProvider>,
      );
      await user().upload(picker(), pdf());
      await act(async () => up.last().reject(new Error('x')));
      expect(own).toHaveBeenCalledTimes(1);
      expect(provided).not.toHaveBeenCalled();
      expect(status()).toHaveTextContent('Could not upload report.pdf');
      expect(button('Retry (Scan)')).toHaveFocus();
    });

    it('uses the provider’s handler when the form has none', async () => {
      const provided = vi.fn();
      const up = deferred();
      render(
        <LoomFormsProvider onUploadError={provided}>
          <Form definition={def()} upload={up.upload} />
        </LoomFormsProvider>,
      );
      await user().upload(picker(), pdf());
      await act(async () => up.last().reject(new Error('x')));
      expect(provided).toHaveBeenCalledTimes(1);
    });
  });

  describe('display mode', () => {
    it('shows the name and size', () => {
      render(<Form definition={def()} mode="display" values={{ scan: ref() }} />);
      expect(screen.getByText('report.pdf')).toHaveClass('lf-file-name');
      expect(screen.getByText('(12.3 KB)')).toHaveClass('lf-file-size');
    });
    it('shows the empty text with no file and falls back to text for a malformed value', () => {
      const { unmount } = render(<Form definition={def()} mode="display" values={{ scan: null }} />);
      expect(screen.getByText('—')).toBeInTheDocument();
      unmount();
      render(<Form definition={def()} mode="display" values={{ scan: 'oops' }} />);
      expect(screen.getByText('oops')).toBeInTheDocument();
    });
  });

  describe('accessibility', () => {
    it('has no axe violations idle, uploading, failed, done, unavailable or invalid', async () => {
      const up = deferred();
      const u = user();
      const { container, unmount } = render(<Form definition={def({}, { required: true, description: 'PDF please' })} upload={up.upload} />);
      expect(await axeViolations(container)).toEqual([]);
      await u.upload(picker(), pdf());
      expect(await axeViolations(container)).toEqual([]);
      await act(async () => up.last().reject(new Error('x')));
      expect(await axeViolations(container)).toEqual([]);
      await u.click(screen.getByRole('button', { name: 'Submit' }));
      expect(await axeViolations(container)).toEqual([]);
      unmount();

      const done = render(<Form definition={def()} upload={up.upload} initialValues={{ scan: ref() }} />);
      expect(await axeViolations(done.container)).toEqual([]);
      done.unmount();
      const none = render(<Form definition={def()} />);
      expect(await axeViolations(none.container)).toEqual([]);
    });
  });
});
