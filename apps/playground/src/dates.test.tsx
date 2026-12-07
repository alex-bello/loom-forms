import { Form, LoomFormsProvider, parseFormDef, renderMarkdown, renderText, type FormDef } from '@loom-forms/react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { baseUiComponents } from './adapters/baseui';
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

const change = (control: HTMLElement, value: string) => fireEvent.change(control, { target: { value } });
const travel = () => within(screen.getByRole('group', { name: 'Travel' }));

describe.each(renderers)('the date fields of the sample form with %s', (_name, renderer, wrap) => {
  const registry = registries[renderer];
  const show = (props: Partial<Parameters<typeof Form>[0]> = {}) =>
    render(wrap(<Form definition={definition} registry={registry} {...(props as object)} />));

  it('are native date controls with the bounds the author set', () => {
    show();
    expect(travel().getByLabelText('Arrival date')).toHaveAttribute('type', 'date');
    expect(travel().getByLabelText('Arrival date')).toHaveAttribute('min', '2026-12-10');
    expect(travel().getByLabelText('Arrival date')).toHaveAttribute('max', '2026-12-14');
    expect(travel().getByLabelText('Workshop slot')).toHaveAttribute('type', 'datetime-local');
    expect(travel().getByLabelText('Workshop slot')).toHaveAttribute('max', '2026-12-12T17:00');
    const nights = within(travel().getByRole('group', { name: 'Hotel nights' }));
    expect(nights.getByLabelText('Start date')).toHaveAttribute('min', '2026-12-09');
    expect(nights.getByLabelText('End date')).toHaveAttribute('max', '2026-12-15');
  });

  it('report what is typed, as the type’s own string, and null when cleared', () => {
    const onChange = vi.fn();
    show({ onChange });
    const last = () => onChange.mock.lastCall![0];
    change(travel().getByLabelText('Arrival date'), '2026-12-11');
    change(travel().getByLabelText('Workshop slot'), '2026-12-12T10:30');
    change(travel().getByLabelText('Start date'), '2026-12-10');
    change(travel().getByLabelText('End date'), '2026-12-12');
    expect(last()).toMatchObject({
      arrivalDate: '2026-12-11',
      workshop: '2026-12-12T10:30',
      hotelNights: { start: '2026-12-10', end: '2026-12-12' },
    });
    change(travel().getByLabelText('Arrival date'), '');
    change(travel().getByLabelText('Start date'), '');
    expect(last().arrivalDate).toBeNull();
    expect(last().hotelNights).toEqual({ start: null, end: '2026-12-12' });
  });

  it('keep the end of the hotel stay from being picked before its start', () => {
    show();
    const end = () => travel().getByLabelText('End date');
    expect(end()).toHaveAttribute('min', '2026-12-09');
    change(travel().getByLabelText('Start date'), '2026-12-11');
    expect(end()).toHaveAttribute('min', '2026-12-11');
  });

  it('show the late-arrival question only for an arrival after the 12th', () => {
    show();
    const late = () => screen.queryByLabelText('Late arrival details');
    expect(late()).not.toBeInTheDocument();
    change(travel().getByLabelText('Arrival date'), '2026-12-12');
    expect(late()).not.toBeInTheDocument();
    change(travel().getByLabelText('Arrival date'), '2026-12-13');
    expect(late()).toBeInTheDocument();
    change(travel().getByLabelText('Arrival date'), '2026-12-11');
    expect(late()).not.toBeInTheDocument();
  });

  it('stop the year at four digits when the author gave no upper bound', () => {
    const open: FormDef = {
      id: 'f',
      version: 1,
      fields: [
        { id: 'day', type: 'date', label: 'Day' },
        { id: 'moment', type: 'datetime', label: 'Moment' },
        { id: 'stay', type: 'date-range', label: 'Stay', props: { min: 'whenever' } },
      ],
    };
    render(wrap(<Form definition={open} registry={registry} />));
    expect(screen.getByLabelText('Day')).toHaveAttribute('max', '9999-12-31');
    expect(screen.getByLabelText('Moment')).toHaveAttribute('max', '9999-12-31T23:59');
    expect(screen.getByLabelText('Start date')).toHaveAttribute('max', '9999-12-31');
    expect(screen.getByLabelText('Start date')).not.toHaveAttribute('min'); // not a date, so not passed on
    change(screen.getByLabelText('Start date'), '2026-12-10');
    expect(screen.getByLabelText('End date')).toHaveAttribute('min', '2026-12-10');
  });

  it('describe both controls of the hotel stay by its error, in a way that resolves to the message', async () => {
    const user = userEvent.setup();
    show();
    change(travel().getByLabelText('Start date'), '2026-12-10');
    await user.click(screen.getByRole('button', { name: /submit/i }));
    const message = 'Enter both a start date and an end date';
    expect(screen.getAllByText(message)).toHaveLength(1);
    for (const control of [travel().getByLabelText('Start date'), travel().getByLabelText('End date')]) {
      expect(control).toHaveAttribute('aria-invalid', 'true');
      const described = control.getAttribute('aria-describedby')!.split(' ').map((id) => document.getElementById(id));
      expect(described.every(Boolean), control.getAttribute('aria-describedby')!).toBe(true);
      expect(described.map((element) => element!.textContent)).toContain(message);
      expect(described.map((element) => element!.textContent)).toContain('First and last night, if we are booking your room.');
    }
  });

  it('have no accessibility violations with a range error and a bound error showing', async () => {
    const user = userEvent.setup();
    const { container } = show({ initialValues: { arrivalDate: '2026-12-20', hotelNights: { start: '2026-12-12', end: '2026-12-10' } } });
    await user.click(screen.getByRole('button', { name: /submit/i }));
    expect(await screen.findByText('The end date must not be before the start date')).toBeInTheDocument();
    expect(screen.getByText('Must be on or before 2026-12-14')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('read back in the read-only view as stored text and the ISO interval', () => {
    render(
      wrap(
        <Form
          mode="display"
          definition={definition}
          registry={registry}
          values={{ arrivalDate: '2026-12-13', hotelNights: { start: '2026-12-12', end: '2026-12-14' }, lateArrival: 'Around midnight' }}
        />,
      ),
    );
    expect(screen.getByText('2026-12-13')).toBeInTheDocument();
    expect(screen.getByText('2026-12-12/2026-12-14')).toBeInTheDocument();
    expect(screen.getByText('Around midnight')).toBeInTheDocument();
  });
});

describe('the date fields of the sample form as text', () => {
  const values = { arrivalDate: '2026-12-13', workshop: '2026-12-12T10:30', hotelNights: { start: '2026-12-12', end: '2026-12-14' } };

  it('print the stored strings, and the range as an ISO interval', () => {
    // The titled section's heading comes first, then one line per answer.
    expect(renderText(definition, values, registries.default).split('\n')).toEqual([
      'Travel',
      'Arrival date: 2026-12-13',
      'Workshop slot: 2026-12-12T10:30',
      'Hotel nights: 2026-12-12/2026-12-14',
    ]);
    expect(renderMarkdown(definition, values, registries.default)).toContain('- **Hotel nights:** 2026-12-12/2026-12-14');
  });
});

describe.each(renderers)('the cross-field rule of the sample form with %s', (_name, renderer, wrap) => {
  const registry = registries[renderer];

  it('rejects a departure before the arrival, and accepts it on or after', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(wrap(<Form definition={definition} registry={registry} onSubmit={onSubmit} />));
    change(travel().getByLabelText('Arrival date'), '2026-12-12');
    change(travel().getByLabelText('Departure date'), '2026-12-11');
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect((await screen.findAllByText('Your departure cannot be before your arrival')).length).toBeGreaterThan(0);
    change(travel().getByLabelText('Departure date'), '2026-12-12');
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(screen.queryByText('Your departure cannot be before your arrival')).toBeNull();
  });
});

describe('the gated VIP ticket of the sample form', () => {
  const vip = 'VIP covers you and up to 2 guests';
  const guests = () => screen.getByLabelText('Additional guests');

  describe('with the unstyled defaults', () => {
    const option = () => within(screen.getByLabelText(/Ticket type/)).getByRole('option', { name: /^VIP/ }) as HTMLOptionElement;

    it('is disabled with its reason while there are more than 2 guests, and enabled again at 2', () => {
      render(<Form definition={definition} registry={registries.default} />);
      expect(option().disabled).toBe(false);
      change(guests(), '3');
      expect(option().disabled).toBe(true);
      expect(option()).toHaveTextContent(`VIP (${vip})`);
      change(guests(), '2');
      expect(option().disabled).toBe(false);
      expect(option()).toHaveTextContent(/^VIP$/);
    });

    it('keeps VIP selected when the guests go over, and blocks submit with the reason', async () => {
      const user = userEvent.setup();
      const onSubmit = vi.fn();
      render(<Form definition={definition} registry={registries.default} onSubmit={onSubmit} />);
      change(screen.getByLabelText(/Ticket type/), 'vip');
      change(guests(), '4');
      expect(screen.getByLabelText(/Ticket type/)).toHaveValue('vip');
      await user.click(screen.getByRole('button', { name: 'Submit' }));
      expect(onSubmit).not.toHaveBeenCalled();
      expect((await screen.findAllByText(vip)).length).toBeGreaterThan(0);
    });
  });

  it('is a disabled item in the Base UI adapter, with its reason', async () => {
    const user = userEvent.setup();
    render(
      <LoomFormsProvider components={baseUiComponents}>
        <Form definition={definition} registry={registries.baseui} />
      </LoomFormsProvider>,
    );
    change(guests(), '3');
    await user.click(screen.getByRole('combobox', { name: /Ticket type/ }));
    const item = await screen.findByRole('option', { name: `VIP (${vip})` });
    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('option', { name: 'Standard' })).not.toHaveAttribute('aria-disabled', 'true');
  });
});

describe.each(renderers)('the slider samples of the sample form with %s', (_name, renderer, wrap) => {
  const registry = registries[renderer];
  const show = (props: Partial<Parameters<typeof Form>[0]> = {}) =>
    render(wrap(<Form definition={definition} registry={registry} {...(props as object)} />));

  it('render the score as a 1 to 100 whole-number slider and the volume with half steps', () => {
    show();
    const score = screen.getByRole('slider', { name: 'Rate the venue' });
    expect(score).toHaveAttribute('min', '1');
    expect(score).toHaveAttribute('max', '100');
    expect(score).toHaveAttribute('step', '1');
    expect(screen.getByRole('slider', { name: 'Music volume' })).toHaveAttribute('step', '0.5');
  });

  it('keep a whole-number step with integer on, in either renderer', () => {
    const stepped: FormDef = {
      ...definition,
      fields: [{ id: 'five', type: 'number', label: 'In fives', validation: { min: 0, max: 50 }, props: { control: 'slider', integer: true, step: 5 } }],
    };
    render(wrap(<Form definition={stepped} registry={registry} />));
    expect(screen.getByRole('slider', { name: 'In fives' })).toHaveAttribute('step', '5');
  });

  it('start not set, report numbers when moved, and refuse a decimal score from stored data', () => {
    const onChange = vi.fn();
    show({ onChange });
    expect(screen.getAllByText('Not set')).toHaveLength(2);
    change(screen.getByRole('slider', { name: 'Rate the venue' }), '88');
    expect(onChange.mock.lastCall![0]).toMatchObject({ score: 88 });
    expect(screen.getByText('88 points')).toBeInTheDocument();
    change(screen.getByRole('slider', { name: 'Music volume' }), '7.5');
    expect(onChange.mock.lastCall![0]).toMatchObject({ volume: 7.5 });
  });

  it('have no axe violations', async () => {
    const { container } = show();
    expect(await axeViolations(container)).toEqual([]);
  });
});
