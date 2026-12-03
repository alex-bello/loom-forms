import { parseFormDef, type FormDef, type FormItem } from '@loom-forms/core';
import { defaultRegistry, defineFieldType, Form, type ReactFieldRegistry } from '@loom-forms/react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { describeDrop } from './dnd';
import { resolveDrop } from './drop';
import { FormBuilder } from './FormBuilder';
import { defaultBuilderMessages, type BuilderMessages } from './messages';
import { axeViolations } from './test/axe';
import { pseudo } from './test/pseudo';

/**
 * jsdom has no layout, so rows and drop areas are given one: stacked top to
 * bottom in document order, 40px apart and 32px high, indented 20px per
 * nesting level. The drag overlay is `position: fixed`, so it (and its
 * content) reports the box dnd-kit placed it in. This lets dnd-kit's real keyboard sensor run.
 */
const ROW = 40;
function fakeRect(this: HTMLElement): DOMRect {
  const box = (left: number, top: number, width: number, height: number) =>
    ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
  // dnd-kit measures the overlay's content, which fills the fixed box it positions.
  const fixed = this.style.position === 'fixed' ? this : this.parentElement?.style.position === 'fixed' ? this.parentElement : undefined;
  if (fixed) {
    return box(parseFloat(fixed.style.left) || 0, parseFloat(fixed.style.top) || 0, parseFloat(fixed.style.width) || 0, parseFloat(fixed.style.height) || 0);
  }
  const stacked = [...document.querySelectorAll('.lf-builder-row, .lf-builder-drop-end, .lf-builder-palette button')];
  const index = stacked.indexOf(this);
  if (index < 0) return box(0, 0, 0, 0);
  let depth = 0;
  for (let node = this.parentElement; node; node = node.parentElement) if (node.classList.contains('lf-builder-outline')) depth += 1;
  return box(depth * 20, index * ROW, 400 - depth * 20, 32);
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(fakeRect);
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => vi.restoreAllMocks());

const field = (id: string, label: string): FormItem => ({ id, type: 'text', label });
const start: FormDef = {
  id: 'event',
  version: 1,
  title: 'Event',
  fields: [field('name', 'Name'), { kind: 'section', id: 'contact', title: 'Contact', columns: 2, fields: [field('email', 'Email'), field('phone', 'Phone')] }, field('notes', 'Notes')],
};

function setup(initial: FormDef = start, registry?: ReactFieldRegistry, messages?: Partial<BuilderMessages>) {
  const emitted: FormDef[] = [];
  let current = initial;
  function Harness() {
    const [definition, setDefinition] = useState(initial);
    current = definition;
    return (
      <FormBuilder
        definition={definition}
        registry={registry}
        messages={messages}
        onChange={(next) => {
          emitted.push(next);
          setDefinition(next);
        }}
      />
    );
  }
  const user = userEvent.setup();
  const view = render(<Harness />);
  const announcement = () => view.container.querySelector('.lf-builder-sr[role="status"]')!.textContent;
  return { user, emitted, view, announcement, definition: () => current };
}

/** Nested ids, e.g. `['name', ['contact', ['email']]]`. */
const shape = (items: readonly FormItem[]): unknown[] => items.map((item) => ('fields' in item && item.kind === 'section' ? [item.id, shape(item.fields)] : item.id));

const handle = (name: string) => screen.getByRole('button', { name: `Drag ${name}` });

const liveRegion = () => document.querySelector('.lf-builder-sr[role="status"]')!.textContent;

/**
 * dnd-kit measures drop areas and reports moves in later React updates. A
 * person can't press keys faster than that, but a test can, so each step
 * waits until the builder has announced it.
 */
async function pickUp(user: ReturnType<typeof userEvent.setup>, name: string) {
  act(() => handle(name).focus());
  await user.keyboard('[Space]');
  await waitFor(() => expect(liveRegion()).toBe(`${name} would stay where it is.`));
}
async function press(user: ReturnType<typeof userEvent.setup>, key: '[ArrowUp]' | '[ArrowDown]') {
  const before = liveRegion();
  await user.keyboard(key);
  await waitFor(() => expect(liveRegion()).not.toBe(before));
}

/** Picks an item up with the keyboard, presses the arrows, then drops or cancels. */
async function keyboardDrag(user: ReturnType<typeof userEvent.setup>, name: string, keys: Array<'[ArrowUp]' | '[ArrowDown]'>, finish: '[Space]' | '[Escape]' = '[Space]') {
  await pickUp(user, name);
  for (const key of keys) await press(user, key);
  await user.keyboard(finish);
  // dnd-kit returns focus to the item's handle, wherever the item now is.
  await waitFor(() => expect(handle(name)).toHaveFocus());
}

describe('keyboard drag-and-drop', () => {
  it('announces every step from the message catalog', async () => {
    const messages = pseudo(defaultBuilderMessages);
    const { user, announcement } = setup(start, undefined, messages);
    const step = async (keys: string, expected: string) => {
      await user.keyboard(keys);
      await waitFor(() => expect(announcement()).toBe(expected));
    };
    const nameHandle = () => screen.getByRole('button', { name: '⟦Drag Name⟧' });
    expect(nameHandle()).toHaveAttribute('aria-roledescription', '⟦draggable⟧');
    expect(screen.getByText(messages.dragInstructions)).toBeInTheDocument();

    act(() => nameHandle().focus());
    await step('[Space]', '⟦Name would stay where it is.⟧');
    await step('[ArrowDown]', '⟦Name: position 1 of 3 in ⟦section Contact⟧.⟧');
    expect(document.querySelector('.lf-builder-drop-status')).toHaveTextContent('⟦Name: position 1 of 3 in ⟦section Contact⟧.⟧');
    expect(document.querySelector('.lf-builder-drop-end')).toHaveTextContent(/^⟦End of /);
    await step('[Space]', '⟦Moved Name to position 1 in ⟦section Contact⟧.⟧');
    await waitFor(() => expect(nameHandle()).toHaveFocus());

    // A refused drop: Contact onto its own Email row.
    act(() => screen.getByRole('button', { name: '⟦Drag Contact⟧' }).focus());
    await step('[Space]', '⟦Contact would stay where it is.⟧');
    await step('[ArrowDown]', '⟦Contact cannot go here: ⟦A section cannot go inside itself or a section inside it⟧.⟧');
    await step('[Escape]', '⟦Cancelled. Contact stays where it was.⟧');
  });

  it('moves a field into a repeating group, and refuses a group inside another, with the keyboard', async () => {
    const family: FormDef = {
      id: 'family',
      version: 1,
      fields: [
        field('name', 'Name'),
        { kind: 'repeat', id: 'kids', title: 'Children', fields: [field('kidName', 'Child’s name')] },
        { kind: 'repeat', id: 'pets', title: 'Pets', fields: [] },
      ],
    };
    const { user, emitted, definition, announcement } = setup(family);
    const tree = (items: readonly FormItem[]): unknown[] => items.map((item) => ('fields' in item ? [item.id, tree(item.fields)] : item.id));

    // Down once: before Children is where Name already is, so the first stop is inside the group.
    await pickUp(user, 'Name');
    await press(user, '[ArrowDown]');
    expect(announcement()).toBe('Name: position 1 of 2 in repeating group Children.');
    await user.keyboard('[Space]');
    await waitFor(() => expect(handle('Name')).toHaveFocus());
    expect(tree(definition().fields)).toEqual([['kids', ['name', 'kidName']], ['pets', []]]);
    expect(announcement()).toBe('Moved Name to position 1 in repeating group Children.');
    expect(emitted).toHaveLength(1);
    // The moved field is selected, with the note about its new value path.
    expect(screen.getByRole('note')).toHaveTextContent('name → kids[].name');

    // Children over Pets: every stop inside Pets is refused, with the reason.
    await pickUp(user, 'Children');
    for (let step = 0; step < 8 && !announcement().includes('another repeating group'); step += 1) await press(user, '[ArrowDown]');
    expect(announcement()).toBe('Children cannot go here: A repeating group cannot go inside another repeating group.');
    expect(document.querySelector('.lf-builder-drop-status')).toHaveAttribute('data-refused');
    await user.keyboard('[Space]');
    await waitFor(() => expect(announcement()).toBe('Not dropped: A repeating group cannot go inside another repeating group.'));
    expect(screen.getByRole('alert')).toHaveTextContent('A repeating group cannot go inside another repeating group');
    expect(emitted).toHaveLength(1);
  });

  it('moves a field into, within and out of a section, one undo step per drop', async () => {
    const { user, emitted, definition, announcement } = setup();

    await keyboardDrag(user, 'Name', ['[ArrowDown]', '[ArrowDown]']);
    expect(shape(definition().fields)).toEqual([['contact', ['email', 'name', 'phone']], 'notes']);
    expect(announcement()).toBe('Moved Name to position 2 in section Contact.');
    expect(emitted).toHaveLength(1);

    // Within the section: to the end.
    await keyboardDrag(user, 'Name', ['[ArrowDown]']);
    expect(shape(definition().fields)).toEqual([['contact', ['email', 'phone', 'name']], 'notes']);

    // Out of the section: before Notes at the top level.
    await keyboardDrag(user, 'Name', ['[ArrowDown]']);
    expect(shape(definition().fields)).toEqual([['contact', ['email', 'phone']], 'name', 'notes']);
    expect(announcement()).toBe('Moved Name to position 2 in the form.');
    expect(emitted).toHaveLength(3);

    // Each drop is undone on its own.
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(shape(definition().fields)).toEqual([['contact', ['email', 'phone', 'name']], 'notes']);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(definition()).toEqual(start);
  });

  it('announces each step: the item, its position and the target section', async () => {
    const { user, announcement } = setup();
    await pickUp(user, 'Name');
    const steps: string[] = [];
    for (let count = 0; count < 5; count += 1) {
      await press(user, '[ArrowDown]');
      steps.push(announcement()!);
    }
    expect(steps).toEqual([
      'Name: position 1 of 3 in section Contact.',
      'Name: position 2 of 3 in section Contact.',
      'Name: position 3 of 3 in section Contact.',
      'Name: position 2 of 3 in the form.',
      'Name: position 3 of 3 in the form.',
    ]);
    await press(user, '[ArrowUp]');
    expect(announcement()).toBe('Name: position 2 of 3 in the form.');
    // The drop indicator and the visible status say the same.
    expect(screen.getByText('Name: position 2 of 3 in the form.', { selector: '.lf-builder-drop-status' })).toBeInTheDocument();
    await user.keyboard('[Escape]');
  });

  it('has no accessibility violations mid-drag, with the status line and drop areas showing (axe)', async () => {
    const { user, view } = setup();
    await pickUp(user, 'Name');
    await press(user, '[ArrowDown]');
    expect(document.querySelector('.lf-builder-canvas[data-dragging]')).not.toBeNull();
    expect(await axeViolations(view.container)).toEqual([]);
    await user.keyboard('[Escape]');
  });

  it('changes nothing when the drag is cancelled with Escape', async () => {
    const { user, emitted, definition, announcement } = setup();
    await keyboardDrag(user, 'Name', ['[ArrowDown]', '[ArrowDown]', '[ArrowDown]'], '[Escape]');
    expect(announcement()).toBe('Cancelled. Name stays where it was.');
    expect(emitted).toHaveLength(0);
    expect(definition()).toEqual(start);
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
    expect(document.querySelector('.lf-builder-canvas[data-dragging]')).toBeNull();
    expect(document.querySelector('.lf-builder-drop-status')).toBeNull();
  });

  it('drops an item back in place without an undo step', async () => {
    const { user, emitted, announcement } = setup();
    await keyboardDrag(user, 'Email', []);
    expect(announcement()).toBe('Dropped Email where it was.');
    expect(emitted).toHaveLength(0);
  });

  it('refuses a section dropped into itself, showing why and changing nothing', async () => {
    const { user, emitted, definition, announcement } = setup();
    await pickUp(user, 'Contact');
    await press(user, '[ArrowDown]');
    expect(announcement()).toBe('Contact cannot go here: A section cannot go inside itself or a section inside it.');
    const row = document.querySelector('[data-drop-refused]');
    expect(row).not.toBeNull();
    await user.keyboard('[Space]');
    expect(screen.getByRole('alert')).toHaveTextContent('A section cannot go inside itself or a section inside it');
    expect(announcement()).toBe('Not dropped: A section cannot go inside itself or a section inside it.');
    expect(emitted).toHaveLength(0);
    expect(definition()).toEqual(start);
  });

  it('moves a whole section with its fields', async () => {
    const { user, definition } = setup();
    // Up from Contact: before Name, at the top.
    await keyboardDrag(user, 'Contact', ['[ArrowUp]']);
    expect(shape(definition().fields)).toEqual([['contact', ['email', 'phone']], 'name', 'notes']);
    expect(definition().fields[0]).toEqual(start.fields[1]);
  });

  it('keeps the move buttons as the alternative to dragging', async () => {
    setup();
    await userEvent.setup().click(within(screen.getByRole('region', { name: 'Structure' })).getByRole('button', { name: /^Email/ }));
    expect(screen.getByRole('button', { name: 'Move Email up' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Move Email to' })).toBeInTheDocument();
    // The handle explains how to drag with the keyboard.
    const describedBy = handle('Email').getAttribute('aria-describedby');
    expect(document.getElementById(describedBy!)).toHaveTextContent('press Space or Enter');
  });

  it('arranges a form that still parses and renders identically to a standalone <Form>', async () => {
    const { user, definition, view } = setup();
    await keyboardDrag(user, 'Notes', ['[ArrowUp]', '[ArrowUp]']); // into Contact, after Email
    await keyboardDrag(user, 'Name', ['[ArrowDown]', '[ArrowDown]']); // into Contact, second
    expect(shape(definition().fields)).toEqual([['contact', ['email', 'name', 'notes', 'phone']]]);

    const parsed = parseFormDef(definition());
    expect(parsed.success).toBe(true);
    const preview = view.container.querySelector('.lf-builder-preview form')!;
    const standalone = render(<Form definition={definition()} />).container.querySelector('form')!;
    const normalizeIds = (html: string) => html.replace(/(:r[0-9a-z]+:|«r[0-9a-z]+»|_r_[0-9a-z]+_)/g, 'ID');
    expect(normalizeIds(preview.outerHTML)).toBe(normalizeIds(standalone.outerHTML));
  });
});

describe('pointer drag-and-drop', () => {
  // dnd-kit swallows clicks for 50ms after a pointer drag, so the drop isn't also a click.
  afterEach(() => new Promise((resolve) => setTimeout(resolve, 60)));

  /** Pointer coordinates at a fraction down the row or drop area. */
  const at = (element: Element, fraction = 0.5) => {
    const rect = element.getBoundingClientRect();
    return { clientX: rect.left + 30, clientY: rect.top + rect.height * fraction };
  };
  const pointer = (element: Element, to: () => { clientX: number; clientY: number }) => {
    const from = at(element);
    fireEvent.pointerDown(element, { ...from, isPrimary: true, button: 0 });
    fireEvent.pointerMove(document, { clientX: from.clientX, clientY: from.clientY + 10 });
    const target = to();
    fireEvent.pointerMove(document, target);
    fireEvent.pointerUp(document, target);
  };

  it('drops a palette entry into a section as one undo step', async () => {
    const { emitted, definition, announcement } = setup();
    const palette = within(screen.getByRole('region', { name: 'Palette' }));
    pointer(palette.getByRole('button', { name: 'Checkbox' }), () => at(document.querySelector('[data-select-id="email"]')!.parentElement!, 0.75));
    expect(shape(definition().fields)).toEqual(['name', ['contact', ['email', 'checkbox1', 'phone']], 'notes']);
    expect(announcement()).toBe('Added Checkbox at position 2 in section Contact.');
    expect(emitted).toHaveLength(1);
  });

  it('reorders by dragging a row, and nests into an empty section', async () => {
    const initial: FormDef = { ...start, fields: [...start.fields, { kind: 'section', id: 'extra', title: 'Extra', fields: [] }] };
    const { definition } = setup(initial);
    const row = (id: string) => document.querySelector(`[data-select-id="${id}"]`)!;
    pointer(row('notes'), () => at(row('name').parentElement!, 0.25));
    expect(shape(definition().fields)).toEqual(['notes', 'name', ['contact', ['email', 'phone']], ['extra', []]]);
    pointer(row('name'), () => at(document.querySelector('p.lf-builder-drop-end')!));
    expect(shape(definition().fields)).toEqual(['notes', ['contact', ['email', 'phone']], ['extra', ['name']]]);
  });

  it('treats a press without movement as a click, not a drag', async () => {
    const { user, definition, emitted } = setup();
    const entry = within(screen.getByRole('region', { name: 'Palette' })).getByRole('button', { name: 'Checkbox' });
    fireEvent.pointerDown(entry, { ...at(entry), isPrimary: true, button: 0 });
    fireEvent.pointerMove(document, { ...at(entry), clientX: at(entry).clientX + 3 });
    fireEvent.pointerUp(document, at(entry));
    expect(emitted).toHaveLength(0);
    await user.click(entry);
    expect(shape(definition().fields)).toEqual(['name', ['contact', ['email', 'phone']], 'notes', 'checkbox1']);
  });

  it('adds a field, not a section, for a custom type named "section", by click and by drag', async () => {
    const legal = defineFieldType<string>({ type: 'section', label: 'Legal clause', emptyValue: '', toText: (value) => value, Edit: () => null });
    const { user, definition } = setup(start, defaultRegistry.with(legal));
    const palette = within(screen.getByRole('region', { name: 'Palette' }));
    await user.click(palette.getByRole('button', { name: 'Legal clause' }));
    pointer(palette.getByRole('button', { name: 'Legal clause' }), () => at(document.querySelector('[data-select-id="email"]')!.parentElement!, 0.25));
    const added = [definition().fields[3], (definition().fields[1] as { fields: FormItem[] }).fields[0]];
    expect(added).toEqual([
      { id: 'section1', type: 'section', label: 'Legal clause' },
      { id: 'section2', type: 'section', label: 'Legal clause' },
    ]);
    // The palette's own Section entry still adds a section (after the selected field, in Contact).
    await new Promise((resolve) => setTimeout(resolve, 60));
    await user.click(palette.getByRole('button', { name: 'Section' }));
    expect((definition().fields[1] as { fields: FormItem[] }).fields[1]).toMatchObject({ kind: 'section', id: 'section3', fields: [] });
  });

  it('adds a field for a custom type named "repeat", and a repeating group from the palette by drag', async () => {
    const clause = defineFieldType<string>({ type: 'repeat', label: 'Repeat clause', emptyValue: '', toText: (value) => value, Edit: () => null });
    const { user, definition, announcement } = setup(start, defaultRegistry.with(clause));
    const palette = within(screen.getByRole('region', { name: 'Palette' }));
    await user.click(palette.getByRole('button', { name: 'Repeat clause' }));
    expect(definition().fields[3]).toEqual({ id: 'repeat1', type: 'repeat', label: 'Repeat clause' });
    await new Promise((resolve) => setTimeout(resolve, 60));
    pointer(palette.getByRole('button', { name: 'Repeating group' }), () => at(document.querySelector('[data-select-id="email"]')!.parentElement!, 0.25));
    expect((definition().fields[1] as { fields: FormItem[] }).fields[0]).toEqual({ kind: 'repeat', id: 'repeat2', title: 'Repeating group', fields: [] });
    expect(announcement()).toBe('Added Repeating group at position 1 in section Contact.');
  });
});

describe('describeDrop', () => {
  it('names the position and section, and starts each sentence with a capital', () => {
    const newSection = { source: { kind: 'new-section' } as const, name: 'new section' };
    expect(describeDrop(start, newSection, resolveDrop(start, newSection.source, { kind: 'item', id: 'phone' }, 'after'))).toBe(
      'New section: position 3 of 3 in section Contact.',
    );
    const name = { source: { kind: 'item', id: 'name' } as const, name: 'Name' };
    expect(describeDrop(start, name, resolveDrop(start, name.source, { kind: 'end', parent: null }, 'inside'))).toBe('Name: position 3 of 3 in the form.');
  });
});
