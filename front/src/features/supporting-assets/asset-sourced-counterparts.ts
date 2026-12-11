import type { AssetCategory } from '@app/module/client';
import type { XtmCounterpart, XtmProduct } from '../xtm/xtm-counterparts';
import type { OpenaevSourceAsset } from './source-external-url';
import { XTM_PRODUCTS } from '../xtm/xtm-counterparts';
import { sourceExternalUrl } from './source-external-url';

/** One source row of an asset, as the asset page and the Assets list both read it. */
export interface SourcedAssetRow extends OpenaevSourceAsset {
  source: string | null,
  sourceAssetId: string,
  reportedCategoryId: AssetCategory,
  reportedName: string | null,
}

/** A connector of the tenant and the base URL its deep links are built on. */
export interface SourcedConnector {
  source: string,
  url: string | null,
}

/**
 * The XTM products an asset came from, each as its source row opens the asset there: a product the
 * asset was reported by is found from that link, whatever a hostname lookup answers (a repository,
 * a package or a web application has no hostname). A product with no deep link is left out, never a
 * dead mark. The asset page's emblems and the Assets list's row marks both read it.
 */
export const assetSourcedCounterparts = (
  sources: ReadonlyArray<SourcedAssetRow>,
  connectors: ReadonlyArray<SourcedConnector> | undefined,
  asset: { key: string | null, name: string | null, objectType: string },
): Partial<Record<XtmProduct, XtmCounterpart>> => {
  const sourced: Partial<Record<XtmProduct, XtmCounterpart>> = {};
  for (const product of XTM_PRODUCTS) {
    const row = sources.find((s) => s.source === product);
    if (!row) {
      continue;
    }
    const connectorUrl = connectors?.find((c) => c.source === product)?.url ?? null;
    const objectUrl = sourceExternalUrl(row.source, row.sourceAssetId, connectorUrl, row.reportedCategoryId, row);
    if (objectUrl !== null) {
      sourced[product] = {
        key: asset.key ?? row.sourceAssetId,
        product,
        objectId: row.sourceAssetId,
        objectType: asset.objectType,
        objectName: row.reportedName ?? asset.name,
        objectUrl,
        facts: [],
      };
    }
  }
  return sourced;
};
