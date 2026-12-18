import { t } from '@lingui/core/macro';
import type { CapabilityFunction } from '@app/module/client';
import type { FunctionComponent } from 'react';
import type { CapabilityDetail } from '../types/capability';
import { DashboardGroup } from '../../../../components/shared';
import { useFunctionPostures } from '../hooks/use-function-postures';
import { useTestedAssets } from '../hooks/use-tested-assets';
import { measuredPosture } from '../utils/function-posture-utils';
import { FUNCTION_TILE_TONE } from '../utils/technique-matrix-utils';
import { CapabilityTechniquesMatrix } from './capability-techniques-matrix';
import { FunctionTestFigures } from './function-test-figures';
import { TestedAssetsTable } from './tested-assets-table';

interface CapabilityFunctionTabProps {
  /** The route's loaded control: figures and matrix must read one source, which a technique change refreshes. */
  capability: CapabilityDetail,
  capabilityFunction: CapabilityFunction,
  /** The external id of the technique whose drawer is open, from the page's address. */
  openTechnique: string | undefined,
  onOpenTechnique: (techniqueExternalId: string | undefined) => void,
}

export const CapabilityFunctionTab: FunctionComponent<CapabilityFunctionTabProps> = ({
  capability,
  capabilityFunction,
  openTechnique,
  onOpenTechnique,
}) => {
  const { postureOf, notDeployedOnScope } = useFunctionPostures(capability);
  const posture = postureOf(capabilityFunction);
  const isMeasured = measuredPosture(posture, notDeployedOnScope) !== null;
  const testedAssets = useTestedAssets(capability.id, capabilityFunction, isMeasured);
  const isPrevention = capabilityFunction === 'prevent';
  return (
    <div className="flex flex-col gap-4">
      <DashboardGroup
        icon={isPrevention ? 'shield' : 'eye'}
        tone={FUNCTION_TILE_TONE[capabilityFunction]}
        title={isPrevention ? t`Prevention` : t`Detection`}
      >
        <FunctionTestFigures
          capabilityFunction={capabilityFunction}
          edges={capability.edges}
          posture={posture}
          notDeployedOnScope={notDeployedOnScope}
          assetsTested={testedAssets.data?.total}
        />
      </DashboardGroup>
      {isMeasured && <TestedAssetsTable capabilityFunction={capabilityFunction} query={testedAssets} />}
      <CapabilityTechniquesMatrix
        capabilityId={capability.id}
        controlExternalId={capability.externalId}
        edges={capability.edges}
        capabilityFunction={capabilityFunction}
        layerLinks={capability.layerLinks}
        hasLayers={capability.layers.length > 0}
        openTechnique={openTechnique}
        onOpenTechnique={onOpenTechnique}
      />
    </div>
  );
};
