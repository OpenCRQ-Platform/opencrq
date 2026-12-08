import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TLS_PQC_RECOGNISED_WORDINGS } from '../src/features/openaev-sync/openaev-tls-pqc';
import { pythonStringLiterals, wordingIsIn } from './injector-source-wording';

const release = process.env.TLS_PQC_INJECTOR_RELEASE;
const sourceDirs = (process.env.TLS_PQC_INJECTOR_SOURCE ?? '').split(path.delimiter).filter((dir) => dir !== '');
if (!release || sourceDirs.length === 0) {
  throw new Error('Set TLS_PQC_INJECTOR_RELEASE to the release read and TLS_PQC_INJECTOR_SOURCE to its Python source directories.');
}

const pythonFiles = sourceDirs.flatMap((dir) => readdirSync(dir, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.py'))
  .map((file) => path.join(dir, file)));
const literals = pythonFiles.flatMap((file) => pythonStringLiterals(readFileSync(file, 'utf8')));

describe(`the tls-pqc injector at release ${release}`, () => {
  it('has Python source to read', () => {
    expect(pythonFiles.length, `no Python file under ${sourceDirs.join(', ')}`).toBeGreaterThan(0);
  });

  it.each(TLS_PQC_RECOGNISED_WORDINGS)('still writes the $name, $pattern', (wording) => {
    const { name, pattern } = wording;
    expect(wordingIsIn(wording, literals),`the ${name} ${String(pattern)} is gone from the tls-pqc injector at release ${release}`).toBe(true);
  });
});
