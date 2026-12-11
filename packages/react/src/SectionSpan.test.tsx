import type { FormDef } from '@loom-forms/core';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Form } from './Form';
import type { DisplaySectionProps, SectionProps } from './types';

const leaf = (id: string, extra: object = {}) => ({ id, type: 'text', label: id.toUpperCase(), ...extra }) as const;
const section = (id: string, extra: object, fields: unknown[]) => ({ kind: 'section', id, title: id, ...extra, fields }) as never;
const values = { a: 'va', b: 'vb', c: 'vc', d: 'vd' };

const spanOfSection = (container: HTMLElement, id: string) =>
  (container.querySelector(`[data-section="${id}"]`) as HTMLElement).style.getPropertyValue('--lf-span');
const colsOf = (container: HTMLElement, id: string) => (container.querySelector(`[data-section="${id}"]`) as HTMLElement).getAttribute('data-columns');
const fieldSpan = (label: string) => (screen.getByLabelText(label).closest('.lf-field') as HTMLElement).style.getPropertyValue('--lf-span');
const displaySpan = (label: string) => (screen.getByText(label).closest('.lf-display-field') as HTMLElement).style.getPropertyValue('--lf-span');

const topLevel = (span?: number, formColumns: number | null = 4): FormDef => ({
  id: 'f',
  version: 1,
  ...(formColumns === null ? {} : { columns: formColumns }),
  fields: [section('s', { columns: 3, ...(span === undefined ? {} : { span }) }, [leaf('a', { span: 3 }), leaf('b')])],
});

describe('section span in edit mode', () => {
  it('takes span columns of a four-column form, and lays its children out in its own columns', () => {
    const { container } = render(<Form definition={topLevel(2)} />);
    expect(spanOfSection(container, 's')).toBe('2');
    expect(colsOf(container, 's')).toBe('3');
    expect((container.querySelector('[data-section="s"] .lf-section-body') as HTMLElement).style.getPropertyValue('--lf-columns')).toBe('3');
    expect(fieldSpan('A')).toBe('3');
  });

  it('takes a full row of the parent without a span, at every level', () => {
    const { container } = render(<Form definition={topLevel(undefined, 4)} />);
    expect(spanOfSection(container, 's')).toBe('4');
  });

  it('is one column (no --lf-span) in a form without columns, whatever its span', () => {
    for (const span of [undefined, 3]) {
      const { container, unmount } = render(<Form definition={topLevel(span, null)} />);
      expect(spanOfSection(container, 's')).toBe('');
      unmount();
    }
  });

  it('clamps to the form columns', () => {
    const { container } = render(<Form definition={topLevel(4, 2)} />);
    expect(spanOfSection(container, 's')).toBe('2');
  });

  it('clamps a nested span to its immediate parent, and defaults to the parent full width', () => {
    const definition: FormDef = {
      id: 'f',
      version: 1,
      columns: 4,
      fields: [
        section('outer', { columns: 3 }, [
          section('wide', { span: 4, columns: 2 }, [leaf('a')]),
          section('two', { span: 2 }, [leaf('b')]),
          section('full', {}, [leaf('c')]),
        ]),
      ],
    };
    const { container } = render(<Form definition={definition} />);
    expect(spanOfSection(container, 'outer')).toBe('4');
    expect(spanOfSection(container, 'wide')).toBe('3');
    expect(spanOfSection(container, 'two')).toBe('2');
    expect(spanOfSection(container, 'full')).toBe('3');
  });

  it('clamps inside a repeating group item', () => {
    const definition: FormDef = {
      id: 'f',
      version: 1,
      fields: [
        {
          kind: 'repeat',
          id: 'kids',
          columns: 2,
          minItems: 1,
          fields: [section('in', { span: 4 }, [leaf('a')]), section('in2', { span: 1 }, [leaf('b')]), section('in3', {}, [leaf('c')])],
        },
      ],
    } as FormDef;
    const { container } = render(<Form definition={definition} />);
    expect([spanOfSection(container, 'in'), spanOfSection(container, 'in2'), spanOfSection(container, 'in3')]).toEqual(['2', '', '2']);
  });

  it('applies inside a step, in the wizard and in a standard form', () => {
    const inner = section('in', { span: 2 }, [leaf('a')]);
    const step = { kind: 'step', id: 'st', title: 'Step', columns: 3, fields: [inner, section('full', {}, [leaf('b')])] };
    const wizard = render(<Form definition={{ id: 'w', version: 1, layout: 'wizard', fields: [step] } as FormDef} />);
    expect([spanOfSection(wizard.container, 'in'), spanOfSection(wizard.container, 'full')]).toEqual(['2', '3']);
    wizard.unmount();
    const standard = render(<Form definition={{ id: 'w', version: 1, columns: 4, fields: [step] } as FormDef} />);
    expect([spanOfSection(standard.container, 'in'), spanOfSection(standard.container, 'full')]).toEqual(['2', '3']);
    // The step itself takes the full form row.
    expect(spanOfSection(standard.container, 'st')).toBe('4');
  });

  it('keeps DOM order and fieldset/legend semantics', () => {
    const { container } = render(<Form definition={topLevel(2)} />);
    const fieldset = container.querySelector('fieldset[data-section="s"]')!;
    expect(fieldset.querySelector(':scope > legend')?.textContent).toBe('s');
    expect([...container.querySelectorAll('.lf-field')].map((el) => el.querySelector('input')?.id.length ? el.textContent : '')).toHaveLength(2);
    expect(screen.getByRole('group', { name: 's' })).toBe(fieldset);
  });

  it('hands span to a custom Section', () => {
    const seen: [string, number][] = [];
    const Section = ({ section: s, span, children }: SectionProps) => {
      seen.push([s.id, span]);
      return <div>{children}</div>;
    };
    render(<Form definition={topLevel(3)} components={{ Section }} />);
    expect(seen).toEqual([['s', 3]]);
  });

  it('exposes no section span style when the span is one column', () => {
    const { container } = render(<Form definition={topLevel(1)} />);
    expect(spanOfSection(container, 's')).toBe('');
  });
});

describe('section span in display mode', () => {
  it('takes span columns of the form and keeps its own columns', () => {
    const { container } = render(<Form mode="display" definition={topLevel(2)} values={values} />);
    expect(spanOfSection(container, 's')).toBe('2');
    expect(colsOf(container, 's')).toBe('3');
    expect(displaySpan('A')).toBe('3');
  });

  it('defaults to the parent full width and sets the grid on the root', () => {
    const { container } = render(<Form mode="display" definition={topLevel(undefined, 4)} values={values} />);
    expect(spanOfSection(container, 's')).toBe('4');
    expect((container.querySelector('.lf-display') as HTMLElement).style.getPropertyValue('--lf-columns')).toBe('4');
  });

  it('clamps a nested span to its immediate parent', () => {
    const definition: FormDef = {
      id: 'f',
      version: 1,
      columns: 4,
      fields: [section('outer', { columns: 2 }, [section('wide', { span: 4 }, [leaf('a')]), section('one', { span: 1 }, [leaf('b')])])],
    };
    const { container } = render(<Form mode="display" definition={definition} values={values} />);
    expect(spanOfSection(container, 'wide')).toBe('2');
    expect(spanOfSection(container, 'one')).toBe('');
    expect((container.querySelector('[data-section="outer"]') as HTMLElement).style.getPropertyValue('--lf-columns')).toBe('2');
  });

  it('clamps inside a repeating group item', () => {
    const definition: FormDef = {
      id: 'f',
      version: 1,
      fields: [{ kind: 'repeat', id: 'kids', columns: 2, fields: [section('in', { span: 3 }, [leaf('a')])] }],
    } as FormDef;
    const { container } = render(<Form mode="display" definition={definition} values={{ kids: [{ a: 'x' }] }} />);
    expect(spanOfSection(container, 'in')).toBe('2');
  });

  it('renders a section without span or form columns exactly as before', () => {
    const { container } = render(<Form mode="display" definition={topLevel(undefined, null)} values={values} />);
    const el = container.querySelector('[data-section="s"]') as HTMLElement;
    expect(el.style.getPropertyValue('--lf-span')).toBe('');
    expect(container.querySelector('.lf-display')?.hasAttribute('style')).toBe(false);
    expect(el.tagName).toBe('SECTION');
  });

  it('hands span to a custom DisplaySection', () => {
    const seen: number[] = [];
    const DisplaySection = ({ span, children }: DisplaySectionProps) => {
      seen.push(span);
      return <div>{children}</div>;
    };
    render(<Form mode="display" definition={topLevel(3)} values={values} components={{ DisplaySection }} />);
    expect(seen).toEqual([3]);
  });
});
