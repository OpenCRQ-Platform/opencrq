import { describe, expect, it } from 'vitest';
import { derivePushedSourceState } from './constants';

const NOW = new Date('2026-12-13T12:00:00Z');
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000);
const accepted = { refusedWhole: false, everyMessageRefused: false };

describe('derivePushedSourceState', () => {
  it('reads never received until a message arrives', () => {
    expect(derivePushedSourceState({ lastCall: null, lastMessageAt: null, now: NOW })).toBe('never_received');
    expect(derivePushedSourceState({ lastCall: accepted, lastMessageAt: null, now: NOW })).toBe('never_received');
  });

  it('reads failing from the last call alone, refused whole or with every message refused', () => {
    expect(derivePushedSourceState({ lastCall: { refusedWhole: true, everyMessageRefused: false }, lastMessageAt: daysAgo(1), now: NOW })).toBe('failing');
    expect(derivePushedSourceState({ lastCall: { refusedWhole: false, everyMessageRefused: true }, lastMessageAt: null, now: NOW })).toBe('failing');
  });

  it('reads healthy within 7 days of the last message, and silent past them', () => {
    expect(derivePushedSourceState({ lastCall: accepted, lastMessageAt: daysAgo(6), now: NOW })).toBe('healthy');
    expect(derivePushedSourceState({ lastCall: null, lastMessageAt: daysAgo(8), now: NOW })).toBe('silent');
  });
});
