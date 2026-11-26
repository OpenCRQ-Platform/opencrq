import { z } from 'zod';
import { urlSearchText } from '../../utils';

export const INTERESTED_PARTIES_LIST_SEARCH_DEFAULTS = { search: '' } as const;

export const interestedPartiesListSearchSchema = z.object({
  search: urlSearchText,
});
