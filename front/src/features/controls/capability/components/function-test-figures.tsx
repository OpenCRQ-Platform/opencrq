import { Paper, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Plural, Trans } from '@lingui/react/macro';
import type { CapabilityFunction } from '@app/module/client';
import type { FunctionComponent, ReactNode } from 'react';
import type { CapabilityEdge } from '../types/capability';
import type { ProvenPosture } from '../utils/validation-summary-utils';
import { formatNumber } from '../../../../utils';
import { ProofMeter } from '../ui/proof-meter';
import { missedTestsLine, testsHeldLabel } from '../ui/function-test-text';
import { measuredPosture } from '../utils/function-posture-utils';
import { coveredTechniquesForFunction } from '../utils/technique-matrix-utils';
import { formatBoundedRate } from '../utils/validation-summary-utils';

const Tile: FunctionComponent<{ label: string, children: ReactNode }> = ({ label, children }) => (
  <Paper elevation={2} padding={16} className="flex min-w-0 flex-col gap-1.5">
    <Text as="span" variant="content-caption" className="uppercase text-default-secondary">{label}</Text>
    {children}
  </Paper>
);

const Caption: FunctionComponent<{ children: ReactNode }> = ({ children }) => (
  <Text variant="content-compact" className="text-default-secondary">{children}</Text>
);

interface FunctionTestFiguresProps {
  capabilityFunction: CapabilityFunction,
  /** Every edge of the control: the figures keep only the ones of its own function. */
  edges: Array<CapabilityEdge>,
  /** Absent when nothing can be measured: the figures then state the credited perimeter alone. */
  posture?: ProvenPosture,
  notDeployedOnScope: boolean,
  /** The hosts the function's tests reached, undefined while they load. */
  assetsTested: number | undefined,
}

/**
 * A function's tests counted together across the assets: what held of every open test, how much of
 * the credited perimeter was tested, and on how many assets.
 */
export const FunctionTestFigures: FunctionComponent<FunctionTestFiguresProps> = ({
  capabilityFunction,
  edges,
  posture,
  notDeployedOnScope,
  assetsTested,
}) => {
  const covered = coveredTechniquesForFunction(edges, capabilityFunction).length;
  const measured = measuredPosture(posture, notDeployedOnScope);

  if (measured === null) {
    return (
      <Tile label={t`Techniques covered`}>
        <Text as="span" variant="title-md" className="tabular-nums">{formatNumber(covered)}</Text>
        {notDeployedOnScope && <Caption><Trans>Not deployed on this scope</Trans></Caption>}
      </Tile>
    );
  }

  const { heldTests, tests, tested, credited } = measured;
  const rate = formatBoundedRate(measured.successRate);
  const missedLine = missedTestsLine(capabilityFunction, measured.missed, measured.latestProofAt);
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
      <Tile label={testsHeldLabel(capabilityFunction)}>
        {tests === 0
          ? (
            <>
              <Text as="span" variant="title-md"><Trans>No test</Trans></Text>
              <Caption><Trans>No open test reached this function.</Trans></Caption>
            </>
          )
          : (
            <>
              <Text as="span" variant="title-md" className="tabular-nums">
                <Trans>{heldTests} <span className="text-default-secondary">of {tests}</span></Trans>
              </Text>
              <ProofMeter ratio={measured.successRate} tone={measured.tone} />
              <Caption><Trans>Success rate {rate}, every open test on every asset counted once</Trans></Caption>
            </>
          )}
      </Tile>
      <Tile label={t`Proof coverage`}>
        <Text as="span" variant="title-md" className="tabular-nums">
          <Trans>{tested} <span className="text-default-secondary">of <Plural value={credited} one="# technique" other="# techniques" /></span></Trans>
        </Text>
        <ProofMeter ratio={measured.coverageRate} tone="coverage" />
        <Caption><Trans>Techniques tested / credited</Trans></Caption>
      </Tile>
      <Tile label={t`Assets tested`}>
        {assetsTested !== undefined && <Text as="span" variant="title-md" className="tabular-nums">{formatNumber(assetsTested)}</Text>}
        {missedLine !== null && <Caption>{missedLine}</Caption>}
      </Tile>
    </div>
  );
};
