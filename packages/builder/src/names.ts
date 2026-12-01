import { isSection, type FormDef, type FormItem } from '@loom-forms/core';
import { findItem, type ParentId } from './model';

/** A readable name for an item: its label or title, falling back to its ID. */
export function itemName(item: FormItem): string {
  return (isSection(item) ? item.title : item.label) || item.id;
}

/** "the form" or "section Contact", for announcements. */
export function parentName(definition: Pick<FormDef, 'fields'>, parent: ParentId): string {
  if (parent === null) return 'the form';
  const location = findItem(definition, parent);
  return location ? `section ${itemName(location.item)}` : 'the form';
}
