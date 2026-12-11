import { mergeMessages } from '@loom-forms/core';
import { createContext, useContext, type ReactNode } from 'react';
import { describeProblem, type BuilderProblem } from './model';

/**
 * Every string `<FormBuilder>` shows or announces. Pass a partial catalog to
 * `<FormBuilder messages>`; entries left out keep their English default.
 *
 * Functions receive the parts of a sentence (names are the author's labels,
 * positions are 1-based), so a translation can put them in any order. The
 * forms inside the builder (property panel, preview) use `@loom-forms/react`'s
 * catalog from `<LoomFormsProvider messages>`.
 */
export interface BuilderMessages {
  // Toolbar
  historyToolbar: string;
  undo: string;
  redo: string;

  // Palette
  palette: string;
  paletteHeading: string;
  /** The palette entry and default title for a new section. */
  section: string;
  /** A field type's name in the palette, outline and settings; defaults to the type's own `label`. */
  typeLabel(type: string, label: string): string;
  /** How a new field reads in announcements, e.g. "new Text field". */
  newField(typeLabel: string): string;
  newSection: string;
  /** The palette entry and default title for a new step, and what one is called in the outline. */
  step: string;
  newStep: string;
  /** The palette entry and default title for a new repeating group, and what one is called in the outline. */
  repeat: string;
  newRepeat: string;
  addHintForm: string;
  addHintSection: string;
  addHintStep: string;
  addHintRepeat: string;
  addHintField: string;
  dragHint: string;

  // Structure
  structure: string;
  formSettings: string;
  problems(count: number): string;
  drag(name: string): string;
  unknownType(type: string): string;
  itemActions(name: string): string;
  moveUp(name: string): string;
  moveDown(name: string): string;
  moveTo(name: string): string;
  moveToPlaceholder: string;
  /** The button that applies the destination chosen in "Move to…". */
  moveApply: string;
  topLevel: string;
  duplicate: string;
  duplicateItem(name: string): string;
  delete: string;
  deleteItem(name: string): string;
  endOf(where: string): string;
  emptySection: string;
  emptyStep: string;
  emptyRepeat: string;
  emptyForm: string;
  /** "the form", as the target of a move or drop. */
  theForm: string;
  /** "section Contact", as the target of a move or drop. */
  inSection(name: string): string;
  /** "step Contact", as the target of a move or drop. */
  inStep(name: string): string;
  /** "repeating group Children", as the target of a move or drop. */
  inRepeat(name: string): string;

  // Announcements and errors
  added(name: string, where: string): string;
  addedAt(name: string, position: number, where: string): string;
  moved(name: string, position: number, where: string): string;
  duplicated(name: string): string;
  deleted(name: string): string;
  imported(name: string): string;
  notDone(reason: string): string;
  /** Why the editing model refused an edit or a drop. */
  problem(problem: BuilderProblem): string;

  // Drag and drop
  /** What screen readers call a drag handle (`aria-roledescription`). */
  draggable: string;
  dragInstructions: string;
  pickedUp(name: string): string;
  dropPosition(name: string, position: number, count: number, where: string): string;
  dropUnchanged(name: string): string;
  dropRefused(name: string, reason: string): string;
  dragging(name: string): string;
  notOverStructure(name: string): string;
  notDroppedOutside(name: string): string;
  notDropped(reason: string): string;
  droppedInPlace(name: string): string;
  cancelledMove(name: string): string;
  cancelledAdd: string;

  // Property panel
  properties: string;
  problemsList: string;
  formHeading: string;
  formProperties: string;
  layout: string;
  layoutDescription: string;
  layoutStandard: string;
  layoutWizard: string;
  /** The default title of the step that wraps loose items when switching to a wizard. */
  wrapStepTitle: string;
  /** After switching layout; `wrapped` is whether loose items were moved into a new first step. */
  layoutChanged(layout: string, wrapped: boolean): string;
  formId: string;
  versionHint(version: number): string;
  migrationsHint(count: number): string;
  sectionHeading(name: string): string;
  sectionProperties: string;
  stepHeading(name: string): string;
  stepProperties: string;
  repeatHeading(name: string): string;
  repeatProperties: string;
  itemLabel: string;
  itemLabelDescription: string;
  minItems: string;
  minItemsDescription(max: number): string;
  maxItems: string;
  maxItemsDescription(max: number): string;
  repeatColumnsDescription: string;
  stepColumnsDescription: string;
  formColumnsDescription: string;
  /** The JSON box for a repeating group's `defaultValue`. */
  defaultItems: string;
  defaultItemsDescription: string;
  defaultItemsMustBeArray: string;
  fieldHeading(name: string): string;
  fieldProperties: string;
  id: string;
  idDescription: string;
  label: string;
  title: string;
  description: string;
  placeholder: string;
  required: string;
  disabled: string;
  span: string;
  spanDescription: string;
  spanNoEffect: string;
  /** The Column span hint for a section: it takes a full row of its parent unless set. */
  sectionSpanDescription: string;
  columns: string;
  columnsDescription: string;
  validation: string;
  minValue: string;
  maxValue: string;
  minLength: string;
  maxLength: string;
  pattern: string;
  patternDescription: string;
  patternMessage: string;
  idNotChanged(reason: string): string;
  /** After a rename: `from` is the old ID and `step` the migration step, both already formatted as code. */
  renamedHint(from: ReactNode, step: ReactNode): ReactNode;
  /**
   * After moving fields into, out of or between repeating groups: `changes`
   * lists each old and new value path, and `steps` the `drop` steps for the
   * old paths, both already formatted as code.
   */
  movedValuesHint(changes: ReactNode, steps: ReactNode): ReactNode;
  defaultValue: string;
  defaultValueJson: string;
  typeSettings(typeLabel: string): string;
  /** A setting's label in generated type settings; `fallback` is the schema key made readable. */
  settingLabel(type: string, key: string, fallback: string): string;
  /** A choice in a generated setting's dropdown; defaults to the value itself. */
  settingOption(type: string, key: string, value: string): string;
  propsJson: string;
  propJson(key: string): string;
  propsMustBeObject: string;
  noSettings: string;
  visibility: string;
  showIf: string;
  showIfDescription: string;
  /** The group and JSON box for a field's cross-field rules (`validation.rules`). */
  fieldRules: string;
  rules: string;
  rulesDescription: string;
  rulesMustBeArray: string;
  /** The JSON box for the form's `settings`. */
  settings: string;
  settingsDescription: string;
  settingsMustBeObject: string;

  // Output and JSON
  output: string;
  preview: string;
  json: string;
  previewHasErrors: string;
  copyJson: string;
  download(fileName: string): string;
  definitionJson: string;
  importHeading: string;
  pasteLabel: string;
  importPasted: string;
  importFile: string;
  pastedText: string;
  importFailed(source: string): string;
  importedFrom(name: string, source: string): string;
  copied: string;
  copyFailed(reason: string): string;
  clipboardUnavailable: string;
  downloadUnavailable: string;
  fileTooLarge(fileName: string, kilobytes: number): string;
  rootPath: string;
  notValidJson(reason: string): string;

  // Dropdown options editor
  options: string;
  optionsEmpty: string;
  optionLabel: string;
  optionValue: string;
  /** How an option without a label or value is named, e.g. "option 2". */
  optionFallback(number: number): string;
  moveOptionUp(name: string): string;
  moveOptionDown(name: string): string;
  removeOption(name: string): string;
  addOption: string;
  /**
   * The add button's accessible name. It must contain `addOption`, the button's
   * visible text, so voice control finds it (WCAG 2.5.3, Label in Name).
   */
  addOptionTo(fieldName: string): string;
  /** The label of a new option, e.g. "Option 2". */
  newOption(number: number): string;
}

/** Starts a sentence with a capital: names like "new section" can come first. */
export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** The English catalog `<FormBuilder>` uses when no messages are given. */
export const defaultBuilderMessages: BuilderMessages = {
  historyToolbar: 'History',
  undo: 'Undo',
  redo: 'Redo',

  palette: 'Palette',
  paletteHeading: 'Add',
  section: 'Section',
  typeLabel: (_type, label) => label,
  newField: (typeLabel) => `new ${typeLabel} field`,
  newSection: 'new section',
  step: 'Step',
  newStep: 'new step',
  repeat: 'Repeating group',
  newRepeat: 'new repeating group',
  addHintForm: 'Adds to the end of the form.',
  addHintSection: 'Adds to the end of the selected section.',
  addHintStep: 'Adds to the end of the selected step.',
  addHintRepeat: 'Adds to the end of the selected repeating group.',
  addHintField: 'Adds after the selected field.',
  dragHint: 'Or drag an entry onto the structure.',

  structure: 'Structure',
  formSettings: 'Form settings',
  problems: (count) => plural(count, 'problem', 'problems'),
  drag: (name) => `Drag ${name}`,
  unknownType: (type) => `Unknown type "${type}"`,
  itemActions: (name) => `Actions for ${name}`,
  moveUp: (name) => `Move ${name} up`,
  moveDown: (name) => `Move ${name} down`,
  moveTo: (name) => `Move ${name} to`,
  moveToPlaceholder: 'Move to…',
  moveApply: 'Move',
  topLevel: 'Form (top level)',
  duplicate: 'Duplicate',
  duplicateItem: (name) => `Duplicate ${name}`,
  delete: 'Delete',
  deleteItem: (name) => `Delete ${name}`,
  endOf: (where) => `End of ${where}`,
  emptySection: 'Empty section: drag items here, or select it and add from the palette.',
  emptyStep: 'Empty step: drag items here, or select it and add from the palette.',
  emptyRepeat: 'Empty repeating group: drag fields here, or select it and add from the palette.',
  emptyForm: 'No fields yet: drag one here from the palette, or click one to add it.',
  theForm: 'the form',
  inSection: (name) => `section ${name}`,
  inStep: (name) => `step ${name}`,
  inRepeat: (name) => `repeating group ${name}`,

  added: (name, where) => `Added ${name} to ${where}.`,
  addedAt: (name, position, where) => `Added ${name} at position ${position} in ${where}.`,
  moved: (name, position, where) => `Moved ${name} to position ${position} in ${where}.`,
  duplicated: (name) => `Duplicated ${name}.`,
  deleted: (name) => `Deleted ${name}.`,
  imported: (name) => `Imported ${name}.`,
  notDone: (reason) => `Not done: ${reason}`,
  problem: describeProblem,

  draggable: 'draggable',
  dragInstructions:
    'To pick up an item, press Space or Enter. Use the up and down arrow keys to choose where it goes, then press Space or Enter to drop it there, or Escape to cancel.',
  pickedUp: (name) => `Picked up ${name}.`,
  dropPosition: (name, position, count, where) => capitalize(`${name}: position ${position} of ${count} in ${where}.`),
  dropUnchanged: (name) => capitalize(`${name} would stay where it is.`),
  dropRefused: (name, reason) => capitalize(`${name} cannot go here: ${reason}.`),
  dragging: (name) => `Dragging ${name}: move it over the structure.`,
  notOverStructure: (name) => capitalize(`${name} is not over the structure.`),
  notDroppedOutside: (name) => `Not dropped: ${name} was not over the structure.`,
  notDropped: (reason) => `Not dropped: ${reason}.`,
  droppedInPlace: (name) => `Dropped ${name} where it was.`,
  cancelledMove: (name) => `Cancelled. ${name} stays where it was.`,
  cancelledAdd: 'Cancelled. Nothing was added.',

  properties: 'Properties',
  problemsList: 'Problems',
  formHeading: 'Form',
  formProperties: 'Form properties',
  layout: 'Layout',
  layoutDescription: 'A wizard shows one step at a time. Switching to it puts the items outside any step into a new first step; switching back keeps steps as sections.',
  layoutStandard: 'Standard',
  layoutWizard: 'Wizard',
  wrapStepTitle: 'Step',
  layoutChanged: (layout, wrapped) => `Layout is now ${layout}.${wrapped ? ' Loose items moved into a new first step.' : ''}`,
  formId: 'Form ID',
  versionHint: (version) => `Version ${version}: assigned by the store when the definition is saved.`,
  migrationsHint: (count) => `${count} migration step(s); edit them in the JSON view.`,
  sectionHeading: (name) => `Section: ${name}`,
  sectionProperties: 'Section properties',
  stepHeading: (name) => `Step: ${name}`,
  stepProperties: 'Step properties',
  repeatHeading: (name) => `Repeating group: ${name}`,
  repeatProperties: 'Repeating group properties',
  itemLabel: 'Item label',
  itemLabelDescription: 'What one item is called, e.g. "Child": items are headed "Child 1", "Child 2".',
  minItems: 'Minimum items',
  minItemsDescription: (max) => `Also how many empty items a new form starts with (0–${max}).`,
  maxItems: 'Maximum items',
  maxItemsDescription: (max) => `1–${max}; leave empty for ${max}.`,
  repeatColumnsDescription: 'Grid columns inside each item (1–4).',
  stepColumnsDescription: 'Grid columns for this step (1–4). Each field\'s span is clamped to it.',
  formColumnsDescription: 'Grid columns for the form\'s top-level items (1–4). Each field\'s span is clamped to it.',
  defaultItems: 'Starting items (JSON)',
  defaultItemsDescription: 'An array of items, e.g. [{"childName": "Ada"}]. Leave empty to start with the minimum number of empty items.',
  defaultItemsMustBeArray: 'Starting items must be an array of objects',
  fieldHeading: (name) => `Field: ${name}`,
  fieldProperties: 'Field properties',
  id: 'ID',
  idDescription: 'The key of this value in submitted data.',
  label: 'Label',
  title: 'Title',
  description: 'Description',
  placeholder: 'Placeholder',
  required: 'Required',
  disabled: 'Disabled',
  span: 'Column span',
  spanDescription: 'Columns this field spans in its section (1–4).',
  sectionSpanDescription: 'Columns this section spans in its parent (1–4). Leave empty to take a full row.',
  spanNoEffect: 'No effect yet: the span only applies once the container has more than one column.',
  columns: 'Columns',
  columnsDescription: 'Grid columns for this section (1–4).',
  validation: 'Validation',
  minValue: 'Minimum value',
  maxValue: 'Maximum value',
  minLength: 'Minimum length',
  maxLength: 'Maximum length',
  pattern: 'Pattern',
  patternDescription: 'A regular expression; use ^ and $ to match the whole value.',
  patternMessage: 'Pattern message',
  idNotChanged: (reason) => `ID not changed: ${reason}`,
  renamedHint: (from, step) => (
    <>
      Renamed from {from}. Submissions already stored keep the old key: add {step} to the next version's migrations.
    </>
  ),
  movedValuesHint: (changes, steps) => (
    <>
      Moving this changes where values are stored: {changes}. A migration cannot carry stored values into or out of a repeating group, so
      submissions already stored keep them at the old path: add {steps} to the next version's migrations to remove them.
    </>
  ),
  defaultValue: 'Default value',
  defaultValueJson: 'Default value (JSON)',
  typeSettings: (typeLabel) => `${typeLabel} settings`,
  settingLabel: (_type, _key, fallback) => fallback,
  settingOption: (_type, _key, value) => value,
  propsJson: 'Props (JSON)',
  propJson: (key) => `${key} (JSON)`,
  propsMustBeObject: 'Props must be a JSON object',
  noSettings: 'This type has no settings.',
  visibility: 'Visibility',
  showIf: 'Show only when (showIf)',
  showIfDescription: 'A condition as JSON, e.g. {"field": "attending", "equals": true}. Leave empty to always show.',
  fieldRules: 'Cross-field rules',
  rules: 'Rules (JSON)',
  rulesDescription:
    'An array of rules that compare this answer with other fields, e.g. [{"require": {"field": "end", "gte": {"field": "start"}}, "message": "End must not be before start"}]. A rule can start with "if" so it applies only sometimes. Leave empty for none.',
  rulesMustBeArray: 'Rules must be an array of rules',
  settings: 'Settings (JSON)',
  settingsDescription:
    'Named values that conditions can compare with, e.g. {"passThreshold": 70}, used as {"setting": "passThreshold"}. Leave empty for none.',
  settingsMustBeObject: 'Settings must be a JSON object of text, number or true/false values',

  output: 'Output',
  preview: 'Preview',
  json: 'JSON',
  previewHasErrors: 'The definition has errors; showing the last valid version.',
  copyJson: 'Copy JSON',
  download: (fileName) => `Download ${fileName}`,
  definitionJson: 'Definition JSON',
  importHeading: 'Import',
  pasteLabel: 'Paste a definition',
  importPasted: 'Import pasted JSON',
  importFile: 'Import a file',
  pastedText: 'the pasted text',
  importFailed: (source) => `Not imported: ${source} is not a valid form definition.`,
  importedFrom: (name, source) => `Imported "${name}" from ${source}.`,
  copied: 'Copied the JSON to the clipboard.',
  copyFailed: (reason) => `Could not copy: ${reason}`,
  clipboardUnavailable: 'the clipboard is not available here',
  downloadUnavailable: 'Downloads are not available here; copy the JSON instead.',
  fileTooLarge: (fileName, kilobytes) => `Not imported: ${fileName} is larger than ${kilobytes} KB.`,
  rootPath: '(root)',
  notValidJson: (reason) => `Not valid JSON: ${reason}`,

  options: 'Options',
  optionsEmpty: 'A dropdown needs at least one option.',
  optionLabel: 'Label',
  optionValue: 'Value',
  optionFallback: (number) => `option ${number}`,
  moveOptionUp: (name) => `Move ${name} up`,
  moveOptionDown: (name) => `Move ${name} down`,
  removeOption: (name) => `Remove ${name}`,
  addOption: 'Add option',
  addOptionTo: (fieldName) => `Add option to ${fieldName}`,
  newOption: (number) => `Option ${number}`,
};

const BuilderMessagesContext = createContext<BuilderMessages>(defaultBuilderMessages);

export function BuilderMessagesProvider({ messages, children }: { messages: BuilderMessages; children: ReactNode }) {
  return <BuilderMessagesContext.Provider value={messages}>{children}</BuilderMessagesContext.Provider>;
}

/**
 * The builder's catalog in effect: inside `<FormBuilder>` the one built from
 * its `messages` prop, elsewhere the English defaults. Custom `PropsEditor`s
 * use it to match the builder's language.
 */
export function useBuilderMessages(): BuilderMessages {
  return useContext(BuilderMessagesContext);
}

/** The defaults with `overrides` applied. */
export const resolveBuilderMessages = (overrides?: Partial<BuilderMessages>): BuilderMessages => mergeMessages(defaultBuilderMessages, overrides);
