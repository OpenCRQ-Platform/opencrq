import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(process.cwd(), 'src');

// Built from two halves so that this file does not match its own scan.
const LEGACY_CLASS = new RegExp(`(?<![\\w-])${'tx'}${'t-'}[a-z0-9]`);

const listSources = (dir: string): Array<string> => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  if (entry.isDirectory()) {
    return listSources(path);
  }
  return /\.(?:tsx?|css)$/.test(entry.name) ? [path] : [];
});

describe('typography', () => {
  it('should leave no legacy utility class of the former theme anywhere under src', () => {
    const offenders = listSources(SRC)
      .filter((path) => LEGACY_CLASS.test(readFileSync(path, 'utf8')))
      .map((path) => relative(SRC, path).split(sep).join('/'));

    expect(offenders).toEqual([]);
  });
});
