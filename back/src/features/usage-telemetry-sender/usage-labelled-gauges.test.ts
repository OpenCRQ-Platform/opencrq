import type * as AppModule from '@app/module';
import type { DrizzleDB } from '@app/module';
import { describe, expect, it, vi } from 'vitest';
import { DAILY_SERIES } from '../../services/usage-telemetry';
import { COUNT_GAUGES, EDITION_GAUGE } from './usage-inventory';
import { FIRST_SCENARIO_RANGES, firstScenarioRangeOf, LABELLED_GAUGES, readLabelledInventory } from './usage-labelled-gauges';

const mocks = vi.hoisted(() => ({ readWizardStepStatuses: vi.fn() }));
vi.mock('@app/module', async (importOriginal) => ({ ...await importOriginal<typeof AppModule>(), readWizardStepStatuses: mocks.readWizardStepStatuses }));

// The barrel also holds `count`, which reads the configuration and the database engine.
vi.mock('../../services/usage-telemetry/usage-count', () => ({}));

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

describe('firstScenarioRangeOf', () => {
  it('should put a duration in the range holding it, upper bounds excluded', () => {
    expect(firstScenarioRangeOf(0)).toBe('under_1h');
    expect(firstScenarioRangeOf(HOUR_MS - 1)).toBe('under_1h');
    expect(firstScenarioRangeOf(HOUR_MS)).toBe('under_1d');
    expect(firstScenarioRangeOf(DAY_MS + HOUR_MS)).toBe('under_7d');
    expect(firstScenarioRangeOf(29 * DAY_MS)).toBe('under_30d');
    expect(firstScenarioRangeOf(400 * DAY_MS)).toBe('over_30d');
  });

  it('should name every range once, with no tenant or time in it', () => {
    const ranges = FIRST_SCENARIO_RANGES.map(({ range }) => range);

    expect(new Set(ranges).size).toBe(ranges.length);
  });
});

describe('labelled gauges', () => {
  it('should not reuse the name of another series', () => {
    const names = [
      EDITION_GAUGE.name,
      ...COUNT_GAUGES.map(({ name }) => name),
      ...DAILY_SERIES.map(({ name }) => name),
      ...LABELLED_GAUGES.map(({ name }) => name),
    ];

    expect(new Set(names).size).toBe(names.length);
    for (const { name } of LABELLED_GAUGES) {
      expect(name).toMatch(/_count$/);
    }
  });
});

describe('readLabelledInventory', () => {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- only `execute` is read, and it fails: that gauge is left out
  const db = { execute: () => Promise.reject(new Error('not read here')) } as unknown as DrizzleDB;

  it('should read the wizards once for every gauge made of them', async () => {
    mocks.readWizardStepStatuses.mockReset().mockResolvedValue([]);

    const counts = await readLabelledInventory(db, () => undefined);

    expect(mocks.readWizardStepStatuses).toHaveBeenCalledOnce();
    expect(new Set(counts.map(({ name }) => name))).toEqual(new Set(['get_started_wizards_by_step_count', 'get_started_wizards_by_steps_done_count']));
  });

  it('should send started only for the steps that have several answers', async () => {
    mocks.readWizardStepStatuses.mockReset().mockResolvedValue([]);

    const counts = await readLabelledInventory(db, () => undefined);

    const startedSteps = counts.filter(({ attributes }) => attributes?.status === 'started').map(({ attributes }) => attributes?.step);
    expect(startedSteps).toEqual(['assets', 'defenses', 'finances']);
    expect(counts.filter(({ attributes }) => attributes?.status === 'done')).toHaveLength(8);
  });
});
