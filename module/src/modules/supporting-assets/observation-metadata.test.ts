import { describe, expect, it } from 'vitest';
import { metadataJournalValue, storedMetadataOf } from './observation-metadata';

describe('storedMetadataOf', () => {
  it('writes every value as text, trimmed, in the order sent', () => {
    expect(storedMetadataOf([
      { label: ' Port ', value: 443, type: 'number' },
      { label: 'Elevated', value: true, type: 'boolean' },
      { label: 'Agent', value: ' dc01 ', type: 'text' },
      { label: 'Ratio', value: 0.5, type: 'number' },
    ])).toEqual([
      { label: 'Port', value: '443', type: 'number' },
      { label: 'Elevated', value: 'true', type: 'boolean' },
      { label: 'Agent', value: 'dc01', type: 'text' },
      { label: 'Ratio', value: '0.5', type: 'number' },
    ]);
  });
});

describe('metadataJournalValue', () => {
  it('keeps the label, the value and the type, in that order, so two equal entries encode alike', () => {
    expect(JSON.stringify(metadataJournalValue({ type: 'number', value: '443', label: 'Port' }))).toBe('{"label":"Port","value":"443","type":"number"}');
  });
});
