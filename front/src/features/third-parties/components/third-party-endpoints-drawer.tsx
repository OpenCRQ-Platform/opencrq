import type { AssetCategory } from '@app/module/client';
import {
  Combobox,
  ComboboxChips,
  ComboboxClear,
  ComboboxControls,
  ComboboxField,
  ComboboxHelperText,
  ComboboxInput,
  ComboboxLabel,
  ComboboxTrigger,
} from '@filigran/design-system';
import { msg, plural, t } from '@lingui/core/macro';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useDebounce } from 'use-debounce';
import { ComboboxPanel, DrawerForm, DrawerFormActions, FormDrawer, useFormDrawerContext } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { assetNameText, getAssetCategoryLabel } from '../../../utils';

interface EndpointOption {
  id: string,
  name: string | null,
  derivedName: string | null,
  categoryId: AssetCategory,
}

interface EndpointsValues {
  endpoints: Array<EndpointOption>,
}

const SEARCH_DELAY_MS = 300;

const EndpointsForm: FunctionComponent<{ thirdPartyId: string, endpoints: Array<EndpointOption>, hiddenCount: number }> = ({ thirdPartyId, endpoints, hiddenCount }) => {
  const trpc = useTRPC();
  const { closeDrawer } = useFormDrawerContext();
  const [draft, setDraft] = useState('');
  const [search] = useDebounce(draft.trim(), SEARCH_DELAY_MS);
  const form = useForm<EndpointsValues>({ defaultValues: { endpoints } });

  const candidates = useQuery(trpc.thirdParties.searchEndpointCandidates.queryOptions(
    { search: search === '' ? null : search },
    { placeholderData: keepPreviousData },
  ));
  const setEndpoints = useMutation(trpc.thirdParties.setThirdPartyEndpoints.mutationOptions({
    meta: { successMessage: msg`Endpoints saved successfully.` },
    onSuccess: closeDrawer,
  }));
  const unnamed = t`Unnamed asset`;
  const label = (endpoint: EndpointOption) => assetNameText(endpoint, unnamed);

  return (
    <DrawerForm
      form={form}
      onSubmit={(values) => setEndpoints.mutate({ thirdPartyId, supportingAssetIds: values.endpoints.map((endpoint) => endpoint.id) })}
      footer={<DrawerFormActions isPending={setEndpoints.isPending} submitLabel={t`Save`} />}
    >
      <Controller
        control={form.control}
        name="endpoints"
        render={({ field }) => (
          <Combobox
            multiple
            options={candidates.data ?? []}
            value={field.value}
            onValueChange={(next) => field.onChange(Array.isArray(next) ? next : [])}
            inputValue={draft}
            // A pick keeps the search, so several endpoints can be picked among the same results.
            onInputChange={(next, meta) => {
              if (meta.cause !== 'select') {
                setDraft(next);
              }
            }}
            filterOptions={(found) => found}
            loading={draft.trim() !== search || candidates.isFetching}
            getOptionLabel={label}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            renderOption={(endpoint) => (
              <span className="flex min-w-0 items-baseline justify-between gap-3">
                <span className="truncate">{label(endpoint)}</span>
                <span className="shrink-0 text-default-secondary">{getAssetCategoryLabel(endpoint.categoryId)}</span>
              </span>
            )}
            keepInputOnBlur
            labelPosition="top"
          >
            <ComboboxLabel>{t`Endpoints`}</ComboboxLabel>
            <ComboboxField>
              <ComboboxChips />
              <ComboboxInput ref={field.ref} onBlur={field.onBlur} placeholder={t`Search an OpenAEV asset by name`} />
              <ComboboxControls>
                <ComboboxClear aria-label={t`Clear the selection`} />
                <ComboboxTrigger aria-label={t`Toggle the options`} />
              </ComboboxControls>
            </ComboboxField>
            <ComboboxPanel
              listAriaLabel={t`OpenAEV assets found`}
              loadingMessage={t`Searching the assets…`}
              emptyMessage={t`No asset synchronised from OpenAEV matches`}
            />
            <ComboboxHelperText>
              {t`Only assets synchronised from OpenAEV can be endpoints: its post-quantum TLS check tests them.`}
              {hiddenCount > 0 && <> {plural(hiddenCount, { one: 'The endpoint your clearance hides stays as it is.', other: 'The # endpoints your clearance hides stay as they are.' })}</>}
            </ComboboxHelperText>
          </Combobox>
        )}
      />
    </DrawerForm>
  );
};

export const ThirdPartyEndpointsDrawer: FunctionComponent<{
  open: boolean,
  onClose: () => void,
  thirdPartyId: string,
  endpoints: Array<EndpointOption>,
  hiddenCount: number,
}> = ({ open, onClose, thirdPartyId, endpoints, hiddenCount }) => (
  <FormDrawer open={open} onClose={onClose} title={t`Manage the endpoints`}>
    {open && <EndpointsForm thirdPartyId={thirdPartyId} endpoints={endpoints} hiddenCount={hiddenCount} />}
  </FormDrawer>
);
