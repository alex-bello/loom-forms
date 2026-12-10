import { Form, type FieldDef, type FormDef } from '@loom-forms/react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SEED_FORMS } from '../server/seed';
import { axeViolations } from '../test/axe';
import { clampColumns, columnSpanClass, formLayoutComponents, gridColumnsClass } from './formLayout';

const definition: FormDef = {
  id: 'layout',
  version: 1,
  title: 'Layout',
  columns: 3,
  fields: [
    { id: 'title', type: 'text', label: 'Title', span: 3, description: 'A short title' },
    { id: 'product', type: 'text', label: 'Product' },
    { id: 'version', type: 'text', label: 'Version', span: 2 },
    {
      kind: 'section',
      id: 'more',
      title: 'More',
      columns: 2,
      fields: [
        { id: 'a', type: 'text', label: 'A' },
        { id: 'b', type: 'text', label: 'B', span: 9 },
      ],
    },
  ],
};

/** The grid item around a field: the element carrying the span class. */
const itemOf = (label: string) => screen.getByLabelText(label).closest('[class*="col-span-"]') as HTMLElement;

describe('formLayoutComponents, lookup maps', () => {
  it('returns full literal classes with a container-query collapse, never built ones', () => {
    expect(gridColumnsClass(1)).toBe('grid-cols-1');
    expect(gridColumnsClass(3)).toBe('grid-cols-1 @min-[30rem]:grid-cols-3');
    expect(columnSpanClass(2)).toBe('@min-[30rem]:col-span-2');
  });

  it('clamps to 1–4 and falls back to 1 for anything that is not a number', () => {
    expect([0, -2, 1, 2.9, 4, 5, 99].map(clampColumns)).toEqual([1, 1, 1, 2, 4, 4, 4]);
    expect([NaN, Infinity, -Infinity].map(clampColumns)).toEqual([1, 1, 1]);
    expect(gridColumnsClass(9)).toBe(gridColumnsClass(4));
    expect(columnSpanClass(0)).toBe(columnSpanClass(1));
  });
});

describe('formLayoutComponents, edit mode', () => {
  it('lays top-level fields out in the form grid with their spans', () => {
    const { container } = render(<Form definition={definition} onSubmit={() => {}} components={formLayoutComponents} />);
    const form = container.querySelector('form')!;
    const grid = form.querySelector(':scope > div.grid')!;
    expect(grid).toHaveClass('grid-cols-1', '@min-[30rem]:grid-cols-3');
    // The library's own form-body grid is not used, and the container wraps the form.
    expect(form.querySelector('.lf-form-body')).toBeNull();
    expect(form.parentElement).toHaveClass('@container');

    expect(itemOf('Title')).toHaveClass('@min-[30rem]:col-span-3');
    expect(itemOf('Product')).toHaveClass('@min-[30rem]:col-span-1');
    expect(itemOf('Version')).toHaveClass('@min-[30rem]:col-span-2');
    expect(screen.getByRole('button', { name: 'Submit' }).closest('div')).toHaveClass('col-span-full');
  });

  it('gives a section its own container and grid, without the library section grid', () => {
    render(<Form definition={definition} onSubmit={() => {}} components={formLayoutComponents} />);
    const section = screen.getByRole('group', { name: 'More' });
    expect(section).toHaveClass('col-span-full', '@container');
    expect(section.querySelector('.lf-section-body')).toBeNull();
    expect(section.querySelector(':scope > div.grid')).toHaveClass('@min-[30rem]:grid-cols-2');
    expect(itemOf('A')).toHaveClass('@min-[30rem]:col-span-1');
    // A span beyond the section's columns is clamped by the library, and the maps clamp again.
    expect(itemOf('B')).toHaveClass('@min-[30rem]:col-span-2');
  });

  it('is one column for a form without columns', () => {
    const { container } = render(
      <Form definition={{ id: 'plain', version: 1, fields: [{ id: 'x', type: 'text', label: 'X', span: 4 }] }} onSubmit={() => {}} components={formLayoutComponents} />,
    );
    expect(container.querySelector('form > div.grid')).toHaveClass('grid-cols-1');
    expect(container.querySelector('form > div.grid')!.className).not.toContain('grid-cols-2');
    expect(itemOf('X')).toHaveClass('@min-[30rem]:col-span-1');
  });

  it('keeps label, description and error wiring, and passes axe', async () => {
    const { container } = render(<Form definition={definition} onSubmit={() => {}} components={formLayoutComponents} />);
    expect(screen.getByLabelText('Title')).toHaveAccessibleDescription('A short title');
    expect(container.querySelector('label[for]')).not.toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('formLayoutComponents, display mode', () => {
  it('renders a dl grid whose fields carry their own span classes', async () => {
    const values = { title: 'Crash', product: 'Web', version: '4.2', a: 'one', b: '' };
    const { container } = render(<Form mode="display" definition={definition} values={values} emptyText="Not answered" components={formLayoutComponents} />);
    expect(container.firstElementChild).toHaveClass('@container');
    const lists = [...container.querySelectorAll('dl')];
    expect(lists[0]).toHaveClass('grid-cols-1', '@min-[30rem]:grid-cols-3');
    // The fields are the grid items: direct children of the dl, each a dt/dd pair.
    const fields = [...lists[0]!.children];
    expect(fields.map((field) => field.className.match(/col-span-\d/)?.[0])).toEqual(['col-span-3', 'col-span-1', 'col-span-2']);
    expect(fields.every((field) => field.querySelector(':scope > dt') && field.querySelector(':scope > dd'))).toBe(true);
    // The section's list is a 2-column grid; the unanswered field shows the empty text.
    expect(lists[1]).toHaveClass('@min-[30rem]:grid-cols-2');
    expect(lists[1]!.children[1]).toHaveClass('@min-[30rem]:col-span-2');
    expect(screen.getByText('Not answered')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('seeded forms', () => {
  const seeded = (id: string) => SEED_FORMS.find((form) => form.id === id)!;

  it('lays the Bug report out in 3 columns and the Access request in 2', () => {
    const bug = seeded('bug-report');
    expect(bug.columns).toBe(3);
    const spans = Object.fromEntries(bug.fields.filter((item): item is FieldDef => !('kind' in item)).map((field) => [field.id, field.span ?? 1]));
    expect(spans).toMatchObject({ summary: 3, product: 1, appVersion: 2 });
    expect(seeded('access-request').columns).toBe(2);
  });
});
