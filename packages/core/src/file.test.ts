import { describe, expect, it } from 'vitest';
import { coreRegistry, fileFieldType, fileNameProblem, fileNameProblemCode, fileRefProblem, formatFileSize, isFileAccepted, isFileRef, isSafeFileName, type FileNameProblem, type FileRef } from './builtins';
import { renderMarkdown } from './markdown';
import { checkDefinition } from './registry';
import { parseFormDef, type FieldDef } from './schema';
import { renderText } from './text';
import { validateField, validateForm } from './validation';

const file = (props?: Record<string, unknown>, extra: Partial<FieldDef> = {}): FieldDef => ({
  id: 'scan',
  type: 'file',
  label: 'Scan',
  ...(props ? { props } : {}),
  ...extra,
});
const ref = (over: Partial<FileRef> = {}): FileRef => ({ id: 'f_1', name: 'report.pdf', size: 12595, type: 'application/pdf', ...over });
const parse = (input: unknown) => {
  const result = parseFormDef(input);
  if (!result.success) throw new Error(JSON.stringify(result.issues));
  return result.data;
};
const run = (field: FieldDef, value: unknown) => validateField(field, value, coreRegistry);

describe('the file type', () => {
  it('is a built-in whose empty value is null', () => {
    expect(coreRegistry.get('file')).toBe(fileFieldType);
    expect(fileFieldType.emptyValue).toBeNull();
  });

  it('counts only null and undefined as empty', () => {
    expect(fileFieldType.isEmpty!(null)).toBe(true);
    expect(fileFieldType.isEmpty!(undefined as never)).toBe(true);
    expect(fileFieldType.isEmpty!('' as never)).toBe(false);
    expect(fileFieldType.isEmpty!(ref())).toBe(false);
  });

  describe('value shape', () => {
    it('accepts a reference', () => expect(run(file(), ref())).toBeUndefined());

    it.each([
      ['a string', 'report.pdf'],
      ['an empty string', ''],
      ['an array', []],
      ['an empty object', {}],
      ['a missing key', { id: 'a', name: 'b', size: 1 }],
      ['an extra key', { ...ref(), url: 'x' }],
      ['an empty id', ref({ id: '' })],
      ['an empty name', ref({ name: '' })],
      ['a numeric id', { ...ref(), id: 1 }],
      ['a string size', { ...ref(), size: '12' }],
      ['a negative size', ref({ size: -1 })],
      ['a fractional size', ref({ size: 1.5 })],
      ['a NaN size', ref({ size: NaN })],
      ['a non-string type', { ...ref(), type: null }],
      ['an id over the length limit', ref({ id: 'x'.repeat(257) })],
      ['a name over the length limit', ref({ name: 'x'.repeat(256) })],
      ['a type over the length limit', ref({ type: 'x'.repeat(256) })],
      ['a name with a newline', ref({ name: 'a.pdf\nb.pdf' })],
      ['a name with a NUL', ref({ name: 'a\u0000.pdf' })],
      ['a name with a C1 control', ref({ name: 'a\u0085.pdf' })],
      ['a name with a line separator', ref({ name: 'a\u2028.pdf' })],
      ['a name with a right-to-left override', ref({ name: 'evil\u202Egpj.exe' })],
      ['a name with a directional isolate', ref({ name: 'a\u2067.pdf' })],
      ['a name with a zero-width space', ref({ name: 'invoice\u200B.exe' })],
      ['a name with a word joiner', ref({ name: 'a\u2060.pdf' })],
      ['a name with a byte order mark', ref({ name: 'a\uFEFF.pdf' })],
      ['a name with a soft hyphen', ref({ name: 'a\u00AD.pdf' })],
      ['a name with a tag character', ref({ name: 'a.pdf\u{E0041}' })],
      ['an id with a zero-width space', ref({ id: 'up\u200Bload' })],
      ['a name of only a Braille blank', ref({ name: '\u2800' })],
      ['a name of only Hangul fillers', ref({ name: '\u3164\u115F' })],
      ['a name of only spaces and a no-break space', ref({ name: ' \u00A0\u3000' })],
      ['a name of only a joiner', ref({ name: '\u200D' })],
      ['a joiner next to the extension dot', ref({ name: 'report\u200D.pdf' })],
      ['a joiner at the start', ref({ name: '\u200Dreport.pdf' })],
      ['a name with a hidden payload in tag characters', ref({ name: 'a\u{1F3F4}\u{E0068}\u{E0069}\u{E007F}.pdf' })],
      ['a name with a lone high surrogate', ref({ name: 'a\uD800.pdf' })],
      ['a name with a lone low surrogate', ref({ name: 'a\uDC00.pdf' })],
      ['an id with a joiner', ref({ id: 'up\u200Dload' })],
      ['a type with a non-joiner', ref({ type: 'application/\u200Cpdf' })],
      ['a name with a variation selector run', ref({ name: 'a\u{E0100}\u{E0101}\u{E0102}\u{E0103}\u{E0104}\u{E0105}\u{E0106}\u{E0107}\u{E0108}.pdf' })],
      ['a name with a variation selector and no base', ref({ name: '\uFE0F.pdf' })],
      ['a name with a combining grapheme joiner and no base', ref({ name: '\u034Fa.pdf' })],
      ['a name with a Hangul filler beside visible text', ref({ name: 'a\u3164.pdf' })],
      ['a name with a Braille blank beside visible text', ref({ name: '\u2800\u2800.' })],
      ['a name with a Latin letter before a joiner', ref({ name: 'a\u200Db.pdf' })],
      ['a name with a Latin letter and an accent before a joiner', ref({ name: 'e\u0301\u200Cb.pdf' })],
      ['a name with a precomposed Latin letter before a non-joiner', ref({ name: '\u00E9\u200Cb.pdf' })],
      ['a name with a precomposed Latin letter before a joiner', ref({ name: '\u00E1\u200Db.pdf' })],
      ['a name with two variation selectors on one base', ref({ name: 'a\uFE0F\uFE0F.pdf' })],
      ['a name with a variation selector after a Latin letter', ref({ name: 'a\uFE0F.pdf' })],
      ['a name with a supplementary selector after a Latin letter', ref({ name: 'a\u{E0100}.pdf' })],
      ['a name with a Mongolian free variation selector', ref({ name: '\u1820\u180B.pdf' })],
      ['a name with a Khmer inherent vowel', ref({ name: '\u1780\u17B4.pdf' })],
      ['an id with a combining mark', ref({ id: 'a\u0301b' })],
      ['a type with a variation selector', ref({ type: 'application/pdf\uFE0F' })],
      ['a name with a leading space', ref({ name: ' a.pdf' })],
      ['a name with a trailing space', ref({ name: 'a.pdf ' })],
      ['an id with a space', ref({ id: 'a\u00A0b' })],
      ['a type with an ideographic space', ref({ type: 'text/plain\u3000' })],
      ['a name with an em space between characters', ref({ name: 'a\u2003b.pdf' })],
      ['a name with a thin space between characters', ref({ name: 'a\u2009b.pdf' })],
      ['a name with an ogham space mark', ref({ name: 'a\u1680b.pdf' })],
      ['a name with a medium mathematical space', ref({ name: 'a\u205Fb.pdf' })],
      ['invoice.pdf, 200 spaces and .exe', ref({ name: `invoice.pdf${' '.repeat(200)}.exe` })],
      ['a name with a run of 5 spaces', ref({ name: `a${' '.repeat(5)}b.pdf` })],
      ['a name with a run of 5 mixing the four kinds', ref({ name: 'a \u00A0\u202F\u3000 b.pdf' })],
      ['a name with a run of 5 no-break spaces', ref({ name: `a${'\u00A0'.repeat(5)}b.pdf` })],
      ['an id with a number sign', ref({ id: 'a\u0600b' })],
      ['a name with a joiner between a letter and a digit', ref({ name: '1\u200D2.pdf' })],
      ['an id with a control character', ref({ id: 'up\tload' })],
      ['a type with a control character', ref({ type: 'application/pdf\r\nX: y' })],
    ])('rejects %s', (_name, value) => {
      expect(run(file(), value)).toBe('Upload a valid file');
    });

    describe('joiners only where a script needs them', () => {
      const ZWNJ = '\u200C';
      const ZWJ = '\u200D';
      const rejected: Array<[string, string]> = [
        ['ZWNJ after a Han character', `\u6F22${ZWNJ}\u5B57.pdf`],
        ['ZWJ after a Han character', `\u6F22${ZWJ}\u5B57.pdf`],
        ['ZWNJ after a Han character at the end of the base name', `\u6F22${ZWNJ}.pdf`],
        ['ZWJ after a Han character at the very end', `\u6F22\u5B57${ZWJ}`],
        ['ZWNJ after Cyrillic', `\u043E\u0442${ZWNJ}\u0447\u0435\u0442.pdf`],
        ['ZWJ after Cyrillic at the very end', `\u043E\u0442${ZWJ}`],
        ['ZWNJ after Greek', `\u03B1${ZWNJ}\u03B2.pdf`],
        ['ZWJ after Greek', `\u03B1${ZWJ}\u03B2.pdf`],
        ['ZWNJ after Hebrew', `\u05E9${ZWNJ}\u05DC.pdf`],
        ['ZWJ after Hebrew', `\u05E9${ZWJ}\u05DC.pdf`],
        ['ZWNJ after Han and a mark', `\u6F22\u0301${ZWNJ}\u5B57.pdf`],
        ['ZWJ after Cyrillic and a mark', `\u043E\u0301${ZWJ}\u0442.pdf`],
        ['ZWNJ after Greek and a mark', `\u03B1\u0301${ZWNJ}\u03B2.pdf`],
        ['ZWJ after Hebrew and a mark', `\u05E9\u05B8${ZWJ}\u05DC.pdf`],
        ['ZWNJ after Han and an Arabic vowel mark', `\u6F22\u064B${ZWNJ}\u5B57.pdf`],
        ['ZWNJ after Cyrillic and a Devanagari mark', `\u043E\u0951${ZWNJ}\u0442.pdf`],
        ['ZWNJ after a Latin letter, not before an Arabic letter', `PDF${ZWNJ}abc.pdf`],
        ['ZWNJ after a Latin letter at the end', `PDF${ZWNJ}`],
        ['ZWNJ after a Latin letter before the dot', `PDF${ZWNJ}.pdf`],
        ['ZWJ after a Latin letter before an Arabic letter', `PDF${ZWJ}\u0647\u0627.pdf`],
        ['ZWNJ after a Latin letter before Han', `PDF${ZWNJ}\u6F22.pdf`],
        ['ZWNJ after a Latin letter before a digit', `PDF${ZWNJ}1.pdf`],
        ['ZWNJ after a Latin letter, accent and Devanagari mark before Latin', `a\u0301\u0951${ZWNJ}b.pdf`],
        ['ZWNJ after an Arabic-Indic digit', `\u0663${ZWNJ}\u0647.pdf`],
        ['ZWNJ after an Arabic comma', `\u060C${ZWNJ}\u0647.pdf`],
        ['ZWNJ after a digit before an Arabic letter', `1${ZWNJ}\u0647.pdf`],
        ['two joiners after an Arabic letter', `\u0647${ZWNJ}${ZWNJ}\u0627.pdf`],
        ['ZWNJ then ZWJ after an Arabic letter', `\u0647${ZWNJ}${ZWJ}\u0627.pdf`],
        ['ZWNJ after a modifier apostrophe shared with Latin (U+02BC)', `O\u02BC${ZWNJ}x.pdf`],
        ['ZWJ after a modifier apostrophe on Cyrillic', `\u042F\u02BC${ZWJ}.pdf`],
        ['ZWNJ after a tatweel on a Latin letter', `a\u0640${ZWNJ}.pdf`],
        ['ZWNJ after a Latin letter before a tatweel', `a${ZWNJ}\u0640`],
        ['ZWNJ after a Vedic letter on a Cyrillic letter', `\u044F\u1CE9${ZWNJ}x.pdf`],
        ['a joiner after a Thaana letter', `\u0780${ZWNJ}\u0781.pdf`],
        ['a joiner after a Mongolian letter', `\u1820${ZWJ}\u1821.pdf`],
        ['a joiner after a symbol before an emoji', `+${ZWJ}\u{1F4BB}.png`],
        ['a joiner after a Latin letter before an emoji', `a${ZWJ}\u{1F4BB}.png`],
        ['a joiner after an emoji before a letter', `\u{1F469}${ZWJ}a.png`],
        ['a joiner after an emoji at the very end', `\u{1F469}${ZWJ}`],
        ['a joiner at the start before an emoji', `${ZWJ}\u{1F4BB}.png`],
      ];
      const accepted: Array<[string, string]> = [
        ['a Persian word with a ZWNJ', 'می\u200Cخواهم.pdf'],
        ['a Persian ZWNJ before the dot', 'فایل\u200C.pdf'],
        ['a Persian ZWNJ after a vowel mark', 'ک\u064E\u200Cا.pdf'],
        ['a ZWNJ between a Latin and an Arabic letter', 'PDF\u200Cها.pdf'],
        ['a ZWNJ between a Latin letter with an accent and an Arabic letter', 'e\u0301\u200Cها.pdf'],
        ['a Devanagari virama and ZWJ', 'क्\u200Dष.pdf'],
        ['a Devanagari virama and ZWNJ', 'क्\u200Cष.pdf'],
        ['a Devanagari word after Latin text', 'a क्\u200Dष.pdf'],
        ['a Bengali ZWNJ', 'র\u09CD\u200Cক.pdf'],
        ['a Bengali ra-phala with ZWJ', 'র\u09CD\u200Dয.pdf'],
        ['a Gurmukhi ZWJ', 'ਕ\u0A4D\u200Dਖ.pdf'],
        ['a Gujarati ZWNJ', 'ક\u0ACD\u200Cષ.pdf'],
        ['an Oriya ZWJ', 'କ\u0B4D\u200Dଷ.pdf'],
        ['a Tamil ZWNJ', 'க\u0BCD\u200Cஷ.pdf'],
        ['a Telugu ZWJ', 'క\u0C4D\u200Dష.pdf'],
        ['a Kannada ZWJ', 'ಕ\u0CCD\u200Dಷ.pdf'],
        ['a Malayalam chillu ending in ZWJ', 'ന\u0D4D\u200D.pdf'],
        ['a Malayalam chillu ending in ZWJ at the very end', 'ന\u0D4D\u200D'],
        ['a Malayalam chillu in the middle of a word', 'ന\u0D4D\u200Dമ.pdf'],
        ['a Sinhala ZWJ', 'ශ\u0DCA\u200Dර.pdf'],
        ['a Myanmar ZWNJ', 'က\u1039\u200Cခ.pdf'],
        ['a Khmer ZWNJ', 'ក\u17D2\u200Cខ.pdf'],
        ['a Syriac ZWNJ', 'ܐ\u200Cܒ.pdf'],
        ['an emoji family', '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}.jpg'],
        ['an emoji with a skin tone', '\u{1F469}\u{1F3FD}\u200D\u{1F4BB}.png'],
        ['an emoji with a selector', '\u{1F3F3}\uFE0F\u200D\u{1F308}.png'],
        ['an emoji with a skin tone and a selector', '\u{1F3C3}\u{1F3FB}\u200D\u2640\uFE0F.png'],
        ['an emoji after a Latin letter', 'a \u{1F469}\u200D\u{1F4BB}.png'],
      ];

      it.each(rejected)('rejects %s through isFileRef, the file field and fileNameProblem', (_label, name) => {
        expect(isFileRef(ref({ name }))).toBe(false);
        expect(run(file(), ref({ name }))).toBe('Upload a valid file');
        expect(fileNameProblem(name)).toBeDefined();
      });

      it.each(accepted)('accepts %s through isFileRef, the file field and fileNameProblem', (_label, name) => {
        expect(isFileRef(ref({ name }))).toBe(true);
        expect(run(file(), ref({ name }))).toBeUndefined();
        expect(fileNameProblem(name)).toBeUndefined();
      });
    });

    describe('rare legitimate marks, selectors and fillers', () => {
      const rejected: Array<[string, string]> = [
        ['two selectors after a kana', '\u3042\uFE00\uFE00.pdf'],
        ['two selectors after a Hangul syllable', '\uAC00\uFE0E\uFE0E.pdf'],
        ['a supplementary selector after a Latin letter', 'a\u{E0100}.pdf'],
        ['a selector after a Latin letter', 'a\uFE00.pdf'],
        ['a selector at the start', '\uFE00.pdf'],
        ['a selector after a space', 'a \uFE00.pdf'],
        ['a mark at the very start', '\u0301a.pdf'],
        ['a visarga at the very start', '\u0903a.pdf'],
        ['a mark after a leading space (the leading space is what fails)', ' \u0301a.pdf'],
        ['a supplementary selector after a kana', '\u3042\u{E0100}.pdf'],
        ['a supplementary selector after a Hangul syllable', '\uAC00\u{E0100}.pdf'],
        ['a supplementary selector after a math symbol', '\u2260\u{E0100}.pdf'],
        ['a selector after an ASCII plus', 'a+\uFE00.pdf'],
        ['a selector after an ASCII equals sign', 'a=\uFE00.pdf'],
        ['an emoji selector after an ASCII greater-than sign', 'a>\uFE0F.pdf'],
        ['a filler and a vowel followed by another filler', '\u115F\u1161\u1160.pdf'],
        ['a mark after an en space', 'a\u2003\u0301b.pdf'],
        ['a lone choseong filler', '\u115F'],
        ['a lone jungseong filler', '\u1160'],
        ['a name made of both fillers', '\u115F\u1160'],
        ['a name made of fillers and a space', '\u115F \u1160'],
        ['a filler beside a Latin letter', 'a\u115F.pdf'],
        ['a jungseong filler with no initial jamo', 'a\u1160.pdf'],
        ['a choseong filler with no vowel jamo', '\u115F\u1100.pdf'],
        ['a choseong filler beside a vowel of another syllable', '\u1100\u115F.pdf'],
        ['an initial jamo, a jungseong filler and a vowel jamo (not one syllable shape)', '\u1100\u1160\u1161.pdf'],
        ['a choseong filler with four vowel jamo', '\u115F\u1161\u1161\u1161\u1161.pdf'],
        ['a choseong filler, a vowel and four final jamo', '\u115F\u1161\u11A8\u11A8\u11A8\u11A8.pdf'],
        ['four initial jamo with a jungseong filler', '\u1100\u1100\u1100\u1100\u1160.pdf'],
        ['both fillers with four final jamo', '\u115F\u1160\u11A8\u11A8\u11A8\u11A8.pdf'],
        ['both fillers and a vowel jamo', '\u115F\u1160\u1161.pdf'],
        ['five filler syllables (one over the cap)', '\u115F\u1161'.repeat(5) + '.pdf'],
        ['five mixed filler syllables', '\u1100\u1160 \u115F\u1161 \u1100\u1160 \u115F\u1161 \u1100\u1160.pdf'],
        ['a long run of filler syllables', '\u115F\u1161'.repeat(50)],
      ];
      const accepted: Array<[string, string]> = [
        ['a kana with a selector', '\u3042\uFE00.pdf'],
        ['a Han character with a supplementary selector', '\u6F22\u{E0100}.pdf'],
        ['a non-ASCII math symbol with a selector', '\u2268\uFE00.pdf'],
        ['a multiplication sign with a selector', '\u00D7\uFE00.pdf'],
        ['an arrow symbol with a selector', '\u2192\uFE00.pdf'],
        ['a mark after a narrow no-break space', 'a\u202F\u0301b.pdf'],
        ['a mark after an ideographic space', 'a\u3000\u0301b.pdf'],
        ['a mark after a space after a letter', 'a \u0301b.pdf'],
        ['an extended initial jamo with a jungseong filler', '\uA960\u1160.pdf'],
        ['an extended initial jamo (last) with a jungseong filler', '\uA97C\u1160.pdf'],
        ['a choseong filler with an extended vowel jamo', '\u115F\uD7B0.pdf'],
        ['a choseong filler with an extended vowel jamo (last)', '\u115F\uD7C6.pdf'],
        ['a filler syllable with extended final jamo', '\u115F\u1161\uD7CB\uD7FB.pdf'],
        ['a filler syllable that is the whole name (accepted: the jamo are letters)', '\u115F\u1161'],
        ['a filler syllable that is the whole name, with an extension', '\u115F\u1161.pdf'],
        ['four filler syllables (the cap)', '\u115F\u1161'.repeat(4) + '.pdf'],
        ['four filler syllables with a space between and a letter', '\u1100\u1160 \u115F\u1161 \u1100\u1160 \u115F\u1161x.pdf'],
        ['a filler syllable with three vowels and three finals (the run bounds)', '\u115F\u1161\u1161\u1161\u11A8\u11A8\u11A8.pdf'],
        ['three initial jamo with a jungseong filler and three finals', '\u1100\u1100\u1100\u1160\u11A8\u11A8\u11A8.pdf'],
        ['both fillers with three final jamo', '\u115F\u1160\u11A8\u11A8\u11A8.pdf'],
        ['a Hangul syllable with a text selector', '\uAC00\uFE0E.pdf'],
        ['CJK punctuation with a selector', '\u3001\uFE00.pdf'],
        ['a math symbol with a selector', '\u2260\uFE00.pdf'],
        ['a mark after a space', 'a \u0301.pdf'],
        ['a mark after a no-break space', 'a\u00A0\u0301b.pdf'],
        ['a typed visarga after a space', 'a \u0903.pdf'],
        ['a visarga after a Devanagari letter', '\u0926\u0903.pdf'],
        ['a choseong filler with a vowel jamo', '\u115F\u1161.pdf'],
        ['a choseong filler, a vowel and a final jamo', '\u115F\u1161\u11A8.pdf'],
        ['an initial jamo with a jungseong filler', '\u1100\u1160.pdf'],
        ['an initial jamo, a jungseong filler and a final jamo', '\u1100\u1160\u11A8.pdf'],
        ['both fillers with a final jamo', '\u115F\u1160\u11A8.pdf'],
      ];

      it.each(rejected)('rejects %s through isFileRef, the file field and fileNameProblem', (_label, name) => {
        expect(isFileRef(ref({ name }))).toBe(false);
        expect(run(file(), ref({ name }))).toBe('Upload a valid file');
        expect(fileNameProblem(name)).toBeDefined();
      });

      it.each(accepted)('accepts %s through isFileRef, the file field and fileNameProblem', (_label, name) => {
        expect(isFileRef(ref({ name }))).toBe(true);
        expect(run(file(), ref({ name }))).toBeUndefined();
        expect(fileNameProblem(name)).toBeUndefined();
      });

      it('still rejects a filler in an id or a type', () => {
        expect(isFileRef(ref({ id: '\u115F\u1161' }))).toBe(false);
        expect(isFileRef(ref({ type: '\u1100\u1160' }))).toBe(false);
      });
    });

    it('judges a joiner after a Latin letter and marks by fileNameProblem too', () => {
      expect(fileNameProblem('\u00E9\u200Cb.pdf')).toBeDefined();
      expect(fileNameProblem('\u00E1\u200Db.pdf')).toBeDefined();
      expect(fileNameProblem('e\u0301\u200Cb.pdf')).toBeDefined();
      expect(fileNameProblem('می\u200Cخواهم.pdf')).toBeUndefined();
      expect(fileNameProblem('क्\u200Dष.pdf')).toBeUndefined();
      expect(fileNameProblem('a क्\u200Dष.pdf')).toBeUndefined();
    });

    it('accepts a joiner after a non-Latin letter and marks through the file field', () => {
      expect(run(file(), ref({ name: 'می\u200Cخواهم.pdf' }))).toBeUndefined();
      expect(run(file(), ref({ name: 'क्\u200Dष.pdf' }))).toBeUndefined();
      expect(run(file(), ref({ name: 'a क्\u200Dष.pdf' }))).toBeUndefined();
    });

    it('accepts names in scripts that need the zero-width non-joiner and joiner', () => {
      expect(isFileRef(ref({ name: 'می\u200Cخواهم.pdf' }))).toBe(true);
      expect(isFileRef(ref({ name: 'क्\u200Dष.pdf' }))).toBe(true);
    });

    it('accepts the format characters real names need', () => {
      for (const name of [
        'هذا\u0600٣.pdf', // Arabic number sign
        'ܐ\u070Fܒ.pdf', // Syriac abbreviation mark
        '\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F} England.pdf',
        '\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}.pdf',
        '\u{1F3F4}\u{E0067}\u{E0062}\u{E0077}\u{E006C}\u{E0073}\u{E007F}.pdf',
        '\u{1F600} (1).png', // astral characters in a valid pair
        '\u{1F469}\u200D\u{1F4BB}.png', // woman technologist
        '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}.jpg', // family
        '\u{1F3F3}\uFE0F\u200D\u{1F308}.png', // rainbow flag: variation selector, then joiner
        '1\uFE0F\u20E3.png', // keycap
        'e\u0301.pdf', // a combining accent
        'plain name (1).pdf', // plain spaces inside
        '\u{1F469}\u{1F3FD}\u200D\u{1F4BB}.png', // woman technologist, medium skin tone
        '\u{1F3C3}\u{1F3FB}\u200D\u2640\uFE0F.png', // woman running, light skin tone
        '\u2764\uFE0F.png', // heart with an emoji selector
        '\u6F22\u{E0100}.pdf', // a Han character with an ideographic variation selector
        'Screenshot 2024-01-01 at 10.00.00\u202FAM.png', // macOS 13 and later
        'pasted\u00A0from Word.docx', // a no-break space
        '\u6771\u4EAC\u3000\u99C5.pdf', // an ideographic space between words
        '.pdf', // dotfiles and bare extensions have visible characters
      ]) {
        expect(isFileRef(ref({ name })), name).toBe(true);
      }
    });

    it('accepts a macOS screenshot name and runs of up to 4 spaces through every entry point', () => {
      for (const name of [
        'Screenshot 2026-12-09 at 5.26.37\u202FPM.png',
        `a${' '.repeat(4)}b.pdf`,
        `a${'\u00A0'.repeat(4)}b.pdf`,
        `a${'\u3000'.repeat(4)}b.pdf`,
        'a \u00A0\u202F\u3000b.pdf', // four of the allowed kinds
        'a  b  c.pdf', // two runs of 2 are separate runs
      ]) {
        expect(isFileRef(ref({ name })), name).toBe(true);
        expect(run(file(), ref({ name })), name).toBeUndefined();
        expect(fileNameProblem(name), name).toBeUndefined();
      }
    });

    it('judges other spaces and long runs by fileNameProblem and fileRefProblem too', () => {
      for (const name of ['a\u2003b.pdf', 'a\u2009b.pdf', `invoice.pdf${' '.repeat(200)}.exe`, `a${' '.repeat(5)}b.pdf`, 'a \u00A0\u202F\u3000 b.pdf']) {
        expect(fileNameProblem(name), name).toBeDefined();
        expect(fileRefProblem(ref({ name })), name).toBeDefined();
        expect(isFileRef(ref({ name })), name).toBe(false);
      }
    });

    it('leaves the id and type rules as they were: a plain space only, no cap on runs', () => {
      expect(isFileRef(ref({ id: 'a b', type: 'text/x a' }))).toBe(true);
      for (const over of [{ id: 'a\u202Fb' }, { id: 'a\u2003b' }, { type: 'a\u00A0b' }, { type: 'a\u2009b' }]) {
        expect(fileRefProblem(ref(over))).toMatch(/space other than a plain space/);
      }
    });

    it('says why a value is not a file reference, and why a name is not allowed', () => {
      expect(fileRefProblem(ref())).toBeUndefined();
      expect(fileRefProblem('x')).toMatch(/not an object/);
      expect(fileRefProblem({ id: 'x' })).toMatch(/exactly the keys/);
      expect(fileRefProblem(ref({ id: '' }))).toMatch(/id is empty/);
      expect(fileRefProblem(ref({ name: 'x'.repeat(256) }))).toMatch(/longer than 255/);
      expect(fileRefProblem(ref({ name: 'a\u200B' }))).toMatch(/name contains a control, invisible/);
      expect(fileRefProblem(ref({ name: '\uE000' }))).toMatch(/invisible/);
      expect(fileRefProblem(ref({ name: 'a\u3164' }))).toMatch(/invisible/);
      expect(fileRefProblem(ref({ id: 'a\u3000b' }))).toMatch(/space other than a plain space/);
      expect(fileRefProblem(ref({ name: 'a\u0301'.slice(1) + '.pdf' }))).toMatch(/nothing to attach to/);
      expect(fileRefProblem(ref({ name: ' a ' }))).toMatch(/starts or ends with a space/);
      expect(fileRefProblem(ref({ name: 'a\uD800' }))).toMatch(/broken character/);
      expect(fileRefProblem(ref({ size: -1 }))).toMatch(/size/);
      expect(fileNameProblem('report.pdf')).toBeUndefined();
      expect(isSafeFileName('report.pdf')).toBe(true);
      expect(isSafeFileName('re\u00ADport.pdf')).toBe(false);
    });

    it('accepts values exactly at the length limits', () => {
      expect(isFileRef(ref({ id: 'x'.repeat(256), name: 'x'.repeat(255), type: 'x'.repeat(255) }))).toBe(true);
    });

    it('accepts an empty MIME type (the browser could not tell)', () => {
      expect(isFileRef(ref({ type: '' }))).toBe(true);
    });
  });

  describe('size', () => {
    it('allows a file at the limit and refuses one over it', () => {
      const field = file({ maxSizeBytes: 5 * 1024 * 1024 });
      expect(run(field, ref({ size: 5 * 1024 * 1024 }))).toBeUndefined();
      expect(run(field, ref({ size: 5 * 1024 * 1024 + 1 }))).toBe('The file must be 5 MB or smaller');
    });
  });

  describe('type', () => {
    const accept = ['image/*', 'application/pdf', '.CSV'];
    const field = file({ accept });
    it.each([
      ['an exact MIME type', ref()],
      ['a MIME wildcard', ref({ name: 'a.png', type: 'image/png' })],
      ['an extension, ignoring case and the reported type', ref({ name: 'data.csv', type: '' })],
      ['an extension in upper case', ref({ name: 'DATA.Csv', type: 'text/plain' })],
    ])('accepts %s', (_name, value) => expect(run(field, value)).toBeUndefined());

    it('refuses anything else, naming the accepted list', () => {
      expect(run(field, ref({ name: 'a.exe', type: 'application/x-msdownload' }))).toBe(
        'Upload a file of an accepted type: image/*, application/pdf, .CSV',
      );
    });

    it('does not let an extension rule match a bare suffix of another word', () => {
      expect(isFileAccepted({ name: 'pdf', type: '' }, ['.pdf'])).toBe(false);
      expect(isFileAccepted({ name: 'x.pdf', type: '' }, ['.pdf'])).toBe(true);
      expect(isFileAccepted({ name: 'x', type: 'imagex/png' }, ['image/*'])).toBe(false);
    });

    it('accepts anything with no list or an empty one', () => {
      expect(isFileAccepted({ name: 'a', type: 'b/c' }, undefined)).toBe(true);
      expect(run(file({ accept: [] }), ref({ name: 'a.bin', type: '' }))).toBeUndefined();
    });
  });

  it('is required: only a reference satisfies it', () => {
    const field = file(undefined, { required: true });
    expect(run(field, null)).toBe('This field is required');
    expect(run(field, ref())).toBeUndefined();
    expect(run(file(), null)).toBeUndefined();
  });

  it('uses the messages given', () => {
    const context = { messages: { invalidFile: () => 'Datei ungültig' } };
    expect(fileFieldType.validate!('x' as never, file(), context as never)).toBe('Datei ungültig');
  });

  describe('text and markdown', () => {
    const def = parse({ version: 1, id: 'f', title: 'F', fields: [file(), { id: 'n', type: 'text', label: 'N' }] });
    const values = { scan: ref({ name: 'a_b*.pdf' }) };

    it('formats a size for people', () => {
      expect(formatFileSize(0)).toBe('0 B');
      expect(formatFileSize(1023)).toBe('1023 B');
      expect(formatFileSize(1024)).toBe('1 KB');
      expect(formatFileSize(12595)).toBe('12.3 KB');
      expect(formatFileSize(5 * 1024 * 1024)).toBe('5 MB');
      expect(formatFileSize(1024 ** 3 * 2.5)).toBe('2.5 GB');
    });

    it('writes name and size as text', () => {
      expect(fileFieldType.toText(ref(), file())).toBe('report.pdf (12.3 KB)');
      expect(renderText(def, values, coreRegistry)).toContain('Scan: a_b*.pdf (12.3 KB)');
    });

    it('writes escaped markdown through toText and leaves an empty field out', () => {
      expect(renderMarkdown(def, values, coreRegistry)).toBe('- **Scan:** a\\_b\\*.pdf (12.3 KB)');
      expect(renderMarkdown(def, { scan: null }, coreRegistry)).toBe('');
    });

    it('shows a malformed stored value as JSON rather than dropping it', () => {
      expect(fileFieldType.toText('oops' as never, file())).toBe('oops');
    });
  });

  describe('checkDefinition', () => {
    const check = (props: Record<string, unknown> | undefined) =>
      checkDefinition({ version: 1, id: 'f', title: 'F', fields: [{ id: 'scan', type: 'file', label: 'Scan', ...(props ? { props } : {}) }] }, coreRegistry);

    it('accepts good props', () => {
      expect(check({ accept: ['image/*', '.pdf'], maxSizeBytes: 1000 })).toEqual([]);
      expect(check(undefined)).toEqual([]);
    });

    it.each([
      ['a bad accept entry', { accept: ['pdf'] }],
      ['a non-array accept', { accept: '.pdf' }],
      ['a zero size', { maxSizeBytes: 0 }],
      ['a fractional size', { maxSizeBytes: 1.5 }],
      ['an unknown prop', { multiple: true }],
    ])('reports %s', (_name, props) => {
      expect(check(props).some((issue) => issue.severity === 'error')).toBe(true);
    });
  });

  it('validates a whole form', () => {
    const def = parse({ version: 1, id: 'f', title: 'F', fields: [file({ maxSizeBytes: 10 })] });
    expect(validateForm(def, { scan: ref({ size: 11 }) }, coreRegistry)).toHaveProperty('scan');
    expect(validateForm(def, { scan: ref({ size: 10 }) }, coreRegistry)).toEqual({});
  });
});

describe('fileNameProblemCode', () => {
  const N = 'The name';
  const cases: Array<[string, string, FileNameProblem, string]> = [
    ['an empty name', '', 'empty', `${N} is empty`],
    ['a name over 255 characters', `${'x'.repeat(256)}.pdf`, 'too-long', `${N} is longer than 255 characters`],
    ['a lone surrogate', 'a\uD800.pdf', 'broken-character', `${N} has a broken character`],
    ['a soft hyphen', 're\u00ADport.pdf', 'invisible', `${N} contains a control, invisible or text-direction character`],
    ['a right-to-left override', 'evil\u202Egpj.exe', 'invisible', `${N} contains a control, invisible or text-direction character`],
    ['a control character', 'a\u0007.pdf', 'invisible', `${N} contains a control, invisible or text-direction character`],
    ['a Hangul filler on its own', 'a\u3164.pdf', 'invisible', `${N} contains a control, invisible or text-direction character`],
    ['a joiner and a control character', 'a\u200D\u0007.pdf', 'invisible', `${N} contains a control, invisible or text-direction character`],
    ['a joiner after a Latin letter', 'a\u200Db.pdf', 'joiner', `${N} contains a control, invisible or text-direction character`],
    ['a joiner after Han text', '\u6587\u200C\u4EF6.pdf', 'joiner', `${N} contains a control, invisible or text-direction character`],
    ['a non-joiner at the start', '\u200Ca.pdf', 'joiner', `${N} contains a control, invisible or text-direction character`],
    ['a mark at the very start', '\u0301a.pdf', 'stray-mark', `${N} has a combining mark or variation selector with nothing to attach to, or too many`],
    ['a selector after a Latin letter', 'a\uFE00.pdf', 'stray-mark', `${N} has a combining mark or variation selector with nothing to attach to, or too many`],
    ['an en space', 'a\u2002b.pdf', 'odd-space', `${N} contains a control, invisible or text-direction character`],
    ['a thin space', 'a\u2009b.pdf', 'odd-space', `${N} contains a control, invisible or text-direction character`],
    ['five plain spaces', 'a     b.pdf', 'too-many-spaces', `${N} contains a control, invisible or text-direction character`],
    ['five mixed allowed spaces', 'a \u00A0\u202F\u3000 b.pdf', 'too-many-spaces', `${N} contains a control, invisible or text-direction character`],
    ['a leading space', ' a.pdf', 'edge-space', `${N} starts or ends with a space`],
    ['a trailing space', 'a.pdf ', 'edge-space', `${N} starts or ends with a space`],
    ['only an ideographic space', '\u3000', 'edge-space', `${N} starts or ends with a space`],
    ['only a private-use character', '\uE000', 'invisible', `${N} contains a control, invisible or text-direction character`],
  ];

  it.each(cases)('gives the code for %s and leaves the text of fileNameProblem unchanged', (_label, name, code, text) => {
    expect(fileNameProblemCode(name)).toBe(code);
    expect(fileNameProblem(name)).toBe(text);
  });

  it('is not text for a value that is not a string, as fileNameProblem says', () => {
    expect(fileNameProblemCode(5 as unknown as string)).toBe('not-text');
    expect(fileNameProblem(5 as unknown as string)).toBe('The name is not text');
  });

  const accepted: Array<[string, string]> = [
    ['a plain name', 'report.pdf'],
    ['four plain spaces', 'a    b.pdf'],
    ['a no-break space', 'a\u00A0b.pdf'],
    ['a narrow no-break space', 'Screenshot 9.41.00\u202FAM.png'],
    ['an ideographic space', '\u6587\u3000\u4EF6.pdf'],
    ['a joiner after an Arabic letter', '\u0645\u0646\u200D.pdf'],
    ['an emoji sequence', '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}.jpg'],
    ['a name of 255 characters', `${'x'.repeat(251)}.pdf`],
  ];

  it.each(accepted)('returns undefined for %s, as fileNameProblem does', (_label, name) => {
    expect(fileNameProblemCode(name)).toBeUndefined();
    expect(fileNameProblem(name)).toBeUndefined();
  });
});

describe('accepted limits and by-design rules (documented in the core README)', () => {
  const accepted: Array<[string, string]> = [
    ['a base with eight combining marks', `a${'\u0301'.repeat(8)}.pdf`],
    ['a long Thai name with many marks and no total cap', `${'\u0E01\u0E31\u0E49'.repeat(80)}.pdf`],
    ['a digit with one variation selector', '1\uFE0E.pdf'],
    ['an emoji with one variation selector', '\u{1F600}\uFE0F.png'],
    ['a Han character with one variation selector', '\u6F22\uFE00.pdf'],
    ['a decomposed accented letter in a name', 'cafe\u0301.pdf'],
    ['eight different marks on one base (each can be any mark)', 'a\u0300\u0301\u0302\u0303\u0304\u0305\u0306\u0307.pdf'],
  ];
  const rejected: Array<[string, string]> = [
    ['a base with nine combining marks', `a${'\u0301'.repeat(9)}.pdf`],
    ['a digit with two variation selectors', '1\uFE0E\uFE0E.pdf'],
    ['an emoji with two variation selectors', '\u{1F600}\uFE0F\uFE0F.png'],
    ['a Han character with two variation selectors', '\u6F22\uFE00\uFE00.pdf'],
  ];

  it.each(accepted)('accepts %s', (_label, name) => {
    expect(fileNameProblem(name)).toBeUndefined();
    expect(isFileRef(ref({ name }))).toBe(true);
  });

  it.each(rejected)('rejects %s', (_label, name) => {
    expect(fileNameProblemCode(name)).toBe('stray-mark');
    expect(isFileRef(ref({ name }))).toBe(false);
  });

  it('rejects a decomposed accented letter in an id or a type, and accepts the precomposed letter', () => {
    expect(fileRefProblem(ref({ id: 'cafe\u0301' }))).toMatch(/combining mark/);
    expect(fileRefProblem(ref({ type: 'text/cafe\u0301' }))).toMatch(/combining mark/);
    expect(isFileRef(ref({ id: 'caf\u00E9', type: 'text/caf\u00E9' }))).toBe(true);
  });

  it('reads a stored reference that breaks the rules as no file', () => {
    const stored = ref({ name: 'a\u2003b.pdf' });
    expect(isFileRef(stored)).toBe(false);
    expect(fileRefProblem(stored)).toBeDefined();
    expect(run(file(), stored)).toBe('Upload a valid file');
  });
});

describe('unassigned, noncharacter and private-use code points, and selectors after U+302A (#123)', () => {
  // U+2065 and U+E01F0 are unassigned default-ignorable (permanently reserved), U+FFFF and U+FDD0 are
  // noncharacters, U+E000 and U+F0000 are private use.
  const hidden = ['\u2065', '\uFFFF', '\uFDD0', '\uE000', '\u{F0000}', '\u{E01F0}'];

  it.each(hidden)('refuses %j in a name, id and type, alone and 50 in a row, as invisible', (c) => {
    expect(/[\p{Cn}\p{Co}]/u.test(c)).toBe(true);
    for (const text of [c, c.repeat(50)]) {
      expect(fileNameProblem(`a${text}.pdf`)).toBeDefined();
      expect(fileNameProblemCode(`a${text}.pdf`)).toBe('invisible');
      expect(fileNameProblemCode(`${text}a.pdf`)).toBe('invisible');
      expect(isFileRef(ref({ name: `a${text}.pdf` }))).toBe(false);
      expect(isFileRef(ref({ id: `up${text}load` }))).toBe(false);
      expect(isFileRef(ref({ type: `text/${text}plain` }))).toBe(false);
      expect(fileRefProblem(ref({ id: `up${text}load` }))).toMatch(/invisible/);
      expect(fileRefProblem(ref({ type: `text/${text}plain` }))).toMatch(/invisible/);
    }
  });

  it('refuses an unassigned code point after Han as invisible', () => {
    expect(fileNameProblemCode('\u6F22\u{E01F0}.pdf')).toBe('invisible');
  });

  it('still accepts assigned characters next to the refused ranges', () => {
    // Assigned characters beside unassigned or private-use ranges (U+FDCF and U+FDF0 flank the noncharacters U+FDD0-FDEF).
    for (const c of ['\u00E9', '\u{1F600}', '\u2070', '\uFFFD', '\u{1F9D1}', '\uFFEE', '\uD7A3', '\uF900', '\uFDCF', '\uFDF0', '\u{10000}']) {
      expect(/[\p{Cc}\p{Cf}\p{Cn}\p{Co}\p{Zl}\p{Zp}]/u.test(c)).toBe(false);
      expect(fileNameProblem(`a${c}.pdf`)).toBeUndefined();
      expect(isFileRef(ref({ id: `up${c}load`, type: `text/${c}plain` }))).toBe(true);
    }
    expect(fileNameProblem('caf\u00E9.pdf')).toBeUndefined();
  });

  it('still accepts the emoji tag flags and ZWJ sequences, which hold assigned format characters', () => {
    expect(fileNameProblem('\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}.pdf')).toBeUndefined();
    expect(fileNameProblem('\u{1F468}\u200D\u{1F469}\u200D\u{1F467}.pdf')).toBeUndefined();
  });

  it('refuses a selector after a U+302A mark as a stray mark, and still accepts one after kana', () => {
    expect(fileNameProblem('\u3042\u302A\uFE00.pdf')).toBeDefined();
    expect(fileNameProblemCode('\u3042\u302A\uFE00.pdf')).toBe('stray-mark');
    expect(fileNameProblemCode('\u3042\u302D\uFE00.pdf')).toBe('stray-mark');
    // U+302E and U+302F are Hangul tone marks (Script=Hangul and marks): a selector after them is refused too.
    for (const mark of ['\u302E', '\u302F']) {
      expect(fileNameProblemCode(`\u3042${mark}\uFE00.pdf`)).toBe('stray-mark');
      expect(fileNameProblemCode(`\uD55C${mark}\uFE00.pdf`)).toBe('stray-mark');
      expect(fileNameProblemCode(`\u6F22${mark}\u{E0100}.pdf`)).toBe('stray-mark');
    }
    expect(fileNameProblem('\u3042\uFE00.pdf')).toBeUndefined();
    expect(fileNameProblem('\u3001\uFE00.pdf')).toBeUndefined();
    expect(fileNameProblem('\u3030\uFE00.pdf')).toBeUndefined();
    expect(fileNameProblem('\u3029\uFE00.pdf')).toBeUndefined();
  });
});

describe('Hangul filler caps (#122)', () => {
  it('accepts four filler syllables and refuses a fifth as invisible', () => {
    expect(fileNameProblem('\u115F\u1161'.repeat(4))).toBeUndefined();
    expect(fileNameProblem('\u115F\u1161'.repeat(5))).toBeDefined();
    expect(fileNameProblemCode('\u115F\u1161'.repeat(5))).toBe('invisible');
    expect(fileNameProblemCode('\u115F\u1161'.repeat(50))).toBe('invisible');
  });

  it('refuses an initial jamo, a jungseong filler and a vowel as invisible', () => {
    expect(fileNameProblemCode('\u1100\u1160\u1161')).toBe('invisible');
  });

  it('refuses a filler syllable that follows an initial jamo, and a fifth syllable with text between', () => {
    expect(fileNameProblemCode('\u1100\u115F\u1161.pdf')).toBe('invisible');
    expect(fileNameProblemCode(('\u115F\u1161a').repeat(5))).toBe('invisible');
    expect(fileNameProblem('\u1100\u1100\u1100\u1160.pdf')).toBeUndefined();
  });

  it('still accepts the existing archaic syllables and a mix at the cap', () => {
    for (const name of ['\u115F\u1161', '\u115F\u1161\u11A8', '\u1100\u1160', '\u1100\u1160\u11A8', '\u115F\u1160\u11A8', '\uA960\u1160', '\u115F\uD7B0\uD7CB']) {
      expect(fileNameProblem(name)).toBeUndefined();
    }
    expect(fileNameProblem('\u1100\u1160\u115F\u1161\u1100\u1160\u115F\u1160\u11A8')).toBeUndefined();
  });
});
