import { afterEach, describe, expect, it } from 'vitest';
import type { GraphBadge, GraphBadgeProvider } from './graph-badges';
import { BADGE_TONE_COLOR, badgeColor, badgesOfNode, drawnBadges, MAX_DRAWN_BADGES, registerGraphBadgeProvider } from './graph-badges';

const badge = (key: string, tone: GraphBadge['tone']): GraphBadge => ({ key, tone, label: key });

const node = { id: 'n1', type: 'test-machine', data: {} };

const cleanups: Array<() => void> = [];
const register = (provider: GraphBadgeProvider): void => {
  cleanups.push(registerGraphBadgeProvider(provider));
};

afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
});

describe('badgesOfNode', () => {
  it('keeps the most severe badge of each provider, its key prefixed with the provider id', () => {
    register({ id: 'test-findings', badgesFor: () => [badge('high', 'warning'), badge('critical', 'error')] });
    expect(badgesOfNode(node).map((found) => found.key)).toEqual(['test-findings:critical']);
  });

  it('lists the most severe first, then by provider order within a tone', () => {
    register({ id: 'test-late', order: 200, badgesFor: () => [badge('a', 'info')] });
    register({ id: 'test-early', order: 10, badgesFor: () => [badge('b', 'info')] });
    register({ id: 'test-alert', order: 300, badgesFor: () => [badge('c', 'error')] });
    expect(badgesOfNode(node).map((found) => found.key)).toEqual(['test-alert:c', 'test-early:b', 'test-late:a']);
  });

  it('asks only the providers that apply to the node type', () => {
    register({ id: 'test-for-machines', appliesTo: ['test-machine'], badgesFor: () => [badge('a', 'info')] });
    register({ id: 'test-for-scenarios', appliesTo: ['test-scenario'], badgesFor: () => [badge('b', 'info')] });
    expect(badgesOfNode(node).map((found) => found.key)).toEqual(['test-for-machines:a']);
  });

  it('skips a provider that throws or has nothing to say', () => {
    register({ id: 'test-broken', badgesFor: () => {
      throw new Error('boom');
    } });
    register({ id: 'test-silent', badgesFor: () => [] });
    register({ id: 'test-sound', badgesFor: () => [badge('a', 'success')] });
    expect(badgesOfNode(node).map((found) => found.key)).toEqual(['test-sound:a']);
  });

  it('forgets a removed provider, but not the one that replaced it', () => {
    const removeFirst = registerGraphBadgeProvider({ id: 'test-posture', badgesFor: () => [badge('old', 'info')] });
    register({ id: 'test-posture', badgesFor: () => [badge('new', 'info')] });
    removeFirst();
    expect(badgesOfNode(node).map((found) => found.key)).toEqual(['test-posture:new']);
  });
});

describe('drawnBadges', () => {
  it('draws at most the maximum and counts the rest', () => {
    const badges = ['a', 'b', 'c', 'd', 'e'].map((key) => badge(key, 'info'));
    const { drawn, more } = drawnBadges(badges);
    expect(drawn).toHaveLength(MAX_DRAWN_BADGES);
    expect(more).toBe(badges.length - MAX_DRAWN_BADGES);
    expect(drawnBadges(badges.slice(0, 2))).toEqual({ drawn: badges.slice(0, 2), more: 0 });
  });
});

describe('badgeColor', () => {
  it('takes the colour the data carries, else the colour of the tone', () => {
    expect(badgeColor({ ...badge('a', 'error'), color: '#123456' })).toBe('#123456');
    expect(badgeColor(badge('a', 'error'))).toBe(BADGE_TONE_COLOR.error);
  });
});
