import { regionsData } from '@app/module/client';
import { compareText } from '@app/utils/text-fold';
import { t } from '@lingui/core/macro';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent, Ref } from 'react';
import { useState } from 'react';
import { MultiSelectField, SingleSelectField } from '../../../components/shared/select-field';
import { useTRPC } from '../../../lib';
import { addRegionToSelection, regionOptionsFrom } from './country-select-utils';

interface CountrySelectProps {
  value: Array<string>,
  onValueChange: (value: Array<string>) => void,
  onBlur?: () => void,
  inputRef?: Ref<HTMLInputElement>,
  label?: string,
  required?: boolean,
  error?: string,
}

const NBSP = ' ';
const REGION_OPTIONS = regionOptionsFrom(regionsData).map((region) => ({
  label: region.depth === 0 ? region.name : `${NBSP.repeat(4)}${region.name}`,
  value: region.name,
}));

export const CountrySelect: FunctionComponent<CountrySelectProps> = ({
  value,
  onValueChange,
  onBlur,
  inputRef,
  label,
  required,
  error,
}) => {
  const trpc = useTRPC();
  const { data: countries } = useQuery(trpc.countries.getCountries.queryOptions());
  // The region field is a one-shot action, so it is remounted empty after each pick.
  const [regionPicks, setRegionPicks] = useState(0);
  const countryOptions = (countries ?? [])
    .toSorted((first, second) => compareText(first.name, second.name))
    .map((country) => ({ label: country.name, value: country.id }));

  return (
    <div className="space-y-2">
      <MultiSelectField
        label={label ?? t`Countries`}
        options={countryOptions}
        value={value}
        onChange={onValueChange}
        onBlur={onBlur}
        inputRef={inputRef}
        required={required}
        error={error}
        placeholder={t`Select countries`}
      />
      <SingleSelectField
        key={regionPicks}
        label={t`Add a region`}
        options={REGION_OPTIONS}
        value={null}
        onChange={(regionName) => {
          if (regionName !== null) {
            onValueChange(addRegionToSelection(value, regionName, regionsData, countries ?? []));
            setRegionPicks((picks) => picks + 1);
          }
        }}
        placeholder={t`Select a continent or a region`}
        clearable={false}
        helperText={t`Adds every country of the region to the selection.`}
      />
    </div>
  );
};
