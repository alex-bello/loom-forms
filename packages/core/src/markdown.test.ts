import { micromark } from 'micromark';
import { gfm, gfmHtml } from 'micromark-extension-gfm';
import { describe, expect, it } from 'vitest';
import { escapeMd, markdownFormatter, renderMarkdown } from './markdown';
import type { FormDef } from './schema';
import { renderText, renderWith, textFormatter, type Formatter } from './text';

/** CommonMark + GFM, as most renderers (GitHub, Forgejo, many email tools) use. */
const toHtml = (markdown: string) => micromark(markdown, { extensions: [gfm()], htmlExtensions: [gfmHtml()] });

/** Element names used in a piece of HTML. */
const tagsIn = (html: string) => new Set([...html.matchAll(/<\/?([a-z][a-z0-9]*)/gi)].map((match) => match[1]!.toLowerCase()));

/** The visible text of micromark's HTML: line breaks as `\n`, paragraphs as blank lines. */
function textOf(html: string): string {
  return html
    .replace(/<br\s*\/?>\n?/g, '\n')
    .replace(/<\/p>\s*<p>/g, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim();
}

/** What a value should read as after markdown's documented whitespace handling. */
function expectedText(value: string): string {
  const groups: string[][] = [[]];
  for (const line of value.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim())) {
    if (line !== '') groups[groups.length - 1]!.push(line);
    else if (groups[groups.length - 1]!.length > 0) groups.push([]);
  }
  return groups
    .filter((group) => group.length > 0)
    .map((group) => group.join('\n'))
    .join('\n\n');
}

/** Only list structure, emphasis for labels, and line breaks may appear. */
const ALLOWED_TAGS = new Set(['ul', 'li', 'p', 'strong', 'br']);

/** Markdown and HTML syntax a respondent or form author might type, on purpose or not. */
const HOSTILE_SINGLE_LINE = [
  '*emphasis*',
  '_emphasis_',
  '**strong**',
  '__strong__',
  '***both***',
  'snake_case_name',
  '# heading',
  '## heading ##',
  'Version #',
  '`code`',
  '``double `tick``',
  '```fence',
  '~~~fence',
  '| a | b |',
  '|---|---|',
  '- item',
  '+ item',
  '* item',
  '1. item',
  '1) item',
  '> quote',
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  '<!-- comment -->',
  '<div>block</div>',
  '<https://example.com>',
  '[link](https://example.com)',
  '[link](javascript:alert(1))',
  '![image](https://example.com/x.png)',
  '[ref]: https://example.com',
  '[^1] footnote',
  '&amp; &lt;b&gt; &#60; &copy;',
  'trailing backslash \\',
  'a\\*b already escaped',
  '\\',
  '***',
  '---',
  '___',
  '~~strike~~',
  '~single~',
  '- [ ] task',
  'https://example.com/a_b?c=1&d=2',
  'HTTPS://EXAMPLE.COM',
  'www.example.com',
  'x_www.example.com',
  'ada@example.com',
  'mailto:ada@example.com',
  'xmpp:ada@example.com',
  'javascript:alert(1)',
  'emoji 🎉 and ünïcödé',
  'Tab\tseparated',
  '  padded  ',
] as const;

const HOSTILE_MULTI_LINE = [
  'Line one\nLine two',
  'Windows\r\nline endings\rand old Mac',
  'heading\n===',
  'paragraph\n---',
  'First\n\nSecond paragraph',
  '    indented code\n    more',
  '```\nfenced\n```',
  '| a | b |\n| - | - |\n| 1 | 2 |',
  '- a\n- b',
  '> quote\n> more',
  '\n\nleading blanks\n\n\n\ntrailing\n\n',
  'two trailing spaces  \nnext line',
  '<div>\n<script>alert(1)</script>\n</div>',
] as const;

/** A one-field definition; the value goes in `{ a: … }`. */
const single = (label: string): FormDef => ({ id: 'f', version: 1, fields: [{ id: 'a', type: 'text', label }] });

describe('escapeMd', () => {
  it.each([
    ['plain text', 'plain text'],
    ['*a* _b_ `c`', '\\*a\\* \\_b\\_ \\`c\\`'],
    ['[x](y) <b> & | ~ #', '\\[x\\](y) \\<b\\> \\& \\| \\~ \\#'],
    ['# title', '\\# title'],
    ['- item', '\\- item'],
    ['+ item', '\\+ item'],
    ['=====', '\\====='],
    ['12. item', '12\\. item'],
    ['3) item', '3\\) item'],
    ['1999 was a year', '1999 was a year'],
    ['a\\b', 'a\\\\b'],
    ['https://x.io', 'https\\://x.io'],
    ['www.x.io', 'www\\.x.io'],
    ['ada@example.com', 'ada\\@example.com'],
    ['   padded   ', 'padded'],
    ['one\r\n  two  ', 'one\ntwo'],
  ])('escapes %o as %o', (input, expected) => {
    expect(escapeMd(input)).toBe(expected);
  });

  it('keeps text that already contains escapes literal', () => {
    expect(textOf(toHtml(escapeMd('\\*not emphasis\\*')))).toBe('\\*not emphasis\\*');
  });
});

describe('renderMarkdown with hostile input', () => {
  it.each(HOSTILE_SINGLE_LINE)('renders the value %o literally', (value) => {
    const html = toHtml(renderMarkdown(single('Label'), { a: value }));
    expect([...tagsIn(html)].filter((tag) => !ALLOWED_TAGS.has(tag))).toEqual([]);
    expect(textOf(html)).toBe(`Label: ${expectedText(value)}`);
  });

  it.each(HOSTILE_SINGLE_LINE)('renders the label %o literally', (label) => {
    const html = toHtml(renderMarkdown(single(label), { a: 'x' }));
    expect([...tagsIn(html)].filter((tag) => !ALLOWED_TAGS.has(tag))).toEqual([]);
    expect(textOf(html)).toBe(`${expectedText(label)}: x`);
  });

  it.each(HOSTILE_MULTI_LINE)('renders the multi-line value %o literally, line by line', (value) => {
    const html = toHtml(renderMarkdown(single('Label'), { a: value }));
    expect([...tagsIn(html)].filter((tag) => !ALLOWED_TAGS.has(tag))).toEqual([]);
    expect(textOf(html)).toBe(`Label:\n${expectedText(value)}`);
  });

  it.each(HOSTILE_MULTI_LINE)('joins the multi-line label %o onto one line', (label) => {
    const html = toHtml(renderMarkdown(single(label), { a: 'x' }));
    expect(tagsIn(html)).toEqual(new Set(['ul', 'li', 'strong']));
    expect(textOf(html)).toBe(`${label.trim().split(/\s*[\r\n]+\s*/).join(' ')}: x`);
  });

  it('renders a hostile title and description literally', () => {
    const def: FormDef = {
      id: 'f',
      version: 1,
      title: '# <script>alert(1)</script> *Signup* #',
      description: '> [click](javascript:alert(1))\n\n- not a list',
      fields: [{ id: 'a', type: 'text', label: 'A' }],
    };
    const html = toHtml(renderMarkdown(def, { a: 'x' }, undefined, { title: true }));
    expect([...tagsIn(html)].filter((tag) => !ALLOWED_TAGS.has(tag) && tag !== 'h2')).toEqual([]);
    expect(html).toContain('<h2># &lt;script&gt;alert(1)&lt;/script&gt; *Signup* #</h2>');
    expect(textOf(html)).toContain('> [click](javascript:alert(1))\n\n- not a list');
  });
});

const representative: FormDef = {
  id: 'event',
  version: 3,
  title: 'Event registration',
  description: 'Tell us who is coming.\nWe never share your details.',
  fields: [
    { id: 'name', type: 'text', label: 'Full name' },
    { id: 'contact.email', type: 'text', label: 'Email', props: { inputType: 'email' } },
    { id: 'contact.phone', type: 'text', label: 'Phone' },
    {
      id: 'ticket',
      type: 'select',
      label: 'Ticket type',
      props: {
        options: [
          { value: 'standard', label: 'Standard' },
          { value: 'vip', label: 'VIP (front row)' },
        ],
      },
    },
    { id: 'guests', type: 'number', label: 'Additional guests' },
    { id: 'notes', type: 'textarea', label: 'Dietary requirements or notes' },
    { id: 'newsletter', type: 'checkbox', label: 'Send me updates' },
    { id: 'terms', type: 'checkbox', label: 'I agree to the code of conduct' },
    { id: 'referral_code', type: 'text' },
    { id: 'address', type: 'address', label: 'Address' },
  ],
};

const representativeValues = {
  name: 'Ada Lovelace',
  contact: { email: 'ada@example.com', phone: '' },
  ticket: 'vip',
  guests: 2,
  notes: 'Vegetarian\nNo *nuts*, please\n\n# Allergies: none',
  newsletter: false,
  terms: true,
  referral_code: 'SPRING_2026',
  address: { city: 'London' },
};

describe('renderMarkdown', () => {
  it('writes a bulleted list in the documented layout', () => {
    expect(renderMarkdown(representative, representativeValues)).toMatchSnapshot();
  });

  it('adds the escaped title and description with { title: true }', () => {
    expect(renderMarkdown(representative, representativeValues, undefined, { title: true })).toMatchSnapshot();
  });

  it('leaves out empty fields by the same rule as renderText', () => {
    const markdown = renderMarkdown(representative, representativeValues);
    expect(markdown).not.toContain('Phone');
    expect(markdown).toContain('- **Send me updates:** No');
    const textLabels = renderText(representative, representativeValues)
      .split('\n')
      .filter((line) => /^\S.*:/.test(line))
      .map((line) => line.slice(0, line.indexOf(':')));
    const markdownLabels = [...markdown.matchAll(/^- \*\*(.+?):\*\*/gm)].map((match) => match[1]!.replace(/\\(.)/g, '$1'));
    expect(markdownLabels).toEqual(textLabels);
  });

  it('returns an empty string, or only the title block, when nothing is answered', () => {
    expect(renderMarkdown(representative, {})).toBe('');
    expect(renderMarkdown(representative, {}, undefined, { title: true })).toBe(
      '## Event registration\n\nTell us who is coming.\\\nWe never share your details.',
    );
  });

  it('renders a tight list, with hard breaks inside a multi-line value', () => {
    const html = toHtml(renderMarkdown(representative, { ...representativeValues, notes: 'Vegetarian\nNo *nuts*, please' }));
    expect(html).toContain('<li><strong>Full name:</strong> Ada Lovelace</li>');
    expect(html).toContain('<li><strong>Email:</strong> ada@example.com</li>');
    expect(html).toContain('<li><strong>Dietary requirements or notes:</strong><br />\nVegetarian<br />\nNo *nuts*, please</li>');
  });

  it('keeps a blank line inside a value as a paragraph within the same item', () => {
    // A blank line inside an item makes CommonMark render the list as "loose",
    // so every item's content is wrapped in <p>; the answers are unchanged.
    const html = toHtml(renderMarkdown(representative, representativeValues));
    expect(html.match(/<li>/g)).toHaveLength(9);
    expect(html).toContain('<strong>Dietary requirements or notes:</strong><br />\nVegetarian<br />\nNo *nuts*, please</p>\n<p># Allergies: none</p>\n</li>');
  });
});

describe('Formatter', () => {
  it('renderWith passes only answered entries, in order, to a custom formatter', () => {
    const csv: Formatter = {
      format: (entries, definition) =>
        [definition.id, ...entries.map((entry) => `${entry.field.id},${JSON.stringify(entry.text)}`)].join('\n'),
    };
    expect(renderWith(csv, representative, { name: 'Ada', guests: 0, newsletter: true })).toBe(
      ['event', 'name,"Ada"', 'guests,"0"', 'newsletter,"Yes"'].join('\n'),
    );
  });

  it('renderText is the text formatter', () => {
    expect(renderText(representative, representativeValues)).toBe(
      renderWith(textFormatter, representative, representativeValues),
    );
  });

  it('markdownFormatter is the formatter behind renderMarkdown', () => {
    expect(renderWith(markdownFormatter({ title: true }), representative, representativeValues)).toBe(
      renderMarkdown(representative, representativeValues, undefined, { title: true }),
    );
  });
});
