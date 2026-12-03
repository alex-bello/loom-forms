import type { FieldRegistry } from './registry';
import type { FormDef, FormValues } from './schema';
import { groupTextEntries, renderWith, type Formatter, type TextEntry, type TextOptions } from './text';

/**
 * Characters escaped wherever they appear: backslash itself; code (`);
 * emphasis (* _); links and images ([ ]); raw HTML and autolinks (< >);
 * GFM tables and strikethrough (| ~); entities (&); headings (#), escaped
 * everywhere so a trailing `#` is never read as a heading's closing sequence;
 * and `@`, which starts a GFM email autolink.
 */
const INLINE_SPECIAL = /[\\`*_[\]<>|~&#@]/g;

/**
 * GFM turns bare URLs into links by scanning the raw text, before backslash
 * escapes apply, so escapes inside a URL would show up in its text and href.
 * Escaping the character that makes it a URL (`https:` → `https\:`,
 * `www.` → `www\.`) stops the link from forming instead.
 */
const AUTOLINK_PROTOCOL = /(https?|mailto|xmpp):/gi;
const AUTOLINK_WWW = /(www)\./gi;

/**
 * Escapes plain text so CommonMark and GFM renderers show it literally.
 *
 * - Backslash-escapes the inline syntax characters above, anywhere, and
 *   breaks GFM's bare URL and email autolinks so they stay literal text.
 * - Escapes markers that only matter at the start of a line: list items
 *   (`-`, `+`, `1.`, `1)`) and setext underlines (`=`, `-`).
 * - Trims each line: leading spaces would start an indented code block and two
 *   trailing spaces a hard break.
 * - Keeps line breaks (normalized to `\n`); the caller decides how to render them.
 */
export function escapeMd(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) =>
      line
        .trim()
        .replace(INLINE_SPECIAL, '\\$&')
        .replace(AUTOLINK_PROTOCOL, '$1\\:')
        .replace(AUTOLINK_WWW, '$1\\.')
        .replace(/^([-+=])/, '\\$1')
        .replace(/^(\d{1,9})([.)])/, '$1\\$2'),
    )
    .join('\n');
}

/** Escapes text that must stay on one line (labels, titles). */
function escapeInline(text: string): string {
  return escapeMd(text.replace(/\s*[\r\n]+\s*/g, ' '));
}

/**
 * Escaped lines grouped into paragraphs at blank lines, with leading,
 * trailing and repeated blank lines dropped.
 */
function paragraphs(text: string): string[][] {
  const groups: string[][] = [[]];
  for (const line of escapeMd(text).split('\n')) {
    if (line !== '') groups[groups.length - 1]!.push(line);
    else if (groups[groups.length - 1]!.length > 0) groups.push([]);
  }
  return groups.filter((group) => group.length > 0);
}

/**
 * `- **Label:** value`. A value with several lines starts on the next line,
 * indented two spaces so it stays inside the list item, with a hard break
 * (`\`) at the end of each line and blank lines between paragraphs.
 */
function formatEntry({ label, text }: TextEntry, marker: '-' | '*'): string {
  const head = `${marker} **${escapeInline(label)}:**`;
  const blocks = paragraphs(text);
  if (blocks.length === 0) return head;
  if (blocks.length === 1 && blocks[0]!.length === 1) return `${head} ${blocks[0]![0]}`;
  const body = blocks.map((lines) => lines.map((line) => `  ${line}`).join('\\\n')).join('\n\n');
  return `${head}\\\n${body}`;
}

export interface MarkdownOptions extends TextOptions {
  /** Start with the form's title as `## Title`, then its description. Off by default. */
  title?: boolean;
}

/**
 * Markdown: a bulleted list with one item per answered field. Titled sections,
 * titled repeating groups and each item of a repeating group become headings
 * (`###` at the top level, one level deeper per nesting, at most `######`),
 * each followed by its own list. Every label, value and title is escaped.
 */
export function markdownFormatter(options: MarkdownOptions = {}): Formatter {
  return {
    format(entries, definition, context) {
      const blocks: string[] = [];
      if (options.title) {
        if (definition.title) blocks.push(`## ${escapeInline(definition.title)}`);
        if (definition.description) {
          blocks.push(...paragraphs(definition.description).map((lines) => lines.join('\\\n')));
        }
      }
      // Two lists separated only by a blank line would merge into one, so a
      // group without a heading of its own switches the bullet character,
      // which CommonMark treats as the start of a new list.
      let marker: '-' | '*' = '*';
      groupTextEntries(entries, context?.messages).forEach(({ headings, entries: group, moreItems }, index) => {
        for (const { title, level } of headings) {
          blocks.push(`${'#'.repeat(Math.min(2 + level, 6))} ${escapeInline(title)}`);
        }
        marker = headings.length > 0 || index === 0 ? '-' : marker === '-' ? '*' : '-';
        blocks.push(group.map((entry) => formatEntry(entry, marker)).join('\n'));
        if (moreItems) blocks.push(escapeInline(moreItems.text));
      });
      return blocks.join('\n\n');
    },
  };
}

/**
 * Markdown rendering of a definition and its values, with no React. Empty
 * fields are left out, as in `renderText`; the title is included only with
 * `{ title: true }`. Safe for untrusted labels and values in CommonMark and GFM
 * renderers: they always render as literal text.
 */
export function renderMarkdown(
  def: FormDef,
  values: FormValues,
  registry?: FieldRegistry,
  options?: MarkdownOptions,
): string {
  return renderWith(markdownFormatter(options), def, values, registry, options);
}
