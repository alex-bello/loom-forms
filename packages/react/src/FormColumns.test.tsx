import type { FormDef } from '@loom-forms/core';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Form } from './Form';
import type { DisplayFieldProps, DisplayListProps, DisplayRootProps, FieldWrapperProps, FormRootProps } from './types';

const fields: FormDef['fields'] = [
  { id: 'a', type: 'text', label: 'A', span: 3 },
  { id: 'b', type: 'text', label: 'B', span: 1 },
  { id: 'c', type: 'text', label: 'C', span: 2 },
  { kind: 'section', id: 's', title: 'Sec', columns: 2, fields: [{ id: 'd', type: 'text', label: 'D', span: 4 }] },
];
const three: FormDef = { id: 'f', version: 1, columns: 3, fields };
const none: FormDef = { id: 'f', version: 1, fields };
const values = { a: 'x', b: 'y', c: 'z', d: 'w' };

const spanOf = (label: string) => (screen.getByLabelText(label).closest('.lf-field') as HTMLElement).style.getPropertyValue('--lf-span');

describe('form-level columns in edit mode', () => {
  it('clamps top-level spans to the form columns', () => {
    render(<Form definition={three} />);
    expect([spanOf('A'), spanOf('B'), spanOf('C')]).toEqual(['3', '', '2']);
    // Sections still clamp to their own columns.
    expect(spanOf('D')).toBe('2');
  });

  it('keeps every top-level span at 1 without columns', () => {
    render(<Form definition={none} />);
    expect([spanOf('A'), spanOf('B'), spanOf('C')]).toEqual(['', '', '']);
  });

  it('wraps the children in a grid body only above one column', () => {
    const multi = render(<Form definition={three} />);
    const body = multi.container.querySelector('form > .lf-form-body') as HTMLElement;
    expect(body.style.getPropertyValue('--lf-columns')).toBe('3');
    expect(multi.container.querySelector('form')?.getAttribute('data-columns')).toBe('3');
    expect(body.querySelector('.lf-submit')).not.toBeNull();
    multi.unmount();
    for (const definition of [none, { ...none, columns: 1 }]) {
      const { container, unmount } = render(<Form definition={definition} />);
      expect(container.querySelector('.lf-form-body')).toBeNull();
      expect(container.querySelector('form')?.hasAttribute('data-columns')).toBe(false);
      expect(container.querySelector('form > .lf-submit')).not.toBeNull();
      unmount();
    }
  });

  it('hands the columns to a custom Root and FieldWrapper', () => {
    let rootColumns: number | undefined;
    const spans: number[] = [];
    render(
      <Form
        definition={three}
        components={{
          Root: ({ columns, children }: FormRootProps) => {
            rootColumns = columns;
            return <form>{children}</form>;
          },
          FieldWrapper: ({ span, children }: FieldWrapperProps) => {
            spans.push(span);
            return <div>{children}</div>;
          },
        }}
      />,
    );
    expect(rootColumns).toBe(3);
    expect(spans.slice(0, 3)).toEqual([3, 1, 2]);
  });

  it('uses one column in a wizard', () => {
    let rootColumns: number | undefined;
    const wizard = { id: 'w', version: 1, layout: 'wizard', columns: 3, fields: [{ kind: 'step', id: 'st', fields: [{ id: 'a', type: 'text', label: 'A', span: 3 }] }] } as FormDef;
    render(
      <Form
        definition={wizard}
        components={{
          Root: ({ columns, children }: FormRootProps) => {
            rootColumns = columns;
            return <form>{children}</form>;
          },
        }}
      />,
    );
    expect(rootColumns).toBe(1);
    expect(spanOf('A')).toBe('');
  });
});

describe('form-level columns in display mode', () => {
  const fieldSpan = (label: string) => (screen.getByText(label).closest('.lf-display-field') as HTMLElement).style.getPropertyValue('--lf-span');

  it('clamps top-level spans and lays the list out in columns', () => {
    const { container } = render(<Form mode="display" definition={three} values={values} />);
    expect([fieldSpan('A'), fieldSpan('B'), fieldSpan('C')]).toEqual(['3', '', '2']);
    expect(fieldSpan('D')).toBe('2');
    expect(container.querySelector('.lf-display')?.getAttribute('data-columns')).toBe('3');
    const list = container.querySelector('.lf-display > .lf-display-list') as HTMLElement;
    expect(list.style.getPropertyValue('--lf-columns')).toBe('3');
  });

  it('leaves the markup alone without columns', () => {
    const { container } = render(<Form mode="display" definition={none} values={values} />);
    expect([fieldSpan('A'), fieldSpan('B'), fieldSpan('C')]).toEqual(['', '', '']);
    const list = container.querySelector('.lf-display > .lf-display-list') as HTMLElement;
    expect(list.hasAttribute('style')).toBe(false);
    expect(list.hasAttribute('data-columns')).toBe(false);
    expect(container.querySelector('.lf-display')?.hasAttribute('data-columns')).toBe(false);
  });

  it('hands columns and span to custom display components', () => {
    const seen: Record<string, number[]> = { root: [], list: [], field: [] };
    render(
      <Form
        mode="display"
        definition={three}
        values={values}
        components={{
          DisplayRoot: ({ columns, children }: DisplayRootProps) => {
            seen.root!.push(columns);
            return <div>{children}</div>;
          },
          DisplayList: ({ columns, children }: DisplayListProps) => {
            seen.list!.push(columns);
            return <dl>{children}</dl>;
          },
          DisplayField: ({ span, children }: DisplayFieldProps) => {
            seen.field!.push(span);
            return <div>{children}</div>;
          },
        }}
      />,
    );
    expect(seen.root).toEqual([3]);
    expect(seen.list).toEqual([3, 2]);
    expect(seen.field).toEqual([3, 1, 2, 2]);
  });

  it('keeps components that ignore the new props working', () => {
    render(
      <Form
        mode="display"
        definition={three}
        values={values}
        components={{ DisplayList: ({ children }) => <dl data-custom>{children}</dl>, FieldWrapper: ({ children }) => <div>{children}</div> }}
      />,
    );
    expect(screen.getByText('A')).toBeInTheDocument();
  });
});

describe('columns outside 1 to 4', () => {
  it.each([[100000, '4'], [0, undefined], [1.5, undefined], [-2, undefined]])('clamps %s', (columns, expected) => {
    const { container } = render(<Form definition={{ ...none, columns } as FormDef} />);
    const form = container.querySelector('form')!;
    expect(form.getAttribute('data-columns') ?? undefined).toBe(expected);
  });
});
