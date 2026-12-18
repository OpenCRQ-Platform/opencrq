import { plural, t } from '@lingui/core/macro';
import type { CapabilityFunction } from '@app/module/client';
import { formatDate } from '../../../../utils';

/** "Tests prevented", or "Tests detected" on detection: the header of a count of held tests. */
export const testsHeldLabel = (capabilityFunction: CapabilityFunction): string =>
  (capabilityFunction === 'prevent' ? t`Tests prevented` : t`Tests detected`);

/** "Not prevented", or "Not detected": the header of a count of tests that got through. */
export const testsMissedLabel = (capabilityFunction: CapabilityFunction): string =>
  (capabilityFunction === 'prevent' ? t`Not prevented` : t`Not detected`);

/** "4 tests not prevented, last test Dec 16, 2026", each part only where it says something. */
export const missedTestsLine = (capabilityFunction: CapabilityFunction, missed: number, lastTestAt: string | Date | null): string | null => {
  const on = lastTestAt === null ? null : formatDate(lastTestAt);
  if (missed === 0) {
    return on === null ? null : t`Last test ${on}`;
  }
  if (on === null) {
    return capabilityFunction === 'prevent'
      ? plural(missed, { one: '# test not prevented', other: '# tests not prevented' })
      : plural(missed, { one: '# test not detected', other: '# tests not detected' });
  }
  return capabilityFunction === 'prevent'
    ? plural(missed, { one: `# test not prevented, last test ${on}`, other: `# tests not prevented, last test ${on}` })
    : plural(missed, { one: `# test not detected, last test ${on}`, other: `# tests not detected, last test ${on}` });
};
