import { Checkbox, Dialog, DialogBody, DialogContent, DialogDescription, DialogTitle, SearchField } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Building2, Server } from 'lucide-react';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import type { FailingOption } from '../blast-scenario-utils';
import { MAX_FAILING_ASSETS } from '../blast-radius-utils';
import { failingToggled, searchFailingOptions } from '../blast-scenario-utils';
import { overallLevelColorProperty, overallLevelLabel } from './primary-asset-graph';

interface FailingAssetPickerProps {
  open: boolean,
  onOpenChange: (open: boolean) => void,
  options: ReadonlyArray<FailingOption>,
  failingIds: ReadonlyArray<string>,
  onFailingIdsChange: (ids: Array<string>) => void,
}

const PickerBody: FunctionComponent<Omit<FailingAssetPickerProps, 'open' | 'onOpenChange'>> = ({ options, failingIds, onFailingIdsChange }) => {
  const [search, setSearch] = useState('');
  const { rows, hiddenCount } = searchFailingOptions(options, search);
  const isFull = failingIds.length >= MAX_FAILING_ASSETS;
  const limit = MAX_FAILING_ASSETS;
  const limitNote = t`Up to ${limit} assets can fail at once.`;
  const blockedNote = t`Up to ${limit} failing assets: remove one first`;
  return (
    <>
      <DialogTitle><Trans>Choose the failing assets</Trans></DialogTitle>
      <DialogDescription>{limitNote}</DialogDescription>
      <DialogBody className="flex flex-col gap-3">
        <SearchField
          autoFocus
          fullWidth
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onClear={() => setSearch('')}
          clearLabel={t`Clear the search`}
          placeholder={t`Search by name`}
          aria-label={t`Search the assets that can fail`}
        />
        <ul className="m-0 flex max-h-[min(420px,50vh)] list-none flex-col overflow-y-auto p-0" aria-label={t`Assets that can fail`}>
          {rows.map((option) => {
            const isTicked = failingIds.includes(option.id);
            const isBlocked = isFull && !isTicked;
            const level = overallLevelLabel(option.level);
            return (
              <li key={option.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={isTicked}
                  aria-disabled={isBlocked}
                  className={`flex w-full items-center gap-2 rounded-sm border-0 bg-transparent px-2 py-1.5 text-left hover:bg-hover ${isBlocked ? 'cursor-not-allowed' : ''}`}
                  onClick={() => {
                    if (!isBlocked) {
                      onFailingIdsChange(failingToggled(failingIds, option.id, MAX_FAILING_ASSETS));
                    }
                  }}
                >
                  <Checkbox presentational checked={isTicked} />
                  {option.kind === 'primary'
                    ? <Building2 className="size-4 shrink-0 text-default-secondary" aria-label={t`Primary asset`} />
                    : <Server className="size-4 shrink-0 text-default-secondary" aria-label={t`Supporting asset`} />}
                  {option.kind === 'primary' && (
                    <span
                      className="size-2.5 shrink-0 rounded-[3px] border-2"
                      style={{ borderColor: `var(${overallLevelColorProperty(option.level)})` }}
                      title={level}
                      role="img"
                      aria-label={level}
                    />
                  )}
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className={`truncate txt-sub-content text-default-primary ${isBlocked ? 'opacity-60' : ''}`} title={option.name}>{option.name}</span>
                    {isBlocked && <span className="truncate txt-sub-content text-default-secondary">{blockedNote}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {rows.length === 0 && <p className="m-0 txt-sub-content text-default-secondary"><Trans>No asset found</Trans></p>}
        {hiddenCount > 0 && (
          <p className="m-0 txt-sub-content text-default-secondary">
            {plural(hiddenCount, {
              one: '# more asset: refine your search to find it.',
              other: '# more assets: refine your search to find them.',
            })}
          </p>
        )}
      </DialogBody>
    </>
  );
};

/** The fallback to choosing in the graph: every asset that can fail on one line, a click ticking or unticking it. */
export const FailingAssetPicker: FunctionComponent<FailingAssetPickerProps> = ({ open, onOpenChange, ...body }) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    {open && (
      <DialogContent size="sm" className="top-[12vh] translate-y-0">
        <PickerBody {...body} />
      </DialogContent>
    )}
  </Dialog>
);
