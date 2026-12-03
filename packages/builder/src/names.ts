import { isContainer, type FormDef, type FormItem } from '@loom-forms/core';
import { defaultBuilderMessages, type BuilderMessages } from './messages';
import { findItem, type ParentId } from './model';

/** A readable name for an item: its label or title, falling back to its ID. */
export function itemName(item: FormItem): string {
  return (isContainer(item) ? item.title : item.label) || item.id;
}

/** "the form" or "section Contact", for announcements. */
export function parentName(
  definition: Pick<FormDef, 'fields'>,
  parent: ParentId,
  messages: Pick<BuilderMessages, 'theForm' | 'inSection'> = defaultBuilderMessages,
): string {
  if (parent === null) return messages.theForm;
  const location = findItem(definition, parent);
  return location ? messages.inSection(itemName(location.item)) : messages.theForm;
}
