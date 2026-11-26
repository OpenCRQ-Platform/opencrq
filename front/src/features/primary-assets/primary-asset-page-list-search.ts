import { z } from 'zod';
import { PRIMARY_ASSET_DEPENDENCIES_LIST_SEARCH_DEFAULTS, primaryAssetDependenciesListSearchSchema } from '../asset-dependencies/primary-asset-dependencies-list-search';

export const SECTION_VIEWS = ['list', 'graph'] as const;
export type SectionView = typeof SECTION_VIEWS[number];

const sectionView = z.enum(SECTION_VIEWS).catch('list').default('list');

export const PRIMARY_ASSET_PAGE_LIST_SEARCH_DEFAULTS = {
  ...PRIMARY_ASSET_DEPENDENCIES_LIST_SEARCH_DEFAULTS,
  requirementsView: 'list',
  scenariosView: 'list',
  supportsView: 'list',
  primariesView: 'list',
  impactView: 'list',
  partiesView: 'list',
} as const;

/** Each section of the page keeps its own view, so going back to the page puts every one back. */
export const primaryAssetPageListSearchSchema = primaryAssetDependenciesListSearchSchema.extend({
  requirementsView: sectionView,
  scenariosView: sectionView,
  supportsView: sectionView,
  primariesView: sectionView,
  impactView: sectionView,
  partiesView: sectionView,
});
