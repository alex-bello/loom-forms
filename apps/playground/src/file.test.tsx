import { FormBuilder } from '@loom-forms/builder';
import { checkDefinition, Form, LoomFormsProvider, parseFormDef, renderMarkdown, renderText, type FormDef, type FormValues } from '@loom-forms/react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { baseUiComponents } from './adapters/baseui';
import { createFakeUpload } from './fakeUpload';
import { registries } from './registries';
import sample from './sample-form.json';
import { axeViolations } from './test/axe';

const parsed = parseFormDef(sample);
if (!parsed.success) throw new Error('The sample form is invalid');
const definition: FormDef = parsed.data;

const renderers: Array<[string, keyof typeof registries, (children: ReactNode) => ReactNode]> = [
  ['the unstyled defaults', 'default', (children) => children],
  ['the Base UI adapter', 'baseui', (children) => <LoomFormsProvider components={baseUiComponents}>{children}</LoomFormsProvider>],
];

const photo = (name = 'ada.png', size = 2048, type = 'image/png') => new File([new Uint8Array(size)], name, { type });
const picker = () => document.querySelector('input[type="file"]') as HTMLInputElement;
const status = () => document.querySelector('.lf-file-status') as HTMLElement;

afterEach(cleanup);

describe('the badge photo of the sample form', () => {
  it('passes checkDefinition', () => {
    expect(checkDefinition(definition, registries.default).filter((issue) => issue.severity === 'error')).toEqual([]);
  });

  describe.each(renderers)('with %s', (_name, renderer, wrap) => {
    const registry = registries[renderer];
    const show = (upload: ReturnType<typeof createFakeUpload> | undefined, props: Partial<Parameters<typeof Form>[0]> = {}) =>
      render(
        wrap(
          <LoomFormsProvider registry={registry} upload={upload}>
            <Form definition={definition} {...(props as object)} />
          </LoomFormsProvider>,
        ),
      );

    it('uploads through the fake uploader, with progress, and reports the reference', async () => {
      const onChange = vi.fn();
      show(createFakeUpload({ mode: 'ok', durationMs: 100 }), { onChange });
      await userEvent.setup({ applyAccept: false }).upload(picker(), photo());
      expect(status()).toHaveTextContent('Uploading ada.png');
      await waitFor(() => expect(status()).toHaveTextContent('Uploaded ada.png (2 KB)'));
      expect(onChange.mock.lastCall![0]).toMatchObject({ badge: { name: 'ada.png', size: 2048, type: 'image/png' } });
      expect(onChange.mock.lastCall![0].badge.id).toMatch(/^fake-/);
    });

    it('fails when the fake uploader is switched to fail, then retries', async () => {
      const onChange = vi.fn();
      show(createFakeUpload({ mode: 'fail', durationMs: 100 }), { onChange });
      await userEvent.setup({ applyAccept: false }).upload(picker(), photo());
      await waitFor(() => expect(status()).toHaveTextContent(/^Could not upload ada.png$/));
      expect(screen.getByRole('button', { name: /Retry/ })).toBeEnabled();
      expect(onChange.mock.calls.some(([values]) => (values as FormValues).badge)).toBe(false);
    });

    it('refuses a non-image and an oversize photo without uploading', async () => {
      const upload = vi.fn(createFakeUpload({ mode: 'ok', durationMs: 50 }));
      show(upload);
      const u = userEvent.setup({ applyAccept: false });
      await u.upload(picker(), photo('notes.txt', 10, 'text/plain'));
      expect(status()).toHaveTextContent('Upload a file of an accepted type: image/*, .heic');
      await u.upload(picker(), photo('huge.png', 3 * 1024 * 1024));
      expect(status()).toHaveTextContent('The file must be 2 MB or smaller');
      expect(upload).not.toHaveBeenCalled();
    });

    it('cancels an upload in flight', async () => {
      show(createFakeUpload({ mode: 'ok', durationMs: 5000 }));
      const u = userEvent.setup({ applyAccept: false });
      await u.upload(picker(), photo());
      await u.click(screen.getByRole('button', { name: /^Cancel/ }));
      expect(status()).toHaveTextContent('Upload of ada.png cancelled');
    });

    it('has no axe violations while uploading', async () => {
      const { container } = show(createFakeUpload({ mode: 'ok', durationMs: 5000 }));
      await userEvent.setup({ applyAccept: false }).upload(picker(), photo());
      expect(await axeViolations(container)).toEqual([]);
    });
  });
});

describe('a file answer through every output and the builder', () => {
  const values = { badge: { id: 'fake-1', name: 'ada_lovelace.png', size: 2048, type: 'image/png' } };

  it('survives parse, checkDefinition, display, text, markdown and the builder unchanged', () => {
    const registry = registries.default;
    const again = parseFormDef(JSON.parse(JSON.stringify(definition)));
    expect(again.success && again.data).toEqual(definition);

    const view = render(<Form mode="display" definition={definition} values={values} registry={registry} />);
    expect(view.getByText('ada_lovelace.png')).toHaveClass('lf-file-name');
    expect(view.getByText('(2 KB)')).toBeInTheDocument();
    view.unmount();

    expect(renderText(definition, values, registry)).toContain('Badge photo: ada_lovelace.png (2 KB)');
    expect(renderMarkdown(definition, values, registry)).toContain('- **Badge photo:** ada\\_lovelace.png (2 KB)');

    let emitted: FormDef | undefined;
    render(
      <LoomFormsProvider registry={registry}>
        <FormBuilder definition={definition} onChange={(next) => (emitted = next)} />
      </LoomFormsProvider>,
    );
    expect(emitted).toBeUndefined(); // nothing is rewritten just by opening it
    expect(screen.getAllByText('Badge photo').length).toBeGreaterThan(0);
  });

  it('is not mistaken for another value by the act of rendering: the edit form shows the file and removes it', async () => {
    const onChange = vi.fn();
    render(<Form definition={definition} initialValues={values} registry={registries.default} onChange={onChange} />);
    expect(screen.getByText('ada_lovelace.png')).toBeInTheDocument();
    await act(async () => userEvent.setup().click(screen.getByRole('button', { name: 'Remove ada_lovelace.png' })));
    expect(onChange.mock.lastCall![0]).toMatchObject({ badge: null });
  });
});
