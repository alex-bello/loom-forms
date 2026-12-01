import { isValidElement } from 'react';

/**
 * A pseudo-locale: every string in `catalog`, and every string a catalog
 * function returns, wrapped in ⟦…⟧. Rendering with it shows at a glance (and
 * `untranslated` checks) which text did not come from the catalog.
 */
export function pseudo<T extends object>(catalog: T): T {
  const wrap = (value: unknown): unknown => {
    if (typeof value === 'string') return `⟦${value}⟧`;
    if (isValidElement(value)) return <span data-pseudo="">⟦{value}⟧</span>;
    return value;
  };
  return Object.fromEntries(
    Object.entries(catalog).map(([key, value]) => [
      key,
      typeof value === 'function' ? (...args: unknown[]) => wrap((value as (...a: unknown[]) => unknown)(...args)) : wrap(value),
    ]),
  ) as T;
}

const ATTRIBUTES = ['aria-label', 'aria-roledescription', 'placeholder', 'title', 'alt'];
const isWrapped = (text: string) => /^⟦[\s\S]*⟧$/.test(text);

/**
 * Visible text and accessible attributes under `root` that are neither from
 * the catalog (wrapped in ⟦…⟧) nor the author's content. Author content in
 * these tests starts with §; IDs, JSON and code (`code`, `pre`, `textarea`),
 * diagnostics about a definition (`[data-diagnostics]`, reported in English by
 * the schema and `checkDefinition`) and text without letters (icons, counts,
 * punctuation) are skipped.
 */
export function untranslated(root: Element): string[] {
  const found: string[] = [];
  const check = (text: string | null | undefined, where: Element | null) => {
    const trimmed = text?.trim() ?? '';
    if (!/\p{L}/u.test(trimmed)) return;
    if (where?.closest('code, pre, textarea, [data-pseudo], [data-diagnostics]')) return;
    if (isWrapped(trimmed) || trimmed.startsWith('§')) return;
    found.push(trimmed);
  };
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) check(node.textContent, node.parentElement);
  for (const element of [root, ...root.querySelectorAll('*')]) {
    for (const attribute of ATTRIBUTES) if (element.hasAttribute(attribute)) check(element.getAttribute(attribute), element);
  }
  return found;
}
