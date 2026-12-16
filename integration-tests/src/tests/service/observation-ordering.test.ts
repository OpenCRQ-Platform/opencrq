import type { OrderedObservation } from '@app/module';
import { isReportSql, reopensSilence, standingOrderSql, supersedesObservation, supersedesObservationSql } from '@app/module';
import type { SQL } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { db } from '../../setup/db';

const t0 = new Date('2026-12-01T09:00:00Z');
const t1 = new Date('2026-12-01T09:01:00Z');

const SAID: ReadonlyArray<Pick<Required<OrderedObservation>, 'status' | 'result'>> = [
  { status: 'open', result: 'fail' },
  { status: 'open', result: 'pass' },
  { status: 'open', result: null },
  { status: 'fixed', result: null },
  { status: 'withdrawn', result: null },
  { status: 'not_reported', result: null },
  { status: 'retired', result: null },
];

/** Every observation the rule tells apart: each status, a test's two results, two holders and two dates. */
const OBSERVATIONS: ReadonlyArray<Required<OrderedObservation>> = (['connector', 'xtm_one'] as const)
  .flatMap((origin) => [t0, t1].flatMap((observedAt) => SAID.map((said) => ({ origin, observedAt, ...said }))));

/** The observations as a relation of `asset_evidence_sources`' columns, numbered by their index. */
const relation = (alias: string): SQL => sql`(values ${sql.join(OBSERVATIONS.map((observation, index) => sql`(
  ${index}::int, ${observation.observedAt.toISOString()}::timestamptz, ${observation.status}::text, ${observation.result}::text, ${observation.origin}::text
)`), sql`, `)}) ${sql.identifier(alias)}(i, observed_at, status, result, origin)`;

describe('The order of observations, read in SQL', () => {
  it('replaces in SQL the observation held where the message path replaces it', async () => {
    const { rows } = await db.execute<{ next: number, held: number, supersedes: boolean }>(sql`
      select n.i as next, h.i as held, ${supersedesObservationSql('n', 'h')} as supersedes
      from ${relation('n')} cross join ${relation('h')}
    `);

    expect(rows).toHaveLength(OBSERVATIONS.length ** 2);
    const disagreements = rows.filter((row) => row.supersedes !== supersedesObservation(OBSERVATIONS[row.next], OBSERVATIONS[row.held]));
    expect(disagreements).toEqual([]);
  });

  it('keeps, of two observations of one holder gathered with no order of receipt, the one that would replace the other and that no report of the other replaces', async () => {
    const { rows } = await db.execute<{ first: number, second: number, kept: number }>(sql`
      select distinct c.first, c.second, first_value(c.i) over (partition by c.first, c.second order by ${standingOrderSql('c', sql`c.reported`)}, c.i desc) as kept
      from (
        select p.*, bool_or(${isReportSql('p')}) over (partition by p.first, p.second) as reported
        from (
          select a.i as first, b.i as second, o.*
          from ${relation('a')} cross join ${relation('b')}
          join ${relation('o')} on o.i in (a.i, b.i)
          where a.i < b.i and a.origin = b.origin
        ) p
      ) c
    `);

    expect(rows.length).toBeGreaterThan(0);
    const wrong = rows.filter(({ first, second, kept }) => {
      const other = OBSERVATIONS[kept === first ? second : first];
      return !supersedesObservation(OBSERVATIONS[kept], other) || reopensSilence(other, OBSERVATIONS[kept]);
    });
    expect(wrong).toEqual([]);
  });
});
