import { Paper, Text } from '@filigran/design-system';
import type { ColumnDefWithOptionsHeader } from '../legacy-ui';
import type { ReactNode } from 'react';
import { DataTable } from '../legacy-ui';
import { cn } from '../../utils/cn';
import { getDataTableI18nKey } from '../ui/data-table-i18n';

/**
 * Wide enough for a date with its time (`formatDateMinute`) in English, the longest ("Sep 28, 2026, 08:48 PM"),
 * for a list of events laid out with `fixedColumnWidths`.
 */
export const EVENT_DATE_WIDTH = 180;

interface AuditLogTableProps<T extends { id: string }> {
  data: Array<T>,
  columns: Array<ColumnDefWithOptionsHeader<T, unknown>>,
  title: ReactNode,
  onClickRow?: (row: { original: T }) => void,
  headerActions?: ReactNode,
  /** Columns keep their `size`, and one of size -1 takes the rest: for a list whose text can outgrow its column. */
  fixedColumnWidths?: boolean,
}

/**
 * Audit log table: a headerless DataTable inside a Card, used for
 * chronological event / evidence streams. The title and optional action
 * button sit above the card.
 */
export const AuditLogTable = <T extends { id: string }>({
  data,
  columns,
  title,
  onClickRow,
  headerActions,
  fixedColumnWidths,
}: AuditLogTableProps<T>): ReactNode => (
  <div className="space-y-2">
    <div className="flex items-center justify-between">
      <Text variant="content-compact">{title}</Text>
      {headerActions}
    </div>
    <Paper className="p-[16px_24px]">
      <div className={cn('[&_thead]:hidden [&_.twp]:mt-0', fixedColumnWidths === true && '[&_table]:table-fixed')}>
        <DataTable
          i18nKey={getDataTableI18nKey()}
          data={data}
          columns={columns}
          toolbar={<></>}
          onClickRow={onClickRow}
        />
      </div>
    </Paper>
  </div>
);
