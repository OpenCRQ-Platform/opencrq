import { describe, expect, it } from 'vitest';
import { controlLabel, isLayer } from './layers';

describe('isLayer', () => {
  it('reads a row with a parent as a layer, one without as a control', () => {
    expect(isLayer({ parentId: 'efa2cc03-c241-5be0-ba6a-cd5ed0901c5a' })).toBe(true);
    expect(isLayer({ parentId: null })).toBe(false);
  });
});

describe('controlLabel', () => {
  it('names a layer with its control, and a control by its name alone', () => {
    expect(controlLabel({ name: 'Post-Quantum Key Exchange', parentExternalId: 'TLS' })).toBe('TLS · Post-Quantum Key Exchange');
    expect(controlLabel({ name: 'Internal Traffic Encryption', parentExternalId: null })).toBe('Internal Traffic Encryption');
  });
});
