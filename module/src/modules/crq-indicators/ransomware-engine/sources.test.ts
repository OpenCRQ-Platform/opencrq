import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RANSOMWARE_CONSTANTS } from './constants';
import { RANSOMWARE_SOURCES, sourcesOfKey } from './sources';

const FORBIDDEN_PUBLISHERS = /verizon|sophos|se labs|cyberratings|ieee|microsoft digital defense|talos|arctic wolf|coveware|secureiqlab|knowbe4|veeam|\bDBIR\b|AA2[24]-\d{3}A|Ho et al/i;

interface WalkedCell {
  readonly path: string,
  readonly kind: 'sourced' | 'judgment',
  readonly sourceKey: string,
  readonly sources?: ReadonlyArray<string>,
}

const cells = (): ReadonlyArray<WalkedCell> => {
  const walked: Array<WalkedCell> = [];
  for (const [controlId, keys] of Object.entries(RANSOMWARE_CONSTANTS.entryStrength.value)) {
    for (const [key, rungs] of Object.entries(keys ?? {})) {
      for (const [rung, cell] of Object.entries(rungs)) {
        walked.push({ path: `${controlId}/${key}/${rung}`, ...cell });
      }
    }
  }
  for (const [rung, cell] of Object.entries(RANSOMWARE_CONSTANTS.backupRestoredShare.value)) {
    walked.push({ path: `BKP/recovery/${rung}`, ...cell });
  }
  walked.push({ path: 'BKP/unrestored-downtime-ratio', ...RANSOMWARE_CONSTANTS.unrestoredDowntimeRatio.value });
  return walked;
};

describe('ransomware sources registry', () => {
  it('names at least one registered source on every sourced cell', () => {
    const sourced = cells().filter((cell) => cell.kind === 'sourced');
    expect(sourced.length).toBeGreaterThan(0);
    for (const cell of sourced) {
      expect(cell.sources?.length ?? 0, cell.path).toBeGreaterThan(0);
    }
  });

  it('only names registered sources', () => {
    for (const cell of cells()) {
      for (const source of cell.sources ?? []) {
        expect(Object.keys(RANSOMWARE_SOURCES), cell.path).toContain(source);
      }
    }
  });

  it('holds only open or public domain sources', () => {
    for (const [id, source] of Object.entries(RANSOMWARE_SOURCES)) {
      expect(['open', 'public-domain'], id).toContain(source.terms);
    }
  });

  it('cites no forbidden publisher in the registry', () => {
    for (const [id, source] of Object.entries(RANSOMWARE_SOURCES)) {
      expect(`${source.authors} ${source.title}`, id).not.toMatch(FORBIDDEN_PUBLISHERS);
    }
  });

  it('cites no forbidden publisher in the engine sources', () => {
    const files = readdirSync(__dirname).filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(readFileSync(join(__dirname, file), 'utf8'), file).not.toMatch(FORBIDDEN_PUBLISHERS);
    }
  });

  it('resolves the sources of a cell from its key', () => {
    expect(sourcesOfKey('IDP/T1078/L1')).toEqual(['meyer-2023-mfa']);
    expect(sourcesOfKey('PAM/T1199/L1')).toEqual([]);
    expect(sourcesOfKey('unknown/key')).toEqual([]);
  });
});
