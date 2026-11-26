import { z } from 'zod';
import { focusHopsSchema } from '../../components/shared/column-graph-focus-hops-utils';
import { urlBoolean } from '../../utils/url-boolean';
import { urlSearchText } from '../../utils/url-search-text';

export const GRAPH_VIEW_CHOICES = ['columns', 'layered', 'blast'] as const;

/**
 * What a graph holds in the address beyond its filters. `view` has no default stripped from the
 * address: an explicit choice stays written, so an entry without one is a visit that has not chosen.
 * `centres` are the nodes a focus is centred on. `unfocused` says the reader left the focus a page
 * opens on by itself, which an empty `centres` cannot. `selected` is `node:<id>` or `edge:<id>`.
 */
export const GRAPH_VIEW_SEARCH_SHAPE = {
  view: z.enum(GRAPH_VIEW_CHOICES).optional().catch(undefined),
  centres: z.array(z.coerce.string()).catch([]).default([]),
  unfocused: urlBoolean(false),
  selected: urlSearchText,
};

export const GRAPH_VIEW_SEARCH_DEFAULTS = { centres: [] as Array<string>, unfocused: false, selected: '' } as const;

/**
 * What the graph hooks read and write on any route carrying `GRAPH_VIEW_SEARCH_SHAPE`. `hops` is
 * only written here: each page reads its own, whose default differs.
 */
export const graphViewAddressSchema = z.object({
  ...GRAPH_VIEW_SEARCH_SHAPE,
  failing: z.array(z.uuid()).catch([]).default([]),
  reach: focusHopsSchema('all'),
  hops: focusHopsSchema(),
});
