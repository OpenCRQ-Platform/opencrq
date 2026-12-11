import type { AssetCategory } from '@app/module/client';
import { CATALOGUE_EDGE_FUNCTIONS } from '@app/module/client';
import type { FunctionComponent } from 'react';
import { getAssetCategoryLabel } from '../../../utils';
import { TechniqueReadingDrawer } from './technique-reading-drawer';
import { useAssetTechniqueReadings } from './use-asset-technique-readings';

interface AssetTechniqueReadingDrawerProps {
  supportingAssetId: string,
  categoryId: AssetCategory,
  assetName: string,
  /** Kept while the drawer closes, so its body does not empty mid-slide. */
  mitreTechniqueId: string | null,
  open: boolean,
  onClose: () => void,
}

/** The reading drawer of one technique on one asset, as its TTP tab opens it with every function counted. */
export const AssetTechniqueReadingDrawer: FunctionComponent<AssetTechniqueReadingDrawerProps> = ({
  supportingAssetId,
  categoryId,
  assetName,
  mitreTechniqueId,
  open,
  onClose,
}) => {
  const { techniques, findingsById } = useAssetTechniqueReadings(categoryId, supportingAssetId, CATALOGUE_EDGE_FUNCTIONS);
  const technique = mitreTechniqueId === null ? null : techniques.find((candidate) => candidate.id === mitreTechniqueId) ?? null;
  return (
    <TechniqueReadingDrawer
      technique={technique}
      open={open}
      assetName={assetName}
      categoryLabel={getAssetCategoryLabel(categoryId)}
      supportingAssetId={supportingAssetId}
      findingsById={findingsById}
      onClose={onClose}
    />
  );
};
