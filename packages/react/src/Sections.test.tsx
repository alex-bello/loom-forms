import type { FormDef } from '@loom-forms/core';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { LoomFormsProvider } from './context';
import { Form } from './Form';
import type { DisplayListProps, DisplaySectionProps, SectionProps } from './types';

const definition: FormDef = {
  id: 'event',
  version: 1,
  title: 'Event',
  fields: [
    { id: 'name', type: 'text', label: 'Name' },
    {
      kind: 'section',
      id: 'contact',
      title: 'Contact',
      description: 'How we reach you',
      columns: 2,
      fields: [
        { id: 'contact.email', type: 'text', label: 'Email' },
        { id: 'contact.byPhone', type: 'checkbox', label: 'Call me', span: 2 },
        { id: 'contact.note', type: 'text', label: 'Note', span: 4 },
        {
          kind: 'section',
          id: 'phone',
          title: 'Phone details',
          showIf: { field: 'contact.byPhone', equals: true },
          fields: [{ id: 'contact.phone', type: 'text', label: 'Phone', required: true }],
        },
      ],
    },
    { id: 'ticket', type: 'text', label: 'Ticket', span: 3 },
    {
      kind: 'section',
      id: 'layout',
      columns: 2,
      fields: [
        { id: 'guests', type: 'number', label: 'Guests' },
        { id: 'diet', type: 'text', label: 'Diet', required: true },
      ],
    },
    { kind: 'section', id: 'empty', title: 'Nothing here', fields: [] },
  ],
};

const fieldOf = (label: RegExp | string) => screen.getByLabelText(label).closest('.lf-field') as HTMLElement;

describe('sections in edit mode', () => {
  it('renders titled sections as fieldset and legend, untitled ones without a legend', () => {
    const { container } = render(<Form definition={definition} />);
    const contact = screen.getByRole('group', { name: 'Contact' });
    expect(contact.tagName).toBe('FIELDSET');
    expect(within(contact).getByText('How we reach you')).toBeInTheDocument();
    expect(within(contact).getByLabelText('Email')).toBeInTheDocument();
    const layout = container.querySelector('[data-section="layout"]')!;
    expect(layout.tagName).toBe('DIV');
    expect(layout.querySelector('legend')).toBeNull();
    // A section with no visible fields is not rendered.
    expect(container.querySelector('[data-section="empty"]')).toBeNull();
  });

  it('exposes columns and clamped spans to stylesheets', () => {
    const { container } = render(<Form definition={definition} />);
    const body = container.querySelector('[data-section="contact"] > .lf-section-body') as HTMLElement;
    expect(body.style.getPropertyValue('--lf-columns')).toBe('2');
    expect(fieldOf('Email').style.getPropertyValue('--lf-span')).toBe('');
    expect(fieldOf('Call me').style.getPropertyValue('--lf-span')).toBe('2');
    // span 4 in a 2-column section is clamped to 2; outside sections every span is 1.
    expect(fieldOf('Note').style.getPropertyValue('--lf-span')).toBe('2');
    expect(fieldOf('Ticket').style.getPropertyValue('--lf-span')).toBe('');
  });

  it('hides a section and its fields until its condition holds, without blocking submit', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Form definition={definition} initialValues={{ diet: 'none', contact: { phone: '' } }} onSubmit={onSubmit} />);
    expect(screen.queryByRole('group', { name: 'Phone details' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]![0].contact).not.toHaveProperty('phone');

    await user.click(screen.getByLabelText('Call me'));
    const phone = screen.getByRole('group', { name: 'Phone details' });
    expect(phone.closest('fieldset[data-section="contact"]')).not.toBeNull();
    expect(within(phone).getByLabelText(/Phone/)).toBeInTheDocument();
  });

  it('focuses the first invalid field inside a section on a failed submit', async () => {
    const user = userEvent.setup();
    render(<Form definition={definition} />);
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(screen.getByLabelText(/Diet/)).toHaveFocus();
  });
});

describe('sections in display mode', () => {
  const values = {
    name: 'Ada',
    contact: { email: 'ada@example.com', byPhone: true, phone: '555' },
    ticket: 'VIP',
    guests: 2,
    diet: 'none',
  };

  it('renders section headings, with every dt and dd inside a dl', () => {
    const { container } = render(<Form mode="display" definition={definition} values={values} />);
    expect(screen.getByRole('heading', { level: 3, name: 'Contact' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 4, name: 'Phone details' })).toBeInTheDocument();
    for (const element of container.querySelectorAll('dt, dd')) {
      expect(element.parentElement?.parentElement?.tagName).toBe('DL');
    }
    for (const list of container.querySelectorAll('dl')) {
      expect([...list.children].every((child) => child.tagName === 'DIV')).toBe(true);
    }
    // Name | Contact (Email, Call me, Note) > Phone details (Phone) | Ticket | layout (Guests, Diet)
    expect([...container.querySelectorAll('dl')].map((list) => list.querySelectorAll('dt').length)).toEqual([1, 3, 1, 1, 2]);
    expect(container.querySelector('[data-section="empty"]')).toBeNull();
  });

  it('leaves out hidden sections', () => {
    render(<Form mode="display" definition={definition} values={{ ...values, contact: { byPhone: false, phone: '555' } }} />);
    expect(screen.queryByRole('heading', { name: 'Phone details' })).toBeNull();
    expect(screen.queryByText('555')).toBeNull();
  });
});

describe('section customisation', () => {
  function CardSection({ title, columns, children }: SectionProps) {
    return (
      <section aria-label={`card ${title ?? 'untitled'}`} data-cols={columns}>
        {children}
      </section>
    );
  }
  function Panel({ title, depth, children }: DisplaySectionProps) {
    return (
      <section aria-label={`panel ${title ?? 'untitled'} ${depth}`}>
        {children}
      </section>
    );
  }
  function Rows({ children }: DisplayListProps) {
    return <div data-testid="rows">{children}</div>;
  }

  it('uses Section, DisplaySection and DisplayList from a provider', () => {
    const { rerender } = render(
      <LoomFormsProvider components={{ Section: CardSection, DisplaySection: Panel, DisplayList: Rows }}>
        <Form definition={definition} />
      </LoomFormsProvider>,
    );
    expect(screen.getByRole('region', { name: 'card Contact' })).toHaveAttribute('data-cols', '2');

    rerender(
      <LoomFormsProvider components={{ Section: CardSection, DisplaySection: Panel, DisplayList: Rows }}>
        <Form mode="display" definition={definition} values={{ contact: { email: 'a@b.c', byPhone: true, phone: '1' } }} />
      </LoomFormsProvider>,
    );
    expect(screen.getByRole('region', { name: 'panel Contact 1' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'panel Phone details 2' })).toBeInTheDocument();
    expect(screen.getAllByTestId('rows').length).toBeGreaterThan(0);
  });

  it('lets <Form components> override the provider', () => {
    function Plain({ children }: SectionProps) {
      return <div data-testid="plain">{children}</div>;
    }
    render(
      <LoomFormsProvider components={{ Section: CardSection }}>
        <Form definition={definition} components={{ Section: Plain }} />
      </LoomFormsProvider>,
    );
    expect(screen.queryByRole('region', { name: /card/ })).toBeNull();
    expect(screen.getAllByTestId('plain')).toHaveLength(2);
  });
});
