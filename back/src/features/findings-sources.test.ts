import { describe, expect, it } from 'vitest';
import type { ObservationMessage } from '@app/module';
import { parseObservationMessage } from '@app/module';
import { FINDINGS_SOURCES } from './findings-sources';
import { findingsSourceReads } from './findings-sources-fixtures';

const READS = findingsSourceReads({ assetId: '0193f2a0-0000-7000-8000-000000000001' });

const sent = (name: keyof typeof FINDINGS_SOURCES): ReadonlyArray<ObservationMessage> => {
  const source: (read: never) => ReadonlyArray<ObservationMessage> = FINDINGS_SOURCES[name];
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- each read is typed against its own source in READS
  return source(READS[name] as never);
};

describe('the sources of findings', () => {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the keys of the registry, which Object.keys types as strings
  it.each(Object.keys(FINDINGS_SOURCES) as Array<keyof typeof FINDINGS_SOURCES>)('%s sends observation messages the schema accepts', (name) => {
    const messages = sent(name);

    expect(messages.length).toBeGreaterThan(0);
    expect(messages.map((message) => parseObservationMessage(message))).toEqual(messages.map(() => ({ message: expect.anything() })));
  });
});

describe('the effects the platform seed declares', () => {
  const effectsByCode = (name: keyof typeof FINDINGS_SOURCES) => new Map(sent(name).flatMap((message) => ((message.kind === 'attack_simulation' || message.kind === 'compliance_check') ? [[message.subject?.code, { effects: message.effects, compliance: message.compliance }]] : [])));

  it.each([
    ['openaev-tls-pqc-checks', 'platform-seed-tls-pqc-checks'],
  ] as const)('are those %s declares for the same check or test', (connector, seed) => {
    const declared = effectsByCode(connector);
    const seeded = effectsByCode(seed);

    expect(seeded.size).toBeGreaterThan(0);
    for (const [code, declaration] of seeded) {
      expect((declaration.compliance?.controls?.length ?? 0) + (declaration.effects?.degrades?.length ?? 0)).toBeGreaterThan(0);
      expect(declared.get(code)).toEqual(declaration);
    }
  });

  it('give the seeded technique tests the cells and the keys openaev-techniques sends', () => {
    const cellsById = (name: keyof typeof FINDINGS_SOURCES) => new Map(sent(name).map((message) => [message.id, message.kind === 'attack_simulation' && message.test ? { ...message.test, procedure: message.test.procedure ?? null } : undefined]));
    const declared = cellsById('openaev-techniques');
    const seeded = cellsById('platform-seed-technique-tests');

    expect(seeded.size).toBeGreaterThan(0);
    for (const [id, cell] of seeded) {
      expect(cell).toBeTruthy();
      expect(declared.get(id)).toEqual(cell);
    }
  });
});
