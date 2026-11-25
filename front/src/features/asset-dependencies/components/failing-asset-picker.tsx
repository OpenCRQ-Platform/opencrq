import { Combobox, ComboboxControls, ComboboxField, ComboboxInput, ComboboxTrigger } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { ReactElement } from 'react';
import { ComboboxPanel } from '../../../components/shared';
import { filterOptionsByLabel } from '../../../utils';

interface PickableAsset {
  id: string,
  name: string,
}

interface FailingAssetPickerProps<T extends PickableAsset> {
  options: Array<T>,
  label: string,
  onPick: (option: T) => void,
}

/** An asset to make fail, picked by name rather than hit on a drawing whose nodes move. */
export const FailingAssetPicker = <T extends PickableAsset>({ options, label, onPick }: FailingAssetPickerProps<T>): ReactElement => (
  <div className="w-[280px] max-w-full">
    <Combobox
      key={options.length}
      options={options}
      value={null}
      onValueChange={(next) => {
        if (next !== null && !Array.isArray(next)) {
          onPick(next);
        }
      }}
      getOptionLabel={(option) => option.name}
      filterOptions={filterOptionsByLabel((option) => option.name)}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      openOnFocus
    >
      <ComboboxField>
        <ComboboxInput placeholder={label} aria-label={label} />
        <ComboboxControls>
          <ComboboxTrigger aria-label={t`Toggle the options`} />
        </ComboboxControls>
      </ComboboxField>
      <ComboboxPanel emptyMessage={t`No asset found`} listAriaLabel={t`Assets that can fail`} />
    </Combobox>
  </div>
);
