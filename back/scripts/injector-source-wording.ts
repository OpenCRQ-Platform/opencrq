/** What a replacement field of an f-string reads as: one token, which `\S+`, `\w+`, `\d+` and `.*` all match. */
const FIELD = '0';

const IDENTIFIER_CHAR = /[\p{L}\p{N}_]/u;
const STRING_PREFIX = /^(?:[rR]?[fFtTbBuU]?|[fFtTbB][rR])$/;

const ESCAPES: Record<string, string> = { 'n': '\n', 't': '\t', 'r': '\r', '\\': '\\', '\'': '\'', '"': '"' };

const isLineBreak = (char: string | undefined): boolean => char === '\n' || char === '\r';

/** The end of a quoted string starting at `start` inside an f-string's field, any quote nested in it skipped. */
const endOfNestedString = (source: string, start: number): number => {
  const quote = source[start];
  let index = start + 1;
  while (index < source.length && source[index] !== quote) {
    index += source[index] === '\\' ? 2 : 1;
  }
  return index + 1;
};

/** The end of the replacement field opening at `start`, its format spec and nested fields included. */
const endOfField = (source: string, start: number): number => {
  let depth = 0;
  let index = start;
  while (index < source.length) {
    const char = source[index];
    if (char === '\'' || char === '"') {
      index = endOfNestedString(source, index);
      continue;
    }
    if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        return index + 1;
      }
    }
    index += 1;
  }
  return index;
};

/** The text of the string literal whose quotes open at `start`, and the index past its closing quotes. */
const readString = (source: string, start: number, prefix: string): { text: string, end: number } => {
  const raw = /[rR]/.test(prefix);
  const formatted = /[fFtT]/.test(prefix);
  const quote = source[start];
  const triple = source.startsWith(quote.repeat(3), start);
  const closing = triple ? quote.repeat(3) : quote;
  let text = '';
  let index = start + closing.length;
  while (index < source.length && !source.startsWith(closing, index)) {
    const char = source[index];
    if (!triple && isLineBreak(char)) {
      break;
    }
    if (char === '\\') {
      const next = source[index + 1] ?? '';
      if (isLineBreak(next)) {
        index += source.startsWith('\r\n', index + 1) ? 3 : 2;
        continue;
      }
      text += raw ? `\\${next}` : ESCAPES[next] ?? `\\${next}`;
      index += 2;
      continue;
    }
    if (formatted && (char === '{' || char === '}')) {
      if (source[index + 1] === char) {
        text += char;
        index += 2;
        continue;
      }
      if (char === '{') {
        text += FIELD;
        index = endOfField(source, index);
        continue;
      }
    }
    text += char;
    index += 1;
  }
  return { text, end: index + closing.length };
};

/**
 * The text of every string literal of a Python source as its program can write it: adjacent literals
 * joined as Python joins them, across lines inside brackets, comments and continuation lines, and each
 * replacement field of an f-string read as one token. A literal standing alone as a statement, a
 * docstring first, is left out: it is never written, and a docstring quoting the output it describes
 * would hide a change to the code that writes it.
 */
export const pythonStringLiterals = (source: string): Array<string> => {
  const literals: Array<string> = [];
  let current: string | null = null;
  let currentStartsLine = false;
  let atLineStart = true;
  let depth = 0;
  let index = 0;

  const endLiteral = (endsLine: boolean): void => {
    if (current !== null && !(endsLine && currentStartsLine)) {
      literals.push(current);
    }
    current = null;
  };

  while (index < source.length) {
    const char = source[index];
    if (char === '#') {
      while (index < source.length && !isLineBreak(source[index])) {
        index += 1;
      }
      continue;
    }
    if (char === '\\' && isLineBreak(source[index + 1])) {
      index += source.startsWith('\r\n', index + 1) ? 3 : 2;
      continue;
    }
    if (isLineBreak(char)) {
      if (depth === 0) {
        endLiteral(true);
        atLineStart = true;
      }
      index += 1;
      continue;
    }
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }
    let word = '';
    let wordEnd = index;
    while (wordEnd < source.length && IDENTIFIER_CHAR.test(source[wordEnd])) {
      word += source[wordEnd];
      wordEnd += 1;
    }
    const quoted = source[wordEnd] === '\'' || source[wordEnd] === '"';
    if (quoted && STRING_PREFIX.test(word)) {
      if (current === null) {
        current = '';
        currentStartsLine = atLineStart && depth === 0;
      }
      const { text, end } = readString(source, wordEnd, word);
      current += text;
      index = end;
      atLineStart = false;
      continue;
    }
    endLiteral(false);
    atLineStart = false;
    if (word !== '') {
      index = wordEnd;
      continue;
    }
    if ('([{'.includes(char)) {
      depth += 1;
    } else if (')]}'.includes(char)) {
      depth = Math.max(0, depth - 1);
    }
    index += 1;
  }
  endLiteral(true);
  return literals;
};

interface InjectorWording {
  /** What a reader tests on the injector's output. */
  pattern: RegExp,
  /** The injector writes the wording as the sentence after its endpoint, `{endpoint}: sentence`. */
  afterEndpoint: boolean,
}

/**
 * Whether a literal of the injector's source, its surrounding whitespace aside, can write `wording`.
 * A sentence written after the endpoint must open its literal right after the endpoint's field and
 * colon, so that neither a bare constant nor a sentence that merely holds the wording stands in for it.
 */
export const wordingIsIn = ({ pattern, afterEndpoint }: InjectorWording, literals: ReadonlyArray<string>): boolean => {
  const source = afterEndpoint ? `^${FIELD}:\\s*(?:${pattern.source.replace(/^\^/, '')})` : pattern.source;
  const inSource = new RegExp(source, pattern.flags.replace(/[gy]/g, ''));
  return literals.some((literal) => inSource.test(literal.trim()));
};
