import type { ActorClass } from '../../threat-analyses/actor-classes';
import type { CategoryResolverInput, ChangeCategory, ChangeEvent, ComparedRunRow } from '../types';
import { directionOf, valuesDiffer } from '../change-values';

type ShareRow = Pick<ComparedRunRow['groupScores'][number], 'actorClass' | 'share'>;

/**
 * A run's attackers by class. `group_key` is drawn afresh on every run, so the class is the only
 * name two runs share for an attacker; rows of one class are summed.
 */
export const classSharesOf = (rows: ReadonlyArray<ShareRow>): Map<ActorClass, number> => {
  const shares = new Map<ActorClass, number>();
  for (const row of rows) {
    if (row.actorClass !== null) {
      shares.set(row.actorClass, (shares.get(row.actorClass) ?? 0) + row.share);
    }
  }
  return shares;
};

const sameShare = (a: number | null, b: number | null): boolean => !valuesDiffer('share', a, b);

/**
 * The attacker mixture each run simulated: its actor classes with their shares, and how many actors
 * the mixture admitted. The stored mixture (`attack_outcome_mixtures`) is rewritten in place by its
 * job and keeps no past, but every run stores the mixture it read in `crq_indicator_group_scores`
 * and `admitted_actor_count`: that is the past this category reads.
 *
 * The engine is deterministic for fixed inputs (keyed draws, the scenario's id as seed), so a class
 * share that moves between two runs moved because the mixture the runs read moved: it is an input of
 * the run, never a Monte Carlo balance. Each change hangs on the earliest run of the window from which
 * the mixture held the later run's value, like any state the engine stores per run.
 */
export const attackerMixtureCategory: ChangeCategory = {
  key: 'attacker-mixture',
  tabs: ['ale', 'susceptibility'],
  resolve: async ({ before, after, window, repo }) => {
    const inner = window.filter((run) => run.id !== before.run.id && run.id !== after.run.id);
    const innerRows = inner.length === 0 ? [] : await repo.findGroupSharesByRunIds(inner.map((run) => run.id));
    const runIds = [before.run.id, ...inner.map((run) => run.id), after.run.id];
    const sharesOf = new Map<string, Map<ActorClass, number>>([
      [before.run.id, classSharesOf(before.run.groupScores)],
      ...inner.map((run): [string, Map<ActorClass, number>] => [run.id, classSharesOf(innerRows.filter((row) => row.runId === run.id))]),
      [after.run.id, classSharesOf(after.run.groupScores)],
    ]);
    // A run with no attacker row stored none (an unpriced run): it says nothing of the mixture.
    const storesShares = (runId: string): boolean => (sharesOf.get(runId)?.size ?? 0) > 0;

    const anchorOf = (actorClass: ActorClass): string => {
      const final = sharesOf.get(after.run.id)?.get(actorClass) ?? null;
      let anchor = after.run.id;
      for (let index = runIds.length - 2; index > 0; index--) {
        const runId = runIds[index];
        if (!storesShares(runId)) {
          continue;
        }
        if (!sameShare(sharesOf.get(runId)?.get(actorClass) ?? null, final)) {
          break;
        }
        anchor = runId;
      }
      return anchor;
    };

    const beforeShares = sharesOf.get(before.run.id)!;
    const afterShares = sharesOf.get(after.run.id)!;
    const classes = [...new Set([...beforeShares.keys(), ...afterShares.keys()])].toSorted();
    const shareEvents = classes.flatMap((actorClass): Array<ChangeEvent> => {
      const from = beforeShares.get(actorClass) ?? null;
      const to = afterShares.get(actorClass) ?? null;
      if (sameShare(from, to)) {
        return [];
      }
      return [{
        category: 'attacker-mixture',
        moment: { kind: 'run', runId: anchorOf(actorClass) },
        // A class taking a larger share of the attacks is read as raising the loss, as a larger TEF term would.
        direction: directionOf('up', from, to),
        item: { kind: 'actor-class-share', key: actorClass, label: null, link: { kind: 'scenario-tab', tab: 'threat' } },
        sentence: { key: 'value-changed', parts: {} },
        values: { format: 'share', before: from, after: to },
      }];
    });

    const admittedBefore = before.run.admittedActorCount;
    const admittedAfter = after.run.admittedActorCount;
    const admittedEvents: Array<ChangeEvent> = admittedBefore === null || admittedAfter === null || admittedBefore === admittedAfter
      ? []
      : [{
        category: 'attacker-mixture',
        moment: { kind: 'run', runId: after.run.id },
        direction: 'none',
        item: { kind: 'run-figure', key: 'admitted-actor-count', label: null, link: { kind: 'scenario-tab', tab: 'threat' } },
        sentence: { key: 'value-changed', parts: {} },
        values: { format: 'count', before: admittedBefore, after: admittedAfter },
      }];

    return [...admittedEvents, ...shareEvents, ...repertoireEvents(before.run, after.run, window)];
  },
};

type RepertoireRun = Pick<ComparedRunRow, 'id' | 'threatRepertoireFingerprint'>;

/**
 * The class shares are summed per class, so they do not see a change inside a class: an actor gaining
 * techniques or CVEs, or weight moving between two actors of one class. Each run stores a digest of the
 * threat it read per actor; a digest that differs between the two runs is that change, named as such
 * and hung on the earliest run of the window that read the later run's threat. A run older than the
 * digest says nothing of it.
 */
const repertoireEvents = (before: RepertoireRun, after: RepertoireRun, window: CategoryResolverInput['window']): Array<ChangeEvent> => {
  const from = before.threatRepertoireFingerprint;
  const to = after.threatRepertoireFingerprint;
  if (from === null || to === null || from === to) {
    return [];
  }
  const inner = window.filter((run) => run.id !== before.id && run.id !== after.id);
  let anchor = after.id;
  for (let index = inner.length - 1; index >= 0; index--) {
    const digest = inner[index].threatRepertoireFingerprint;
    if (digest === null) {
      continue;
    }
    if (digest !== to) {
      break;
    }
    anchor = inner[index].id;
  }
  return [{
    category: 'attacker-mixture',
    moment: { kind: 'run', runId: anchor },
    direction: 'none',
    item: { kind: 'run-figure', key: 'threat-repertoire', label: null, link: { kind: 'scenario-tab', tab: 'threat' } },
    sentence: { key: 'threat-repertoire-changed', parts: {} },
    values: null,
  }];
};
