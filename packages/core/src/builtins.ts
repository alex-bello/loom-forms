import { z } from 'zod';
import { isValidDate, isValidDateTime, readBounds } from './dates';
import { defaultCoreMessages, type FieldFormContext } from './messages';
import { isPlainRecord } from './plainObjects';
import { createRegistry, resolveFieldProps, type FieldCheckIssue, type FieldTypeCore } from './registry';
import { conditionSchema, MAX_RULE_MESSAGE_LENGTH, type Condition, type FieldDef } from './schema';

export interface SelectOption {
  value: string;
  label: string;
  /**
   * The option can be chosen only while this condition holds, read like a
   * `showIf` against the rest of the form. A condition that cannot be resolved
   * (an unknown or empty field, no form to read) does not hold: the option is disabled.
   */
  enabledIf?: Condition;
  /** Why the option is disabled; shown with it and used as the error if it is chosen anyway. */
  disabledMessage?: string;
}

const selectOptionSchema = z.strictObject({
  value: z.string(),
  label: z.string(),
  enabledIf: conditionSchema.optional(),
  disabledMessage: z.string().min(1, 'A disabled message cannot be blank').max(MAX_RULE_MESSAGE_LENGTH).optional(),
});

/** Reads `props.options` from a select field, ignoring malformed entries. */
export function getSelectOptions(props: Record<string, unknown> | undefined): SelectOption[] {
  const options = props?.options;
  if (!Array.isArray(options)) return [];
  return options.filter((option): option is SelectOption => selectOptionSchema.safeParse(option).success);
}

/**
 * Whether a select option can be chosen: always, without an `enabledIf`;
 * otherwise only when the condition holds against `form`. With no form to read
 * (a type called on its own) a gated option is disabled, so a rule is never skipped.
 */
export function isSelectOptionEnabled(option: SelectOption, form: Pick<FieldFormContext, 'evaluate'> | undefined): boolean {
  return option.enabledIf === undefined || (form !== undefined && form.evaluate(option.enabledIf));
}

/**
 * Converts any value to display text without throwing. Used by the built-ins
 * for values of an unexpected type (stored data is untrusted) and for fields
 * whose type is not registered, so no stored answer is silently dropped.
 *
 * - `null` / `undefined` and non-finite numbers → `''`
 * - strings as-is; other primitives through `String`
 * - objects and arrays as JSON
 */
export function valueToText(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean' || typeof value === 'bigint') return String(value);
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value) ?? '';
    } catch {
      return ''; // e.g. a circular structure; cannot come from parsed JSON
    }
  }
  return '';
}

export const textFieldType: FieldTypeCore<string> = {
  type: 'text',
  label: 'Text',
  emptyValue: '',
  defaultProps: { inputType: 'text' },
  propsSchema: z.strictObject({
    inputType: z.enum(['text', 'email', 'tel', 'url']),
  }),
  toText: valueToText,
};

export const textareaFieldType: FieldTypeCore<string> = {
  type: 'textarea',
  label: 'Paragraph',
  emptyValue: '',
  defaultProps: { rows: 4 },
  propsSchema: z.strictObject({ rows: z.number().int().positive() }),
  toText: valueToText,
};

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * A number, or `null` when none was given. `props.control: 'slider'` asks for a
 * slider between `validation.min` and `max` (both required, see `checkField`);
 * `props.integer` accepts whole numbers only. `props.unit` is shown after the value.
 */
export const numberFieldType: FieldTypeCore<number | null> = {
  type: 'number',
  label: 'Number',
  emptyValue: null,
  defaultProps: { control: 'input', integer: false },
  propsSchema: z.strictObject({
    step: z.number().positive().optional(),
    control: z.enum(['input', 'slider']).optional(),
    integer: z.boolean().meta({ title: 'Integer only' }).optional(),
    unit: z.string().optional(),
  }),
  // Locale-neutral on purpose; replace `toText` for locale formatting.
  toText: valueToText,
  validate: (value, field, context) => {
    const messages = context?.messages ?? defaultCoreMessages;
    if (!isFiniteNumber(value)) return messages.notANumber(field);
    return resolveFieldProps(numberFieldType, field).integer === true && !Number.isInteger(value) ? messages.notAnInteger(field) : undefined;
  },
  checkField: (field) => {
    const props = resolveFieldProps(numberFieldType, field);
    const issues: FieldCheckIssue[] = [];
    if (props.control === 'slider') {
      const { min, max } = field.validation ?? {};
      for (const [name, bound] of [['min', min], ['max', max]] as const) {
        if (!isFiniteNumber(bound)) {
          issues.push({ path: ['validation', name], message: `A slider needs validation.${name}`, severity: 'error' });
        }
      }
      if (isFiniteNumber(min) && isFiniteNumber(max) && min > max) {
        issues.push({ path: ['validation', 'max'], message: 'validation.min must not be greater than validation.max', severity: 'error' });
      }
    }
    if (props.integer === true && typeof props.step === 'number' && !Number.isInteger(props.step)) {
      issues.push({ path: ['props', 'step'], message: 'step is not a whole number, but integer only allows whole numbers', severity: 'warning' });
    }
    return issues;
  },
};

export const checkboxFieldType: FieldTypeCore<boolean> = {
  type: 'checkbox',
  label: 'Checkbox',
  emptyValue: false,
  // A required checkbox (e.g. "I accept the terms") must be checked.
  isEmpty: (value) => value !== true,
  // `false` is an answer ("No"); a missing value is not, so it stays empty.
  toText: (value, _field, context) => {
    const messages = context?.messages ?? defaultCoreMessages;
    return value === true ? messages.yes : value === false ? messages.no : valueToText(value);
  },
};

export const selectFieldType: FieldTypeCore<string | null> = {
  type: 'select',
  label: 'Dropdown',
  emptyValue: null,
  defaultProps: { options: [] },
  propsSchema: z.strictObject({
    options: z.array(selectOptionSchema).min(1, 'A select needs at least one option'),
  }),
  // The option's label; a value no longer in the options shows as-is.
  toText: (value, field: FieldDef) =>
    getSelectOptions(field.props).find((option) => option.value === value)?.label ?? valueToText(value),
  validate: (value, field, context) => {
    const invalid = () => (context?.messages ?? defaultCoreMessages).invalidOption(field);
    const option = getSelectOptions(field.props).find((candidate) => candidate.value === value);
    if (!option) return invalid();
    return isSelectOptionEnabled(option, context?.form) ? undefined : (option.disabledMessage ?? invalid());
  },
};

/**
 * `props` of the date types: optional inclusive bounds, each a valid value of the
 * type's own format, with `min` not after `max`.
 */
function boundsSchema(isValid: (value: unknown) => value is string, shape: string) {
  const bound = z.string().refine(isValid, `Must be a valid ${shape}`);
  return z
    .strictObject({ min: bound.optional(), max: bound.optional() })
    .refine((props) => !isValid(props.min) || !isValid(props.max) || props.min <= props.max, {
      message: 'min must not be after max',
      path: ['max'],
    });
}

interface DateTypeOptions {
  type: string;
  label: string;
  /** The stored format, for the `props` messages. */
  shape: string;
  isValid: (value: unknown) => value is string;
  /** The catalog entry for a value that isn't valid. */
  invalid: 'invalidDate' | 'invalidDateTime';
}

/**
 * A date type: a string in a fixed, zero-padded format (or `null`), checked
 * against `props.min` and `props.max` by comparing strings, which is time order
 * for values of the same format. Text output is the stored string.
 */
function createDateType({ type, label, shape, isValid, invalid }: DateTypeOptions): FieldTypeCore<string | null> {
  return {
    type,
    label,
    emptyValue: null,
    propsSchema: boundsSchema(isValid, shape),
    // Only nothing and `''` are empty. The default also counts `[]`, which would let an array through as "no date".
    isEmpty: (value) => value === null || value === undefined || value === '',
    toText: valueToText,
    validate: (value, field, context) => {
      const messages = context?.messages ?? defaultCoreMessages;
      if (!isValid(value)) return messages[invalid](field);
      const { min, max } = readBounds(field.props, isValid);
      if (min !== undefined && value < min) return messages.dateMin(min, field);
      if (max !== undefined && value > max) return messages.dateMax(max, field);
      return undefined;
    },
  };
}

/** A calendar date, `YYYY-MM-DD`. */
export const dateFieldType = createDateType({
  type: 'date',
  label: 'Date',
  shape: 'date (YYYY-MM-DD)',
  isValid: isValidDate,
  invalid: 'invalidDate',
});

/** A local date and time with no timezone, `YYYY-MM-DDTHH:mm`, as a `datetime-local` control produces it. */
export const datetimeFieldType = createDateType({
  type: 'datetime',
  label: 'Date and time',
  shape: 'date and time (YYYY-MM-DDTHH:mm)',
  isValid: isValidDateTime,
  invalid: 'invalidDateTime',
});

/**
 * The answer of a `date-range` field: both ends as `YYYY-MM-DD`, or both `null`.
 * Stored data is untrusted, so validation checks the shape rather than trusting this type.
 */
export interface DateRangeValue {
  start: string | null;
  end: string | null;
}

/** An object with exactly the own keys `start` and `end`; any other key makes it a different kind of answer. */
function isRangeShape(value: unknown): value is Record<'start' | 'end', unknown> {
  return isPlainRecord(value) && Object.keys(value).length === 2 && Object.hasOwn(value, 'start') && Object.hasOwn(value, 'end');
}

const isBlankEnd = (end: unknown) => end === null || end === undefined || end === '';

/** Not answered: nothing at all, or both ends left blank. A range with extra keys is never empty, so it is reported. */
function isRangeEmpty(value: unknown): boolean {
  return value === null || value === undefined || (isRangeShape(value) && isBlankEnd(value.start) && isBlankEnd(value.end));
}

/**
 * A span of calendar days: `{ start, end }`, both `YYYY-MM-DD`, or both `null`.
 * One end alone is an error whether or not the field is required, and the end
 * may be the start day but not before it. `props.min` bounds the start and
 * `props.max` the end (so both ends lie within them). Text output is the ISO
 * interval, `2026-12-03/2026-12-10`.
 */
export const dateRangeFieldType: FieldTypeCore<DateRangeValue> = {
  type: 'date-range',
  label: 'Date range',
  emptyValue: { start: null, end: null },
  propsSchema: boundsSchema(isValidDate, 'date (YYYY-MM-DD)'),
  isEmpty: isRangeEmpty,
  toText: (value) => {
    if (isRangeEmpty(value)) return '';
    if (isRangeShape(value) && typeof value.start === 'string' && typeof value.end === 'string' && !isBlankEnd(value.start) && !isBlankEnd(value.end)) {
      return `${value.start}/${value.end}`;
    }
    return valueToText(value);
  },
  validate: (value, field, context) => {
    const messages = context?.messages ?? defaultCoreMessages;
    const isEnd = (end: unknown) => end === null || typeof end === 'string';
    if (!isRangeShape(value) || !isEnd(value.start) || !isEnd(value.end)) return messages.invalidRange(field);
    const hasStart = !isBlankEnd(value.start);
    const hasEnd = !isBlankEnd(value.end);
    if (hasStart !== hasEnd) return messages.incompleteRange(field);
    if (!hasStart) return undefined; // both blank: empty, and `required` has already had its say
    const { start, end } = value;
    if (!isValidDate(start) || !isValidDate(end)) return messages.invalidDate(field);
    if (start > end) return messages.endBeforeStart(field);
    // `start <= end`, so a start inside `min` puts the end inside it too, and an end inside `max` the start.
    const { min, max } = readBounds(field.props, isValidDate);
    if (min !== undefined && start < min) return messages.dateMin(min, field);
    if (max !== undefined && end > max) return messages.dateMax(max, field);
    return undefined;
  },
};

/**
 * The answer of a `file` field: a reference to a file the app's uploader stored.
 * The library never holds the bytes; `id` is whatever the uploader returned.
 */
export interface FileRef {
  id: string;
  name: string;
  size: number;
  type: string;
}

const FILE_KEYS = ['id', 'name', 'size', 'type'];

/**
 * Characters that have no place in an id, name or type: control characters (C0, DEL, C1),
 * invisible format characters (zero-width and word joiners, the byte order mark, soft hyphen,
 * direction marks and overrides, tag characters), line and paragraph separators, and every unassigned
 * or noncharacter (`\p{Cn}`) and private-use (`\p{Co}`) code point. A name with them can split a line
 * of text output, hide text, or make `evil<RLO>gpj.exe` read as `evilexe.jpg`; unassigned and private-use
 * code points carry about 17 bits each and render as nothing or a box (#123).
 *
 * Accepted limit: `\p{Cn}` depends on the Unicode table of the runtime. A runtime with an older table
 * refuses a character that a newer one has since assigned (a recent emoji, say), so a browser and a
 * server on different versions can disagree about a stored reference. This is accepted; there is no
 * bundled Unicode table.
 */
const FILE_UNSAFE_CHARACTER = /[\p{Cc}\p{Cf}\p{Cn}\p{Co}\p{Zl}\p{Zp}]/u;

/** A surrogate half with no partner: it is not text, and encoders turn it into U+FFFD or reject it. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/**
 * The scripts whose words are spelled with a zero-width non-joiner or joiner: Arabic (Persian, Urdu,
 * Pashto), Syriac, the Indic scripts, Sinhala, Myanmar and Khmer. `Script`, not Script_Extensions, for
 * the base letter: a few letters that are shared with Latin or Cyrillic (U+02BC, U+0640) would otherwise
 * let a joiner follow them. The marks after the letter are matched by `\p{M}`.
 */
const JOINER_SCRIPTS = [
  'Arabic', 'Syriac', 'Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Oriya', 'Tamil', 'Telugu',
  'Kannada', 'Malayalam', 'Sinhala', 'Myanmar', 'Khmer',
]
  .map((script) => `\\p{Script=${script}}`)
  .join('');

/**
 * What a `name` may contain although it is invisible or a format character, because ordinary
 * names need it: the zero-width non-joiner and joiner after a letter of the scripts in
 * `JOINER_SCRIPTS` (and the marks that follow it, such as a virama), wherever they come in the
 * name, so `فایل\u200C.pdf` and a Malayalam chillu written with a final joiner are fine; and inside an
 * emoji sequence (after an emoji, an emoji selector or a skin tone and before an emoji, such as a
 * family or a profession). Never after Han, Cyrillic, Greek, Hebrew or Latin letters, nor after a digit
 * or a symbol: no such text needs one, and each would carry a hidden bit. The one exception is the
 * non-joiner (not the joiner) between a Latin letter, with or without marks, and an Arabic letter, as
 * in `PDF\u200Cها.pdf`. Also allowed: the Arabic, Syriac and Kaithi number signs, and the three emoji
 * flags written with tag characters (England, Scotland, Wales). Nothing else made of tag characters
 * is allowed, so they cannot carry hidden text.
 */
const FILE_NAME_ALLOWED = new RegExp(
  [
    // After a letter of a joiner script and the marks on it (and never after Latin and marks).
    `(?<!\\p{Script=Latin}\\p{M}*)(?<=(?=\\p{L})[${JOINER_SCRIPTS}]\\p{M}*)[\\u200C\\u200D]`,
    // Inside an emoji sequence.
    '(?<=\\p{Extended_Pictographic}\\uFE0F?|\\p{Emoji_Modifier})[\\u200C\\u200D](?=\\p{Extended_Pictographic})',
    // A non-joiner between a Latin letter (and marks) and an Arabic letter: `PDF‌ها.pdf`.
    '(?<=(?=\\p{L})\\p{Script=Latin}\\p{M}*)\\u200C(?=(?=\\p{L})\\p{Script=Arabic})',
    '[\\u0600-\\u0605\\u06DD\\u070F\\u08E2\\u{110BD}\\u{110CD}]',
    '\\u{1F3F4}\\u{E0067}\\u{E0062}(?:\\u{E0065}\\u{E006E}\\u{E0067}|\\u{E0073}\\u{E0063}\\u{E0074}|\\u{E0077}\\u{E006C}\\u{E0073})\\u{E007F}',
  ].join('|'),
  'gu',
);

/**
 * Characters that render as blank or change nothing although they are letters, symbols or marks:
 * Hangul and Braille fillers, the combining grapheme joiner, Khmer inherent vowels and Mongolian
 * free variation selectors. None belongs in a name, id or type (the Hangul fillers are the one
 * exception, inside an archaic syllable in a name: see `FILE_HANGUL_FILLER_SYLLABLE`).
 */
const FILE_BLANK = /[\u034F\u115F\u1160\u17B4\u17B5\u180B-\u180D\u2800\u3164\uFFA0]/;

/**
 * The Hangul fillers U+115F (choseong filler) and U+1160 (jungseong filler) are blank, but an archaic
 * syllable that lacks its first or middle jamo is written with one. The shape is L{1,3} V{1,3} T{0,3}
 * (initial, vowel and final jamo), with a filler standing in for the missing L or V: U+115F, one to
 * three vowel jamo and up to three final jamo (`U+115F U+1161`); U+115F U+1160 and one to three final
 * jamo; or one to three initial jamo, U+1160 and up to three final jamo (`U+1100 U+1160`). A match may
 * not follow an initial jamo or be followed by a vowel or final jamo, so a longer run is not a
 * syllable and its filler stays rejected (`U+1100 U+1160 U+1161` fails, and so do four vowels or four
 * finals). Only these sequences are taken out of a name before `FILE_BLANK` is applied, and
 * `fileTextReason` refuses a name with more than `FILE_HANGUL_FILLER_MAX` of them. A lone filler,
 * fillers beside a letter that does not make such a syllable, and a name of fillers stay rejected.
 * The check does not tell whether the jamo form a syllable that was ever used (that needs a table),
 * only that the filler stands in the place a missing jamo would. The run bound of three is the
 * longest cluster of jamo in one syllable component that Old Hangul uses (a starting value: raise it only for a real syllable that needs it). The bounds exist because a filler is invisible:
 * `U+1100 U+1160` renders as `U+1100`, so each syllable could carry a hidden bit (#122). Fillers are
 * not covered by the "no total cap on marks or selectors" decision (#81).
 */
const FILE_HANGUL_FILLER_SYLLABLE =
  /(?<![\u1100-\u115F\uA960-\uA97C])(?:\u115F(?:[\u1161-\u11A7\uD7B0-\uD7C6]{1,3}[\u11A8-\u11FF\uD7CB-\uD7FB]{0,3}|\u1160[\u11A8-\u11FF\uD7CB-\uD7FB]{1,3})|[\u1100-\u115E\uA960-\uA97C]{1,3}\u1160[\u11A8-\u11FF\uD7CB-\uD7FB]{0,3})(?![\u1161-\u11FF\uD7B0-\uD7C6\uD7CB-\uD7FB])/g;

/** The most filler syllables a name may hold (each can still vary in shape and length, so a few bits each). A name with more reads as invisible. */
const FILE_HANGUL_FILLER_MAX = 4;

/** A space other than the plain one (no-break, ideographic, thin ...). Not allowed in an id or type. */
const FILE_ODD_SPACE = /(?! )\p{Zs}/u;

/**
 * A space in a name that is not one of the four allowed kinds (plain, no-break U+00A0, narrow
 * no-break U+202F, which macOS puts before AM and PM, and ideographic U+3000): en and em spaces,
 * thin and hair spaces and the like cannot carry a hidden choice of 17 code points per space.
 */
const FILE_NAME_ODD_SPACE = /[^ \u00A0\u202F\u3000\P{Zs}]/u;

/** More than four allowed spaces in a row (of any mix of the four kinds): `invoice.pdf` + 200 spaces + `.exe` reads as `invoice.pdf`. */
const FILE_NAME_SPACE_RUN = /[ \u00A0\u202F\u3000]{5}/;

/**
 * A combining mark with nothing to attach to, and more than eight in a row. A mark may follow a
 * letter, digit, punctuation, symbol or mark, or one of the four allowed spaces (a mark typed
 * after a space, as in `a ः.pdf`); it may not start the name.
 */
const FILE_STRAY_MARK = /(?<![\p{L}\p{N}\p{P}\p{S}\p{M} \u00A0\u202F\u3000])\p{M}|\p{M}{9,}/u;

/**
 * A variation selector that does not follow what it varies, or follows another: at most one
 * per base. U+FE00-FE0F are allowed only after an emoji, a digit or `#` or `*` (keycaps), a Han,
 * kana or Hangul character, CJK punctuation (U+3001-3029 and U+3030-303F, not the combining marks
 * U+302A-302F) or a non-ASCII math symbol (`\p{Sm}`
 * outside ASCII, such as U+2268; ASCII `+ < = > | ~` are not bases). The supplementary selectors
 * U+E0100-E01EF are allowed only after a Han character. Several in a row can carry hidden data.
 *
 * Known limit: more than one selector per base is refused, but a total cap on selectors is not
 * enforced (see the README). A selector after a mark that is itself Han, kana or Hangul script is the base
 * rule's business: U+302A-302F are refused explicitly (U+302E and U+302F are Hangul-script marks), the Han marks
 * U+16FF0 and U+16FF1 are not (accepted, one selector at most). An unassigned code point after Han, such as U+E01F0, is not a selector;
 * `FILE_UNSAFE_CHARACTER` refuses it (`\p{Cn}`).
 */
const FILE_STRAY_SELECTOR = /(?<=[\u302A-\u302F])[\uFE00-\uFE0F]|(?<![\p{Extended_Pictographic}\d#*\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3001-\u3029\u3030-\u303F]|(?=\P{ASCII})\p{Sm})[\uFE00-\uFE0F]|(?<!\p{Script=Han})[\u{E0100}-\u{E01EF}]/u;

/** The longest `id`, `name` and `type` of a file reference (255 is also the longest MIME type and file name most systems allow). */
export const MAX_FILE_ID_LENGTH = 256;
export const MAX_FILE_NAME_LENGTH = 255;
export const MAX_FILE_TYPE_LENGTH = 255;

/**
 * A stable code for each reason a file name (or id or type) is refused. The codes never change
 * meaning, so an app can map them to its own messages; the text of `fileNameProblem` is separate.
 * `invisible` is a control, format, text-direction or blank-filler character; `joiner` is a
 * zero-width joiner or non-joiner where a name may not have one (and nothing else is wrong with the
 * characters); `odd-space` a space that is not allowed; `too-many-spaces` a run of more than four
 * allowed spaces; `stray-mark` a combining mark or variation selector with nothing to attach to, or too many.
 * A name with several problems gets the first code in this order: `not-text`, `empty`, `too-long`, `broken-character`,
 * then `joiner` or `invisible`, `stray-mark`, `odd-space`, `too-many-spaces`, `edge-space`, `no-visible-character`.
 */
export type FileNameProblem =
  | 'not-text'
  | 'empty'
  | 'too-long'
  | 'broken-character'
  | 'invisible'
  | 'joiner'
  | 'stray-mark'
  | 'odd-space'
  | 'too-many-spaces'
  | 'edge-space'
  | 'no-visible-character';

interface FileTextReason {
  code: FileNameProblem;
  text: string;
}

function fileTextReason(label: string, text: unknown, max: number, kind: 'id' | 'name' | 'type'): FileTextReason | undefined {
  if (typeof text !== 'string') return { code: 'not-text', text: `${label} is not text` };
  if (text === '' && kind !== 'type') return { code: 'empty', text: `${label} is empty` };
  if (text.length > max) return { code: 'too-long', text: `${label} is longer than ${max} characters` };
  if (LONE_SURROGATE.test(text)) return { code: 'broken-character', text: `${label} has a broken character` };
  // Only a name may hold the few format characters real names need.
  const checked = kind === 'name' ? text.replace(FILE_NAME_ALLOWED, '') : text;
  // Strip filler syllables, but keep them (so their fillers are refused) when a name holds too many.
  const fillerSyllables = kind === 'name' ? text.match(FILE_HANGUL_FILLER_SYLLABLE) : null;
  const unfilled = fillerSyllables && fillerSyllables.length <= FILE_HANGUL_FILLER_MAX ? text.replace(FILE_HANGUL_FILLER_SYLLABLE, '') : text;
  const invisible = `${label} contains a control, invisible or text-direction character`;
  if (FILE_UNSAFE_CHARACTER.test(checked) || FILE_BLANK.test(unfilled)) {
    // A joiner is the only offender when nothing else in the name is unsafe or blank.
    const onlyJoiner = !FILE_UNSAFE_CHARACTER.test(checked.replace(/[\u200C\u200D]/g, '')) && !FILE_BLANK.test(unfilled);
    return { code: onlyJoiner ? 'joiner' : 'invisible', text: invisible };
  }
  // A MIME type and an id never need a combining mark; a name needs each one to have a base.
  if (kind !== 'name' ? /\p{M}/u.test(text) : FILE_STRAY_MARK.test(checked) || FILE_STRAY_SELECTOR.test(checked)) {
    return { code: 'stray-mark', text: `${label} has a combining mark or variation selector with nothing to attach to, or too many` };
  }
  if (kind !== 'name' && FILE_ODD_SPACE.test(text)) return { code: 'odd-space', text: `${label} contains a space other than a plain space` };
  if (kind === 'name') {
    if (FILE_NAME_ODD_SPACE.test(text)) return { code: 'odd-space', text: invisible };
    if (FILE_NAME_SPACE_RUN.test(text)) return { code: 'too-many-spaces', text: invisible };
    if (text !== text.trim()) return { code: 'edge-space', text: `${label} starts or ends with a space` };
    if (!/[\p{L}\p{N}\p{P}\p{S}]/u.test(text)) return { code: 'no-visible-character', text: `${label} has no visible character` };
  }
  return undefined;
}

function fileTextProblem(label: string, text: unknown, max: number, kind: 'id' | 'name' | 'type'): string | undefined {
  return fileTextReason(label, text, max, kind)?.text;
}

/**
 * Why a file name cannot be used in a reference, or `undefined` when it can: empty, too long,
 * made of invisible characters, holding control, format, text-direction or blank-filler characters
 * (a Hangul filler is fine inside an archaic syllable), a combining mark at the start of the name
 * (or more than eight in a row), a variation selector with nothing to attach to or a second one on
 * the same base, a leading or trailing space, a space other than U+0020, U+00A0, U+202F and
 * U+3000, or more than four of those in a row. A zero-width joiner or non-joiner is allowed only
 * after a letter of Arabic, Syriac, an Indic script, Sinhala, Myanmar or Khmer (with its marks),
 * inside an emoji sequence, or as a non-joiner between a Latin and an Arabic letter. Any allowed
 * space may stand inside the name. Use it to ask the user to rename a file before uploading it.
 */
export function fileNameProblem(name: string): string | undefined {
  return fileTextProblem('The name', name, MAX_FILE_NAME_LENGTH, 'name');
}

/**
 * The stable code for why a file name cannot be used (the same rules as `fileNameProblem`), or
 * `undefined` when it can. Map it to your own message; `fileNameProblem` gives the English text.
 */
export function fileNameProblemCode(name: string): FileNameProblem | undefined {
  return fileTextReason('The name', name, MAX_FILE_NAME_LENGTH, 'name')?.code;
}

/** Whether `name` can be the name in a file reference (see `fileNameProblem`). */
export function isSafeFileName(name: string): boolean {
  return fileNameProblem(name) === undefined;
}

/**
 * Why a value is not a file reference, in words for a developer's log, or `undefined` when
 * it is one. See `isFileRef` for the rules.
 */
export function fileRefProblem(value: unknown): string | undefined {
  if (!isPlainRecord(value)) return 'The value is not an object';
  if (Object.keys(value).length !== FILE_KEYS.length || !FILE_KEYS.every((key) => Object.hasOwn(value, key))) {
    return `The value must have exactly the keys ${FILE_KEYS.join(', ')}`;
  }
  return (
    fileTextProblem('The id', value.id, MAX_FILE_ID_LENGTH, 'id') ??
    fileTextProblem('The name', value.name, MAX_FILE_NAME_LENGTH, 'name') ??
    fileTextProblem('The type', value.type, MAX_FILE_TYPE_LENGTH, 'type') ??
    (typeof value.size === 'number' && Number.isSafeInteger(value.size) && value.size >= 0 ? undefined : 'The size is not a whole number of bytes')
  );
}

/**
 * A strict `{ id, name, size, type }`: exactly those own keys, a non-empty `id` and
 * `name` within the length limits above, a `type` within its limit, and a size that is
 * a whole number of bytes. No text may hold a control, invisible format, text-direction or
 * blank-filler character or a broken surrogate (a `name` may hold a Hangul filler inside an archaic
 * syllable, see below; unassigned and private-use code points are refused as invisible, #123). An `id` or `type` also allows no combining mark
 * and no space but U+0020. A `name`:
 *
 * - may hold a zero-width non-joiner or joiner only after a letter (and its marks) of Arabic,
 *   Syriac, an Indic script, Sinhala, Myanmar or Khmer, or inside an emoji sequence; never after
 *   Han, Cyrillic, Greek, Hebrew or Latin text, with one exception: a non-joiner between a Latin
 *   and an Arabic letter. It also allows some number signs, three emoji flags and a Hangul filler
 *   inside an archaic syllable (see `FILE_NAME_ALLOWED`, `FILE_HANGUL_FILLER_SYLLABLE`);
 * - may hold a variation selector only once per base, after an emoji, a digit, `#` or `*`, a Han,
 *   kana or Hangul character, CJK punctuation or a non-ASCII math symbol (after Han alone, also one
 *   of U+E0100 to U+E01EF), and each combining mark
 *   needs something to follow (at most eight in a row);
 * - may hold only four kinds of space (U+0020, U+00A0, U+202F and U+3000), at most four in a row,
 *   anywhere inside the name but not at either end, and must have a visible character.
 *
 * This is not a covert-channel defence. Up to eight marks per base, each one of hundreds of marks, and
 * one selector per base can carry about 100 bits per base (\p{M} has about 2,500 code points, 11 bits each)
 * and thousands of bits (hundreds of bytes) per name by design (a total cap would reject long Thai and Indic
 * names; only the length limit bounds it). Every unassigned (\p{Cn}), private-use (\p{Co}) and
 * noncharacter code point is refused as invisible in a name, id and type (#123); because \p{Cn} follows the
 * runtime's Unicode table, an older runtime also refuses a character a newer Unicode version assigned, so a
 * browser and a server can disagree about such a reference (accepted). The limits keep a hand-built answer from flooding storage or output.
 * A server must call this on every reference it receives: the client check is not enforcement.
 *
 * This checks the shape only. `id` and `name` are still untrusted text: never use `name` as a
 * file system path or `id` as a URL without validating it, and check `size` and `type` against
 * the stored file. `fileRefProblem` says which rule a value breaks.
 */
export function isFileRef(value: unknown): value is FileRef {
  return fileRefProblem(value) === undefined;
}

/** A byte count for people, in units of 1024: `512 B`, `12.3 KB`, `5 MB`. */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  let size = bytes;
  let unit = 'B';
  for (const next of ['KB', 'MB', 'GB', 'TB']) {
    if (size < 1024) break;
    size /= 1024;
    unit = next;
  }
  return `${Number(size.toFixed(1))} ${unit}`;
}

/**
 * Whether a file with this name and MIME type matches one `accept` entry: a
 * `.ext` matches the end of the name, `type/sub` the type exactly and `type/*`
 * any subtype, all ignoring case. An empty `accept` list accepts everything.
 */
export function isFileAccepted(file: { name: string; type: string }, accept: readonly string[] | undefined): boolean {
  if (accept === undefined || accept.length === 0) return true;
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return accept.some((entry) => {
    const rule = entry.toLowerCase();
    if (rule.startsWith('.')) return name.endsWith(rule);
    if (rule.endsWith('/*')) return type.startsWith(rule.slice(0, -1));
    return type === rule;
  });
}

/** Reads `props.accept` and `props.maxSizeBytes` of a file field, ignoring anything malformed. */
export function getFileConstraints(props: Record<string, unknown> | undefined): { accept: string[]; maxSizeBytes: number | undefined } {
  const accept = Array.isArray(props?.accept) ? props.accept.filter((entry): entry is string => typeof entry === 'string' && fileAcceptPattern.test(entry)) : [];
  const max = props?.maxSizeBytes;
  return { accept, maxSizeBytes: typeof max === 'number' && Number.isFinite(max) && max > 0 ? max : undefined };
}

/** `.ext`, `type/subtype` or `type/*`. */
const fileAcceptPattern = /^(?:\.[A-Za-z0-9][A-Za-z0-9._+-]*|[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]*\/(?:\*|[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]*))$/;

/**
 * An uploaded file, as `{ id, name, size, type }`, or `null` when none was
 * given. `props.accept` lists the MIME types (`image/png`, `image/*`) or
 * extensions (`.pdf`) allowed, `props.maxSizeBytes` the largest size. Text
 * output is the name and size, `report.pdf (12.3 KB)`.
 */
export const fileFieldType: FieldTypeCore<FileRef | null> = {
  type: 'file',
  label: 'File upload',
  emptyValue: null,
  propsSchema: z.strictObject({
    accept: z
      .array(z.string().regex(fileAcceptPattern, 'Use a MIME type such as image/png or image/*, or an extension such as .pdf'))
      .meta({ title: 'Accepted types' })
      .optional(),
    maxSizeBytes: z.number().int().positive().meta({ title: 'Largest size (bytes)' }).optional(),
  }),
  // Only nothing is empty: the default would also let `''` or `[]` through as "no file".
  isEmpty: (value) => value === null || value === undefined,
  toText: (value) => (isFileRef(value) ? `${value.name} (${formatFileSize(value.size)})` : valueToText(value)),
  validate: (value, field, context) => {
    const messages = context?.messages ?? defaultCoreMessages;
    if (!isFileRef(value)) return messages.invalidFile(field);
    const { accept, maxSizeBytes } = getFileConstraints(field.props);
    if (maxSizeBytes !== undefined && value.size > maxSizeBytes) return messages.fileTooLarge(formatFileSize(maxSizeBytes), field);
    if (!isFileAccepted(value, accept)) return messages.fileTypeNotAccepted(accept, field);
    return undefined;
  },
};

/** The built-in field types, without any UI. */
export const coreFieldTypes = [
  textFieldType,
  textareaFieldType,
  numberFieldType,
  checkboxFieldType,
  selectFieldType,
  dateFieldType,
  datetimeFieldType,
  dateRangeFieldType,
  fileFieldType,
] as const;

/** A UI-free registry of the built-ins; enough for validation and text output on a server. */
export const coreRegistry = createRegistry<FieldTypeCore<any>>(coreFieldTypes); // eslint-disable-line @typescript-eslint/no-explicit-any
