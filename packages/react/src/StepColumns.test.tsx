import type { FormDef } from '@loom-forms/core';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Form } from './Form';
import type { SectionProps, StepsProps } from './types';

const stepFields: FormDef['fields'] = [
  { id: 'a', type: 'text', label: 'A', span: 3 },
  { id: 'b', type: 'text', label: 'B' },
  { kind: 'section', id: 'inner', title: 'Inner', fields: [{ id: 'c', type: 'text', label: 'C', span: 2 }] },
];
const step = (columns?: number) => ({ kind: 'step' as const, id: 'st', title: 'Step', ...(columns === undefined ? {} : { columns }), fields: stepFields });
const wizard = (columns?: number): FormDef => ({ id: 'w', version: 1, layout: 'wizard', fields: [step(columns)] });
const standard = (columns?: number, formColumns?: number): FormDef => ({
  id: 's',
  version: 1,
  ...(formColumns === undefined ? {} : { columns: formColumns }),
  fields: [step(columns)],
});
const values = { a: 'x', b: 'y', c: 'z' };

const spanOf = (label: string) => (screen.getByLabelText(label).closest('.lf-field') as HTMLElement).style.getPropertyValue('--lf-span');
const displaySpan = (label: string) => (screen.getByText(label).closest('.lf-display-field') as HTMLElement).style.getPropertyValue('--lf-span');

describe('step columns in edit mode', () => {
  it('lays a wizard step out in its columns and clamps field spans to them', () => {
    const { container } = render(<Form definition={wizard(2)} />);
    const body = container.querySelector('.lf-step > .lf-section-body') as HTMLElement;
    expect(body.style.getPropertyValue('--lf-columns')).toBe('2');
    expect(container.querySelector('.lf-step')?.getAttribute('data-columns')).toBe('2');
    expect([spanOf('A'), spanOf('B')]).toEqual(['2', '']);
    // The nested section keeps its own columns (1), so its span clamps to 1.
    expect(spanOf('C')).toBe('');
  });

  it('renders a wizard step without columns exactly as before', () => {
    const { container } = render(<Form definition={wizard()} />);
    const body = container.querySelector('.lf-step > .lf-section-body') as HTMLElement;
    expect(body.style.getPropertyValue('--lf-columns')).toBe('1');
    expect(container.querySelector('.lf-step')?.hasAttribute('data-columns')).toBe(false);
    expect([spanOf('A'), spanOf('B')]).toEqual(['', '']);
  });

  it('lays a step in a standard form out in its columns, whatever the form columns are', () => {
    const { container } = render(<Form definition={standard(2, 3)} />);
    const section = container.querySelector('[data-section="st"]') as HTMLElement;
    expect(section.getAttribute('data-columns')).toBe('2');
    expect((section.querySelector('.lf-section-body') as HTMLElement).style.getPropertyValue('--lf-columns')).toBe('2');
    expect([spanOf('A'), spanOf('B')]).toEqual(['2', '']);
  });

  it('keeps a step without columns one column in a standard form', () => {
    const { container } = render(<Form definition={standard(undefined, 3)} />);
    const section = container.querySelector('[data-section="st"]') as HTMLElement;
    expect(section.getAttribute('data-columns')).toBe('1');
    expect([spanOf('A'), spanOf('B')]).toEqual(['', '']);
  });

  it('hands the step columns to custom Steps and Section components', () => {
    const seen: number[] = [];
    const wizardSeen: number[] = [];
    const Steps = ({ columns, children }: StepsProps) => {
      wizardSeen.push(columns);
      return <div>{children}</div>;
    };
    const Section = ({ section, columns, children }: SectionProps) => {
      if (section.kind === 'step') seen.push(columns);
      return <div>{children}</div>;
    };
    render(<Form definition={wizard(3)} components={{ Steps }} />);
    expect(wizardSeen).toEqual([3]);
    render(<Form definition={standard(4)} components={{ Section }} />);
    expect(seen).toEqual([4]);
  });
});

describe('step columns in display mode', () => {
  it('lays a wizard step out in its columns and clamps field spans to them', () => {
    const { container } = render(<Form mode="display" definition={wizard(2)} values={values} />);
    const section = container.querySelector('[data-section="st"]') as HTMLElement;
    expect(section.getAttribute('data-columns')).toBe('2');
    expect([displaySpan('A'), displaySpan('B')]).toEqual(['2', '']);
    expect(displaySpan('C')).toBe('');
  });

  it('lays a step in a standard form out in its columns', () => {
    const { container } = render(<Form mode="display" definition={standard(3, 2)} values={values} />);
    const section = container.querySelector('[data-section="st"]') as HTMLElement;
    expect(section.getAttribute('data-columns')).toBe('3');
    expect([displaySpan('A'), displaySpan('B')]).toEqual(['3', '']);
  });

  it('renders a step without columns exactly as before', () => {
    const { container } = render(<Form mode="display" definition={wizard()} values={values} />);
    const section = container.querySelector('[data-section="st"]') as HTMLElement;
    expect(section.hasAttribute('data-columns')).toBe(false);
    expect([displaySpan('A'), displaySpan('B')]).toEqual(['', '']);
  });
});
