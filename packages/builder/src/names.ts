import { isContainer, isRepeat, type FormDef, type FormItem } from '@loom-forms/core';
import { defaultBuilderMessages, type BuilderMessages } from './messages';
import { findItem, type ParentId } from './model';

/** A readable name for an item: its label or title, falling back to its ID. */
export function itemName(item: FormItem): string {
  return (isContainer(item) ? item.title : item.label) || item.id;
}

/** "the form", "section Contact" or "repeating group Children", for announcements. */
export function parentName(
  definition: Pick<FormDef, 'fields'>,
  parent: ParentId,
  messages: Pick<BuilderMessages, 'theForm' | 'inSection' | 'inRepeat'> = defaultBuilderMessages,
): string {
  if (parent === null) return messages.theForm;
  const location = findItem(definition, parent);
  if (!location) return messages.theForm;
  return isRepeat(location.item) ? messages.inRepeat(itemName(location.item)) : messages.inSection(itemName(location.item));
}
