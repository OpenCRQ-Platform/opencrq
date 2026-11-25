import { plural } from '@lingui/core/macro';
import type { ColumnGraphSelectionLabels } from '../../components/shared/column-graph';

/** A function, so the words are read after the catalogue of the reader's language is active. */
export const assetGraphSelectionLabels = (): ColumnGraphSelectionLabels => ({
  nodes: (nodeCount) => plural(nodeCount, { one: '# asset', other: '# assets' }),
  links: (linkCount) => plural(linkCount, { one: '# link', other: '# links' }),
  selected: (selectedCount, total) => plural(total, { one: `${selectedCount} of # asset selected`, other: `${selectedCount} of # assets selected` }),
  showHidden: (hiddenCount) => plural(hiddenCount, { one: 'Show the hidden asset (#)', other: 'Show the hidden assets (#)' }),
});

/** For a graph that draws more than assets, such as requirements and the categories under them. */
export const elementGraphSelectionLabels = (): ColumnGraphSelectionLabels => ({
  nodes: (nodeCount) => plural(nodeCount, { one: '# element', other: '# elements' }),
  links: (linkCount) => plural(linkCount, { one: '# link', other: '# links' }),
  selected: (selectedCount, total) => plural(total, { one: `${selectedCount} of # element selected`, other: `${selectedCount} of # elements selected` }),
  showHidden: (hiddenCount) => plural(hiddenCount, { one: 'Show the hidden element (#)', other: 'Show the hidden elements (#)' }),
});
