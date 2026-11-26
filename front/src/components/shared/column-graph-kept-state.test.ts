import { describe, expect, it } from 'vitest';
import { forgetGraphState, keepGraphState, peekGraphState } from './column-graph-kept-state';

describe('kept graph state', () => {
  it('gives back what was kept under a key until it is forgotten', () => {
    keepGraphState('page:a', { centreIds: ['n1'], pickedNodeIds: ['n2', 'n3'] });
    expect(peekGraphState('page:a')).toEqual({ centreIds: ['n1'], pickedNodeIds: ['n2', 'n3'] });
    expect(peekGraphState('page:b')).toBeUndefined();
    forgetGraphState('page:a');
    expect(peekGraphState('page:a')).toBeUndefined();
  });

  it('keeps nothing for a graph with no centre and no pick, and drops what an earlier visit kept', () => {
    keepGraphState('page:c', { centreIds: ['n1'], pickedNodeIds: [] });
    keepGraphState('page:c', { centreIds: [], pickedNodeIds: [] });
    expect(peekGraphState('page:c')).toBeUndefined();
    expect(peekGraphState(undefined)).toBeUndefined();
  });
});
