import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(process.cwd(), 'src');

// The sheets that declare every colour a class may name: the design system's theme, and the app's own.
const THEME = [
  readFileSync(createRequire(import.meta.url).resolve('@filigran/design-system/tokens/theme.css'), 'utf8'),
  readFileSync(join(SRC, 'styles.css'), 'utf8'),
].join('\n');

const themeKeys = (prefix: string): Set<string> => new Set([...THEME.matchAll(/@theme[^{]*\{([^}]*)\}/g)]
  .flatMap(([, block]) => [...block.matchAll(new RegExp(`--${prefix}-([a-z0-9-]+)\\s*:`, 'g'))].map(([, name]) => name)));

const COLOURS = new Set([...themeKeys('color'), 'transparent', 'current', 'inherit']);
const TEXT_SIZES = themeKeys('text');
// Each `@utility` by name, with its body: the semantic classes (`text-default-secondary`, `border-elevation-*`).
const UTILITIES = new Map([...THEME.matchAll(/@utility\s+([a-z0-9-]+)\s*\{([^}]*)\}/g)].map(([, name, body]) => [name, body.trim()]));

// What a colour family also takes that is not a colour: widths, sides, styles, sizes, alignments.
const NOT_A_COLOUR: Record<string, RegExp> = {
  text: /^(?:xs|sm|base|lg|\d?xl|left|center|right|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip)$/,
  bg: /^(?:none|fixed|local|scroll|clip-.+|origin-.+|no-repeat|repeat.*|cover|contain|auto|center|top|bottom|left.*|right.*|linear-.+|radial.*|conic.*|gradient-to-.+|blend-.+)$/,
  border: /^(?:\d+|[xytblrse](?:-\d+)?|solid|dashed|dotted|double|hidden|none|collapse|separate|spacing-.+)$/,
  ring: /^(?:\d+|inset)$/,
  'ring-offset': /^\d+$/,
  outline: /^(?:none|hidden|dashed|dotted|double|solid|\d+|-?offset-.+)$/,
  divide: /^(?:[xy](?:-\d+|-reverse)?|solid|dashed|dotted|double|none)$/,
  shadow: /^(?:2xs|xs|sm|md|lg|xl|2xl|none|inner)$/,
  fill: /^none$/,
  stroke: /^(?:\d+|none)$/,
  from: /^\d+%$/,
  via: /^\d+%$/,
  to: /^\d+%$/,
  accent: /^auto$/,
  decoration: /^(?:solid|double|dotted|dashed|wavy|\d+|auto|from-font|clone|slice)$/,
};

const FAMILIES = 'ring-offset|border-[xytblrse]|text|bg|border|ring|outline|divide|shadow|fill|stroke|from|via|to|placeholder|caret|accent|decoration';

const VARIANTS = '(?:[\\w@[\\]()&=:*>~+.-]*:)?!?-?';
const END = '!?(?=[\\s"\'`])';

// A class in a string, its variants and important marker aside, but not an object key (`'outline-primary':`, a
// variant name).
const COLOUR_FAMILY_CLASS = new RegExp(`(?<=[\\s"'\`])${VARIANTS}(${FAMILIES})-([a-z0-9-]+)(?:/(\\d+))?${END}(?!['"]:)`, 'g');

// The same, with an arbitrary `var(...)` for its colour.
const ARBITRARY_COLOUR_CLASS = new RegExp(`(?<=[\\s"'\`])${VARIANTS}(${FAMILIES})-\\[var\\(--([a-z0-9-]+)\\)\\](?:/(\\d+))?${END}`, 'g');

// CSS and SVG property names a source writes as plain words, which the pattern above cannot tell from a class.
const PROPERTY_NAMES = new Set(['border-box', 'border-bottom-color', 'fill-color', 'stroke-width', 'text-color', 'to-classify']);

// A `@utility` takes no opacity modifier: Tailwind generates nothing for `text-default-secondary/50`.
const paintsNothing = (family: string, value: string, modifier: string | undefined): boolean => {
  if (COLOURS.has(value)) {
    return false;
  }
  if (UTILITIES.has(`${family}-${value}`)) {
    return modifier !== undefined;
  }
  const base = family.startsWith('border-') ? 'border' : family;
  return !(NOT_A_COLOUR[base]?.test(value) ?? false)
    && !(family === 'text' && TEXT_SIZES.has(value))
    && !PROPERTY_NAMES.has(`${family}-${value}`);
};

// The class that names the same token as `family-[var(--variable)]` and the same role, if there is one: a `@theme`
// colour, or a `@utility` that sets only that variable under the variable's own name (`text-icon-info` for
// `--icon-info`, `border-elevation-subtle` for `--border-elevation-subtle`; not `bg-tooltip`, which happens to share
// a value). A utility takes no modifier, so an arbitrary value with one keeps its form.
const namedClassOf = (family: string, variable: string, modifier: string | undefined): string | undefined => {
  if (variable.startsWith('color-') && COLOURS.has(variable.slice('color-'.length))) {
    return `${family}-${variable.slice('color-'.length)}`;
  }
  if (modifier !== undefined) {
    return undefined;
  }
  return [`${family}-${variable}`, `${family}-${variable.replace(/^(?:bg|border|text)-/, '')}`].find((name) => (
    new RegExp(`^[a-z-]+:\\s*var\\(--${variable}\\);?$`).test(UTILITIES.get(name) ?? '')
  ));
};

// A custom property of the former theme, in its `hsl(var(...))` format, and a name of the former bridge's prefix
// but the two the design system itself writes under it.
const LEGACY_PROPERTY = /hsl\(var\(|--fds-(?!z-overlay|header-height)/;

// This file names what it looks for.
const SELF = 'styles/colours.test.ts';

const listSources = (dir: string): Array<string> => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  if (entry.isDirectory()) {
    return listSources(path);
  }
  return /\.(?:tsx?|css)$/.test(entry.name) ? [path] : [];
});

const sources = (): Array<string> => listSources(SRC)
  .map((path) => relative(SRC, path).split(sep).join('/'))
  .filter((path) => path !== SELF);

describe('colours', () => {
  it('should name only colours the themes declare in a colour class anywhere under src', () => {
    // A test's titles are prose, and the classes it asserts are the component's.
    const unknown = sources().filter((path) => /(?<!\.test)\.tsx?$/.test(path)).flatMap((path) => [
      ...readFileSync(join(SRC, path), 'utf8').matchAll(COLOUR_FAMILY_CLASS),
    ].filter(([, family, value, modifier]) => paintsNothing(family, value, modifier)).map(([match]) => `${path}: ${match.trim()}`));
    expect(unknown).toEqual([]);
  });

  it('should write a colour with a class of its own as that class, not as an arbitrary value', () => {
    const arbitrary = sources().filter((path) => /(?<!\.test)\.tsx?$/.test(path)).flatMap((path) => [
      ...readFileSync(join(SRC, path), 'utf8').matchAll(ARBITRARY_COLOUR_CLASS),
    ].flatMap(([match, family, variable, modifier]) => {
      const named = namedClassOf(family, variable, modifier);
      return named === undefined ? [] : [`${path}: ${match.trim()} is ${named}`];
    }));
    expect(arbitrary).toEqual([]);
  });

  it('should leave no custom property of the former theme or of the former bridge anywhere under src', () => {
    expect(sources().filter((path) => LEGACY_PROPERTY.test(readFileSync(join(SRC, path), 'utf8')))).toEqual([]);
  });
});
