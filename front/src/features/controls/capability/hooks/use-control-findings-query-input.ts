import { useParams } from '@tanstack/react-router';
import type { ControlFindingsQueryInput } from '../utils/control-findings-utils';
import { useUrlListFilters } from '../../../../hooks';
import { controlFindingsListSearchSchema } from '../control-findings-list-search';
import { controlFindingsQueryInput } from '../utils/control-findings-utils';

/** The filters both sub-tabs of a control's Findings tab read from the address, as their queries take them. */
export const useControlFindingsQueryInput = (control: { id: string, layers: ReadonlyArray<{ id: string }> }): ControlFindingsQueryInput => {
  const { organizationId } = useParams({ strict: false });
  const { filters } = useUrlListFilters(controlFindingsListSearchSchema);
  return controlFindingsQueryInput(control, filters, organizationId);
};
