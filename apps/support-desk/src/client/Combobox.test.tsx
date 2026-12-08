import { Form, type FormDef } from '@loom-forms/react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { axeViolations } from '../test/axe';
import { Combobox, filterOptions } from './Combobox';
import { clientRegistry } from './registry';

const OPTIONS = [
  { value: 'sast', label: 'Static analysis' },
  { value: 'dast', label: 'Dynamic analysis' },
  { value: 'deps', label: 'Dependency audit' },
  { value: 'secrets', label: 'Secrets detection' },
];

/** The combobox on its own, holding its value as a form would, and reporting each change. */
function Harness({ initial = null, onChange = () => {} }: { initial?: string | null; onChange?: (value: string | null) => void }) {
  const [value, setValue] = useState<string | null>(initial);
  return (
    <main>
      <label htmlFor="model">Scan model</label>
      <Combobox
        id="model"
        options={OPTIONS}
        value={value}
        onChange={(next) => {
          setValue(next);
          onChange(next);
        }}
      />
      <button type="button">After</button>
    </main>
  );
}

const optionNames = () => screen.queryAllByRole('option').map((option) => option.textContent);

describe('filterOptions', () => {
  it('matches anywhere in the label, ignoring case and outer spaces, and keeps all for an empty query', () => {
    expect(filterOptions(OPTIONS, ' ANALYSIS ').map((option) => option.value)).toEqual(['sast', 'dast']);
    expect(filterOptions(OPTIONS, '').map((option) => option.value)).toEqual(['sast', 'dast', 'deps', 'secrets']);
    expect(filterOptions(OPTIONS, 'zzz')).toEqual([]);
  });
});

describe('Combobox semantics', () => {
  it('is a labelled combobox that controls a listbox, closed until used', async () => {
    render(<Harness />);
    const box = screen.getByRole('combobox', { name: 'Scan model' });
    expect(box).toHaveAttribute('aria-expanded', 'false');
    expect(box).toHaveAttribute('aria-autocomplete', 'list');
    expect(box).not.toHaveAttribute('aria-activedescendant');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(box).toHaveAttribute('aria-controls');
    expect(await axeViolations()).toEqual([]);
  });

  it('opens a listbox of options, names the highlighted one, and announces how many there are', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const box = screen.getByRole('combobox', { name: 'Scan model' });
    await user.click(box);
    const listbox = screen.getByRole('listbox');
    expect(box).toHaveAttribute('aria-expanded', 'true');
    expect(box).toHaveAttribute('aria-controls', listbox.id);
    expect(within(listbox).getAllByRole('option')).toHaveLength(4);
    expect(box).toHaveAttribute('aria-activedescendant', within(listbox).getAllByRole('option')[0]!.id);
    expect(screen.getByRole('status')).toHaveTextContent('4 results available');
    expect(await axeViolations()).toEqual([]);
  });
});

describe('Combobox filtering', () => {
  it('filters the options as you type, and announces the new count', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.type(screen.getByRole('combobox'), 'analy');
    expect(optionNames()).toEqual(['Static analysis', 'Dynamic analysis']);
    expect(screen.getByRole('status')).toHaveTextContent('2 results available');
    await user.type(screen.getByRole('combobox'), 'sis');
    await user.clear(screen.getByRole('combobox'));
    await user.type(screen.getByRole('combobox'), 'Secret');
    expect(optionNames()).toEqual(['Secrets detection']);
    expect(screen.getByRole('status')).toHaveTextContent('1 result available');
  });

  it('says so when nothing matches, with no listbox, and leaves the value alone', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const box = screen.getByRole('combobox');
    await user.type(box, 'zzz');
    expect(screen.getByText('No matches')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('No results');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(box).toHaveAttribute('aria-expanded', 'false');
    await user.keyboard('{Enter}');
    expect(onChange).not.toHaveBeenCalled();
    expect(await axeViolations()).toEqual([]);
  });

  it('puts the chosen label back when you leave with text that was never chosen', async () => {
    const user = userEvent.setup();
    render(<Harness initial="deps" />);
    const box = screen.getByRole('combobox');
    expect(box).toHaveValue('Dependency audit');
    await user.type(box, 'xyz');
    await user.tab();
    expect(box).toHaveValue('Dependency audit');
  });

  it('shows every option, not only the chosen one, when a chosen box is opened', async () => {
    const user = userEvent.setup();
    render(<Harness initial="deps" />);
    await user.click(screen.getByRole('combobox'));
    expect(optionNames()).toHaveLength(4);
    expect(screen.getByRole('option', { name: 'Dependency audit' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('option', { name: 'Static analysis' })).toHaveAttribute('aria-selected', 'false');
  });
});

describe('Combobox choosing', () => {
  it('stores the option’s value, not the text, when an option is clicked', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const box = screen.getByRole('combobox');
    await user.type(box, 'dep');
    await user.click(screen.getByRole('option', { name: 'Dependency audit' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('deps');
    expect(box).toHaveValue('Dependency audit');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(box).toHaveFocus();
  });

  it('clears the choice when the box is emptied', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness initial="deps" onChange={onChange} />);
    await user.clear(screen.getByRole('combobox'));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});

describe('Combobox keyboard', () => {
  it('opens on ArrowDown, moves with the arrows (wrapping), and chooses with Enter', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const box = screen.getByRole('combobox');
    box.focus();
    const active = () => document.getElementById(box.getAttribute('aria-activedescendant') ?? '')?.textContent;

    await user.keyboard('{ArrowDown}');
    expect(box).toHaveAttribute('aria-expanded', 'true');
    expect(active()).toBe('Static analysis');
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(active()).toBe('Dependency audit');
    await user.keyboard('{ArrowUp}');
    expect(active()).toBe('Dynamic analysis');
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(active()).toBe('Secrets detection'); // wraps from the first to the last
    await user.keyboard('{ArrowDown}');
    expect(active()).toBe('Static analysis'); // and from the last to the first
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenCalledExactlyOnceWith('dast');
    expect(box).toHaveValue('Dynamic analysis');
    expect(box).toHaveAttribute('aria-expanded', 'false');
  });

  it('jumps to the first and last option with Home and End while open', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const box = screen.getByRole('combobox');
    box.focus();
    const active = () => document.getElementById(box.getAttribute('aria-activedescendant') ?? '')?.textContent;
    await user.keyboard('{ArrowDown}{End}');
    expect(active()).toBe('Secrets detection');
    await user.keyboard('{Home}');
    expect(active()).toBe('Static analysis');
  });

  it('chooses the first match after typing, and Escape closes and restores the chosen label', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness initial="sast" onChange={onChange} />);
    const box = screen.getByRole('combobox');
    await user.type(box, 'x'); // "Static analysisx": no match, but text typed
    await user.clear(box);
    onChange.mockClear();
    await user.type(box, 'dyn{Enter}');
    expect(onChange).toHaveBeenCalledExactlyOnceWith('dast');

    await user.type(box, 'q');
    expect(box).toHaveAttribute('aria-expanded', 'false'); // nothing matches "Dynamic analysisq"
    await user.keyboard('{Escape}');
    expect(box).toHaveValue('Dynamic analysis');
    // Escape with the list open also closes it.
    await user.keyboard('{ArrowDown}');
    expect(box).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{Escape}');
    expect(box).toHaveAttribute('aria-expanded', 'false');
    expect(box).toHaveValue('Dynamic analysis');
  });

  it('does not submit the form when Enter chooses an option, and does when no list is open', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((event: { preventDefault(): void }) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <label htmlFor="m">Model</label>
        <Combobox id="m" options={OPTIONS} value={null} onChange={() => {}} />
      </form>,
    );
    const box = screen.getByRole('combobox');
    await user.click(box);
    await user.keyboard('{Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
    await user.keyboard('{Escape}{Enter}');
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('is reached with Tab and left with Tab, closing the list', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.tab();
    const box = screen.getByRole('combobox');
    expect(box).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(box).toHaveAttribute('aria-expanded', 'true');
    await user.tab();
    expect(screen.getByRole('button', { name: 'After' })).toHaveFocus();
    expect(box).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('the searchable-select field in a form', () => {
  const definition: FormDef = {
    id: 'model',
    version: 1,
    fields: [
      { id: 'scanModel', type: 'searchable-select', label: 'Scan model', required: true, props: { options: OPTIONS } },
    ],
  };

  it('refuses an empty required answer, then submits the chosen option’s value', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(
      <main>
        <Form definition={definition} registry={clientRegistry} onSubmit={onSubmit} />
      </main>,
    );
    const box = screen.getByRole('combobox', { name: /Scan model/ });
    expect(box).toHaveAttribute('aria-required', 'true');

    await user.click(screen.getByRole('button', { name: /Submit/ }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(box).toBeInvalid();
    expect(box).toHaveFocus();
    expect(await axeViolations()).toEqual([]);

    await user.type(box, 'secr');
    await user.click(screen.getByRole('option', { name: 'Secrets detection' }));
    await user.click(screen.getByRole('button', { name: /Submit/ }));
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(onSubmit.mock.calls[0]![0]).toEqual({ scanModel: 'secrets' });
  });

  it('shows the chosen label in display mode', () => {
    render(<Form mode="display" definition={definition} values={{ scanModel: 'deps' }} registry={clientRegistry} />);
    expect(screen.getByText('Dependency audit')).toBeInTheDocument();
  });
});
