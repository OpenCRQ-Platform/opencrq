import { plural, t } from '@lingui/core/macro';
import type { ExpectationType } from '@app/module/client';
import type { ExpectationControl, TestExpectation } from './expectation-reading-utils';

type EstateTally = { held: number, total: number } | null;

type Verdict = NonNullable<TestExpectation['result']>['verdict'];

/** The platform's own verbs, as the connector writes them on a result. */
export const expectationResultLabel = (expectationType: ExpectationType, verdict: Verdict | null): string => {
  if (verdict === null) {
    return t`Never tested here`;
  }
  if (expectationType === 'prevention') {
    return verdict === 'held' ? t`Prevented` : t`Not prevented`;
  }
  return verdict === 'held' ? t`Detected` : t`Not detected`;
};

/** What the test expected of the asset and what it got, as one sentence. */
export const expectationOutcomeLabel = (expectationType: ExpectationType, verdict: Verdict | null): string => {
  if (expectationType === 'prevention') {
    switch (verdict) {
      case null: return t`Prevention expected: no test has spoken yet`;
      case 'held': return t`Prevention expected: the execution was prevented`;
      case 'got_through': return t`Prevention expected: the execution was not prevented`;
    }
  }
  switch (verdict) {
    case null: return t`Detection expected: no test has spoken yet`;
    case 'held': return t`Detection expected: the execution was detected`;
    case 'got_through': return t`Detection expected: the execution was not detected`;
  }
};

/** What the test expected and on how many assets it did not get it, for a unique technique finding. */
export const missingExpectationLabel = (expectationType: ExpectationType, assetCount: number): string => (expectationType === 'prevention'
  ? plural(assetCount, {
    0: 'Prevention expected: no asset let the execution through',
    one: 'Prevention expected: the execution was not prevented on # asset',
    other: 'Prevention expected: the execution was not prevented on # assets',
  })
  : plural(assetCount, {
    0: 'Detection expected: no asset missed the execution',
    one: 'Detection expected: the execution was not detected on # asset',
    other: 'Detection expected: the execution was not detected on # assets',
  }));

/** The assets still missing an expectation, in the platform's own verb. */
export const missingAssetsLabel = (expectationType: ExpectationType, assetCount: number): string => (expectationType === 'prevention'
  ? plural(assetCount, { one: '# asset not prevented', other: '# assets not prevented' })
  : plural(assetCount, { one: '# asset not detected', other: '# assets not detected' }));

/**
 * The estate's reading in the words of the CVE finding's controls tab: one message each, so a
 * translator can move the figures inside the sentence.
 */
export const estateReadingLabel = (expectationType: ExpectationType, estate: EstateTally): string => {
  if (estate === null) {
    return t`Never tested anywhere`;
  }
  const { held, total } = estate;
  return expectationType === 'prevention' ? t`Prevented ${held}/${total}` : t`Detected ${held}/${total}`;
};

export const expectationEffectLabel = (effect: ExpectationControl['effect']): string => {
  switch (effect) {
    case 'lowers': return t`Lowers its tested efficacy`;
    case 'upholds': return t`Upholds its tested efficacy`;
    case 'expired': return t`Its latest test has expired`;
    case 'untested': return t`Not tested`;
    case 'not_covered': return t`Does not cover this technique`;
  }
};
