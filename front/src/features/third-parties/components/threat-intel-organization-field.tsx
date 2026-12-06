import {
  Combobox,
  ComboboxClear,
  ComboboxControls,
  ComboboxField,
  ComboboxHelperText,
  ComboboxInput,
  ComboboxLabel,
  ComboboxTrigger,
} from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { FunctionComponent, Ref } from 'react';
import { useState } from 'react';
import { useDebounce } from 'use-debounce';
import { ComboboxPanel } from '../../../components/shared';
import { useTRPC } from '../../../lib';

export interface ThreatIntelOrganization {
  stixId: string,
  name: string,
}

const SEARCH_MIN_LENGTH = 2;
const SEARCH_DELAY_MS = 300;

interface ThreatIntelOrganizationFieldProps {
  value: ThreatIntelOrganization | null,
  onChange: (value: ThreatIntelOrganization | null) => void,
  onBlur?: () => void,
  inputRef?: Ref<HTMLInputElement>,
  error?: string,
}

/** An organization of the threat intelligence mirror, searched on the server by name. */
export const ThreatIntelOrganizationField: FunctionComponent<ThreatIntelOrganizationFieldProps> = ({ value, onChange, onBlur, inputRef, error }) => {
  const trpc = useTRPC();
  const [draft, setDraft] = useState(value?.name ?? '');
  const [search] = useDebounce(draft.trim(), SEARCH_DELAY_MS);
  const searching = search.length >= SEARCH_MIN_LENGTH && search !== value?.name;
  const found = useQuery(trpc.thirdParties.searchThreatIntelOrganizations.queryOptions(
    { search },
    { enabled: searching, placeholderData: keepPreviousData },
  ));
  const options = searching ? (found.data ?? []) : [];
  const awaitingSearch = draft.trim().length >= SEARCH_MIN_LENGTH && draft.trim() !== value?.name && (draft.trim() !== search || found.isFetching);

  return (
    <Combobox
      options={options}
      value={value}
      onValueChange={(next) => onChange(Array.isArray(next) ? null : next)}
      inputValue={draft}
      onInputChange={(next) => setDraft(next)}
      filterOptions={(all) => all}
      loading={awaitingSearch}
      getOptionLabel={(organization) => organization.name}
      isOptionEqualToValue={(a, b) => a.stixId === b.stixId}
      error={error !== undefined}
      labelPosition="top"
    >
      <ComboboxLabel>{t`Threat intelligence organization`}</ComboboxLabel>
      <ComboboxField>
        <ComboboxInput ref={inputRef} onBlur={onBlur} placeholder={t`Search an organization by name`} />
        <ComboboxControls>
          <ComboboxClear aria-label={t`Clear the selection`} />
          <ComboboxTrigger aria-label={t`Toggle the options`} />
        </ComboboxControls>
      </ComboboxField>
      <ComboboxPanel
        listAriaLabel={t`Organizations found`}
        loadingMessage={t`Searching the threat intelligence…`}
        emptyMessage={draft.trim().length < SEARCH_MIN_LENGTH ? t`Type at least two characters of a name` : t`No organization found`}
      />
      <ComboboxHelperText>
        {error ?? t`Threat intelligence naming this organization as a victim tells whether the third party is at risk.`}
      </ComboboxHelperText>
    </Combobox>
  );
};
