import { parseFormDef, type FormDef } from '@loom-forms/core';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FormBuilder } from './FormBuilder';
import { defaultBuilderMessages } from './messages';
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

const start: FormDef = {
  id: 'trip',
  version: 1,
  title: 'Trip',
  fields: [
    { id: 'name', type: 'text', label: 'Name' },
    { kind: 'step', id: 'who', title: 'Who', fields: [{ id: 'email', type: 'text', label: 'Email' }] },
    { kind: 'section', id: 'extras', title: 'Extras', fields: [{ id: 'note', type: 'text', label: 'Note' }] },
    { kind: 'step', id: 'where', title: 'Where', showIf: { field: 'later', isNotEmpty: true }, fields: [{ id: 'later', type: 'text', label: 'Later' }] },
  ],
};

function setup(initial: FormDef = start, messages = undefined as Parameters<typeof FormBuilder>[0]['messages']) {
  const emitted: FormDef[] = [];
  let current = initial;
  function Harness() {
    const [definition, setDefinition] = useState(initial);
    current = definition;
    return (
      <FormBuilder
        definition={definition}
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
  const select = (id: string) => user.click(document.querySelector(`[data-select-id="${id}"]`)!);
  const palette = () => within(screen.getByRole('region', { name: 'Palette' }));
  return { user, view, select, palette, emitted, definition: () => current, announcement: () => liveRegion() };
}

const topLevelIds = (def: FormDef) => def.fields.map((item) => item.id);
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


describe('steps in the builder', () => {
  it('adds a step from the palette at the top level, even with a nested item selected, and shows it as a step', async () => {
    const { user, select, palette, definition, announcement } = setup();
    await select('email');
    await user.click(palette().getByRole('button', { name: 'Step' }));
    expect(topLevelIds(definition())).toEqual(['name', 'who', 'step1', 'extras', 'where']);
    expect(definition().fields[2]).toEqual({ kind: 'step', id: 'step1', title: 'Step', fields: [] });
    expect(announcement()).toBe('Added Step to the form.');
    expect(screen.getByRole('heading', { name: 'Step: Step' })).toBeInTheDocument();
    expect(document.querySelector('[data-select-id="step1"]')!.closest('[data-kind="step"]')).toHaveTextContent('Step · step1');
    // With the step selected the hint says where palette entries go, and a field added lands inside it.
    expect(screen.getByText(/Adds to the end of the selected step/)).toBeInTheDocument();
    await user.click(palette().getByRole('button', { name: 'Text' }));
    expect((definition().fields[2] as { fields: unknown[] }).fields).toHaveLength(1);
    expect(parseFormDef(definition()).success).toBe(true);
  });

  it('edits a step: id, title, description and showIf, and the JSON round-trips', async () => {
    const { user, select, definition, emitted } = setup();
    await select('who');
    const panel = within(screen.getByRole('group', { name: 'Step properties' }));
    const title = panel.getByRole('textbox', { name: 'Title' });
    await user.clear(title);
    await user.type(title, 'About you');
    await user.type(panel.getByRole('textbox', { name: 'Description' }), 'Tell us');
    const showIf = screen.getByRole('textbox', { name: /showIf/ });
    fireEvent.change(showIf, { target: { value: '{"field": "name", "isNotEmpty": true}' } });
    fireEvent.blur(showIf);
    const id = panel.getByRole('textbox', { name: /^ID/ });
    await user.clear(id);
    await user.type(id, 'person');
    await waitFor(() => expect(definition().fields[1]).toMatchObject({ kind: 'step', id: 'person', title: 'About you', description: 'Tell us', showIf: { field: 'name', isNotEmpty: true } }));
    expect(screen.getByRole('heading', { name: 'Step: About you' })).toBeInTheDocument();
    const parsed = parseFormDef(JSON.parse(JSON.stringify(definition())));
    expect(parsed.success && parsed.data).toEqual(definition());
    expect(emitted.length).toBeGreaterThan(0);
  });

  it('sets, persists and clears step Columns, as undoable steps', async () => {
    const { user, select, definition } = setup();
    await select('who');
    const columns = () => within(screen.getByRole('group', { name: 'Step properties' })).getByRole('spinbutton', { name: 'Columns' }) as HTMLInputElement;
    await user.type(columns(), '2');
    await waitFor(() => expect(definition().fields[1]).toMatchObject({ kind: 'step', id: 'who', columns: 2 }));
    expect(parseFormDef(definition()).success).toBe(true);
    await user.click(screen.getByRole('tab', { name: 'JSON' }));
    expect((JSON.parse(screen.getByLabelText('Definition JSON').textContent!).fields[1] as { columns?: number }).columns).toBe(2);
    await user.click(screen.getByRole('tab', { name: 'Preview' }));
    await select('who');
    expect(columns().value).toBe('2');
    await user.clear(columns());
    await waitFor(() => expect(definition().fields[1]).not.toHaveProperty('columns'));
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(definition().fields[1]).toMatchObject({ columns: 2 });
  });

  it('reorders with the buttons and Alt+Arrow, duplicates and deletes, each as one undo step', async () => {
    const { user, select, definition, announcement } = setup();
    await select('where');
    await user.click(screen.getByRole('button', { name: 'Move Where up' }));
    expect(topLevelIds(definition())).toEqual(['name', 'who', 'where', 'extras']);
    expect(announcement()).toBe('Moved Where to position 3 in the form.');
    await user.keyboard('{Alt>}{ArrowUp}{/Alt}');
    expect(topLevelIds(definition())).toEqual(['name', 'where', 'who', 'extras']);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(topLevelIds(definition())).toEqual(['name', 'who', 'where', 'extras']);

    await select('who');
    await user.click(screen.getByRole('button', { name: 'Duplicate Who' }));
    expect(announcement()).toBe('Duplicated Who.');
    expect(topLevelIds(definition())).toEqual(['name', 'who', 'who1', 'where', 'extras']);
    expect(parseFormDef(definition()).success).toBe(true);

    await select('who1');
    await user.click(screen.getByRole('button', { name: 'Delete Who' }));
    expect(announcement()).toBe('Deleted Who.');
    expect(topLevelIds(definition())).toEqual(['name', 'who', 'where', 'extras']);
  });

  it('offers only the form as a destination for "Move to" on a step', async () => {
    const { select } = setup();
    await select('who');
    const options = within(screen.getByLabelText('Move Who to')).queryAllByRole('option').map((option) => option.textContent);
    expect(options).toEqual(['Move to…']);
    await select('name');
    expect(within(screen.getByLabelText('Move Name to')).queryAllByRole('option').map((option) => option.textContent)).toContain('step Who');
  });

  it('shows problems on the step that has them', async () => {
    const { select } = setup();
    const row = document.querySelector('[data-select-id="where"]')!;
    expect(row.querySelector('.lf-builder-badge')).toHaveTextContent('2');
    expect(document.querySelector('[data-select-id="who"] .lf-builder-badge')).toBeNull();
    await select('where');
    expect(screen.getByRole('heading', { name: 'Step: Where' })).toBeInTheDocument();
    expect(screen.getByText(/may only read fields in earlier steps/)).toBeInTheDocument();
  });

  describe('keyboard drag', () => {
    it('reorders a step, announcing positions with the step name from the catalog', async () => {
      const { user, definition } = setup(start, pseudo(defaultBuilderMessages));
      const nameHandle = () => screen.getByRole('button', { name: '⟦Drag Where⟧' });
      act(() => nameHandle().focus());
      await user.keyboard('[Space]');
      await waitFor(() => expect(liveRegion()).toBe('⟦Where would stay where it is.⟧'));
      const seen: string[] = [];
      for (let presses = 0; presses < 12 && !seen.includes('⟦Where: position 2 of 4 in ⟦the form⟧.⟧'); presses += 1) {
        const before = liveRegion();
        await user.keyboard('[ArrowUp]');
        await waitFor(() => expect(liveRegion()).not.toBe(before));
        seen.push(liveRegion()!);
      }
      expect(seen).toContain('⟦Where: position 2 of 4 in ⟦the form⟧.⟧');
      // Stops inside the section are refused with the step reason, not offered as a drop.
      expect(seen.some((text) => text.startsWith('⟦Where cannot go here: ⟦A step can only go at the top level'))).toBe(true);
      await user.keyboard('[Space]');
      await waitFor(() => expect(definition().fields.map((item) => item.id)).toEqual(['name', 'where', 'who', 'extras']));
      expect(liveRegion()).toBe('⟦Moved Where to position 2 in ⟦the form⟧.⟧');
    });

    it('refuses a step dropped into a section, saying why and changing nothing', async () => {
      const { user, definition, emitted } = setup();
      act(() => handle('Where').focus());
      await user.keyboard('[Space]');
      await waitFor(() => expect(liveRegion()).toBe('Where would stay where it is.'));
      let refusal: string | undefined;
      for (let presses = 0; presses < 12 && !refusal; presses += 1) {
        const before = liveRegion();
        await user.keyboard('[ArrowUp]');
        await waitFor(() => expect(liveRegion()).not.toBe(before));
        if (liveRegion()!.includes('cannot go here')) refusal = liveRegion()!;
      }
      expect(refusal).toBe('Where cannot go here: A step can only go at the top level of the form, not inside a step, section or repeating group.');
      expect(document.querySelector('.lf-builder-drop-status')).toHaveTextContent(refusal!);
      await user.keyboard('[Space]');
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('A step can only go at the top level'));
      expect(liveRegion()).toBe('Not dropped: A step can only go at the top level of the form, not inside a step, section or repeating group.');
      expect(emitted).toEqual([]);
      expect(definition()).toEqual(start);
    });

    it('still adds fields to a step from the palette', async () => {
      const { user, select, palette, definition } = setup();
      await select('who');
      await user.click(palette().getByRole('button', { name: 'Text' }));
      expect((definition().fields[1] as { fields: unknown[] }).fields).toHaveLength(2);
    });
  });
});

describe('accessibility of steps in the builder', () => {
  it.each([
    ['a step', 'who'],
    ['a step with problems', 'where'],
  ])('has no axe violations with %s selected', async (_name, id) => {
    const { view, select } = setup();
    await select(id);
    expect(await axeViolations(view.container)).toEqual([]);
  });
});
