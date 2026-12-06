import { describe, expect, it } from 'vitest';
import { namedRungsOf } from './named-rungs-utils';

const rungs = [
  { rung: 'L0', label: 'Absent: flows negotiate their session keys by classical key exchange only. Traffic recorded today becomes readable.' },
  { rung: 'L1', label: 'Hybrid offered, classical fallback accepted: servers propose a hybrid exchange. Partial protection.' },
  { rung: 'L2', label: 'Hybrid offered, classical fallback limited to listed legacy clients: only listed clients fall back.' },
  { rung: 'L3', label: 'Hybrid enforced: servers refuse classical key exchange. Traffic recorded today stays unreadable.' },
];

describe('namedRungsOf', () => {
  it('should read a layer\'s level names off its rung labels, with the first sentence after each as its meaning', () => {
    const named = namedRungsOf({ parentId: 'tls', rungs });

    expect(named?.L1).toEqual({ name: 'Hybrid offered, classical fallback accepted', meaning: 'Servers propose a hybrid exchange.' });
    expect(named?.L3.name).toBe('Hybrid enforced');
  });

  it('should name nothing for a control, whose labels keep the generic rung names', () => {
    expect(namedRungsOf({ parentId: null, rungs })).toBeNull();
  });

  it('should name nothing for a layer missing a level or a named label', () => {
    expect(namedRungsOf({ parentId: 'tls', rungs: rungs.slice(0, 3) })).toBeNull();
    expect(namedRungsOf({ parentId: 'tls', rungs: [...rungs.slice(0, 3), { rung: 'L3', label: 'Every session uses the hybrid exchange.' }] })).toBeNull();
  });
});
