import { Button, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent, ReactNode } from 'react';

interface DataPageToolbarProps {
  leftHeaderContent?: ReactNode,
  dataLength?: number,
  /** The whole list's count while a search or a filter narrows it, so the count reads "n of N". */
  totalLength?: number,
  pagination?: ReactNode,
  viewToggle?: ReactNode,
  headerActions?: ReactNode,
  onCreate?: () => void,
  /** After the Create label, to flag a create that is not offered as usual (an Enterprise Edition chip). */
  createEndIcon?: ReactNode,
}

export const DataPageToolbar: FunctionComponent<DataPageToolbarProps> = ({
  leftHeaderContent,
  dataLength,
  totalLength,
  pagination,
  viewToggle,
  headerActions,
  onCreate,
  createEndIcon,
}) => (
  <div className="flex flex-wrap items-center justify-between gap-2">
    {leftHeaderContent && <div className="flex flex-wrap items-center gap-2">{leftHeaderContent}</div>}
    <div className="ml-auto flex items-center gap-2">
      {dataLength !== undefined && (
        <Text variant="content-compact" className="text-default-secondary">
          <strong>
            {totalLength === undefined
              ? t({ message: plural(dataLength, { one: '# entity', other: '# entities' }) })
              : t({ message: plural(totalLength, { one: `${dataLength} of # entity`, other: `${dataLength} of # entities` }) })}
          </strong>
        </Text>
      )}
      {pagination}
      {viewToggle}
      {headerActions}
      {onCreate && (
        <Button onClick={onCreate} endIcon={createEndIcon}>
          <Trans>Create</Trans>
        </Button>
      )}
    </div>
  </div>
);
