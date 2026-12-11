import type { AttackRunInputsSource } from './attack-run-inputs';
import { roundToDecimals } from '@app/utils';
import { fingerprintOf } from './run-fingerprint';

/** A share moves below this on every recompute of the mixture, with no actor's threat moving. */
const SHARE_DECIMALS = 4;

/**
 * A digest of the threat a run read per actor: the techniques it plays, the CVEs it claims and its
 * weight in the mixture. The actor's class is left out: a class change moves the class shares, which
 * the change explainer already lists. The class shares a run stores are summed per class, so a change inside
 * a class (an actor gaining techniques, a weight moving between two actors of one class) leaves them
 * almost still while the run's vulnerability may move far: this digest is what tells two runs read a
 * different threat. Order-free, so two reads of the same threat in another row order digest alike.
 */
export const threatRepertoireFingerprintOf = (mixture: AttackRunInputsSource['mixture']): string =>
  fingerprintOf(new Map(mixture.map((group) => [group.groupKey, {
    share: roundToDecimals(group.share, SHARE_DECIMALS),
    techniqueExternalIds: new Set(group.techniqueExternalIds),
    cveExternalIds: new Set(group.cveExternalIds),
  }])));
