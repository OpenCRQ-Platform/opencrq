/*
 * Vendored from @filigran/ui 1.6.13 (Apache-2.0, Copyright Filigran SAS):
 * https://github.com/FiligranHQ/filigran-ui, packages/filigran-ui/src/components/clients/data-table.tsx at bef2890.
 * A stopgap kept until a Filigran Design System component replaces it.
 */

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import type { DragEndEvent } from '@dnd-kit/core';
import { restrictToHorizontalAxis } from '@dnd-kit/modifiers'
import {
  arrayMove,
  horizontalListSortingStrategy,
  SortableContext,
  useSortable,
} from '@dnd-kit/sortable'
import type { Transform } from '@dnd-kit/utilities';
import { flexRender } from '@tanstack/react-table'
import type { RowData, SortDirection, StringOrTemplateHeader, TableState } from '@tanstack/react-table';
import {
  getCoreRowModel,
  useLegacyTable,
} from '@tanstack/react-table/legacy'
import type {
  LegacyCell as Cell,
  LegacyColumn as Column,
  LegacyColumnDef as ColumnDef,
  LegacyFeatures,
  LegacyHeader as Header,
  LegacyReactTable as ReactTableType,
  LegacyRow as Row,
  LegacyTable as TableType,
  LegacyTableOptions as TableOptions,
} from '@tanstack/react-table/legacy';
import {
  createContext,
  useCallback,
  useContext,
  useId,
  useImperativeHandle, useMemo, useState,
} from 'react'
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import { Text } from '@filigran/design-system';
import {
  ArrowNextIcon,
  ArrowPreviousIcon, CloseIcon,
  DragIndicatorIcon,
  KeyboardArrowDownIcon,
  KeyboardArrowUpIcon, MoreVertIcon,
  TableTuneIcon,
  VisibilityOffIcon,
} from './icons'
import { cn, fixedForwardRef } from './utils'
import { Button } from './button'
import { Skeleton } from './skeleton'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from './dropdown-menu'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './table'
import { Checkbox } from './checkbox'

type ColumnDefWithOptionsHeader<TData extends RowData, TValue = unknown> = ColumnDef<TData, TValue> & {
  optionsHeader?: StringOrTemplateHeader<LegacyFeatures, TData, TValue>,
}

interface DataTableProps<TData extends RowData & { id: string }, TValue> {
  columns: Array<ColumnDefWithOptionsHeader<TData, TValue>>,
  data: Array<TData>,
  toolbar?: ReactNode,
  tableState?: Partial<TableState<LegacyFeatures>>,
  tableOptions?: Partial<TableOptions<TData>>,
  onClickRow?: (row: Row<TData>) => void,
  isLoading?: boolean,
  i18nKey?: Partial<DatatableI18nKey>,
  onResetTable?: () => void,
  sticky?: boolean,
  selectionOptions?: DataTableSelectionConfig<TData>,
}

interface DatatableI18nKey {
  'Rows per page': string,
  'Manage columns visibility': string,
  Asc: string,
  Desc: string,
  Hide: string,
  'Go to first page': string,
  'Go to previous page': string,
  'Go to next page': string,
  'Go to last page': string,
  Columns: string,
  'Reset table': string,
}
const defaultI18nKey: DatatableI18nKey = {
  'Rows per page': 'Rows per page',
  'Manage columns visibility': 'Manage columns visibility',
  Asc: 'Asc',
  Desc: 'Desc',
  Hide: 'Hide',
  'Go to first page': 'Go to first page',
  'Go to previous page': 'Go to previous page',
  'Go to next page': 'Go to next page',
  'Go to last page': 'Go to last page',
  Columns: 'Columns',
  'Reset table': 'Reset table',
}

interface TableContextProps<TData extends RowData> {
  table: ReactTableType<TData>,
  t_i18n: (key: string) => string,
  onResetTable?: () => void,
  selectionHandlers?: DataTableSelectionHandlers<TData>,
}

const TableContext = createContext<TableContextProps<any>>({
  table: {} as ReactTableType<any>,
  t_i18n: (key) => key,
  onResetTable: () => {},
  selectionHandlers: undefined,
})

function getTransformString({ x, y }: Transform) {
  return `translate(${x}px, ${y}px)`
}

const DefaultToolbar = () => (
  <div className="flex items-center justify-end">
    <DataTableHeadBarOptions />
  </div>
)

const DataTableSelectColumnVisibility = () => {
  const { table, t_i18n, onResetTable } = useContext(TableContext)

  const onClickResetTable = useCallback(() => {
    table.reset()
    if (onResetTable) {
      onResetTable()
    }
  }, [])

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-9 rounded-none shrink-0"
          aria-label={t_i18n('Manage columns visibility')}>
          <TableTuneIcon className="h-[1.125rem] w-[1.125rem] text-filigran-brand-primary" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => onClickResetTable()}>
          {t_i18n('Reset table')}
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>{t_i18n('Columns')}</DropdownMenuSubTrigger>
          <DropdownMenuPortal>
            <DropdownMenuSubContent>
              {table
                .getAllColumns()
                .filter((column) => column.getCanHide())
                .map((column) => (
                  <DropdownMenuCheckboxItem
                    key={column.id}
                    className="capitalize"
                    checked={column.getIsVisible()}
                    onCheckedChange={(value) =>
                      column.toggleVisibility(!!value)
                    }>
                    {column.id}
                  </DropdownMenuCheckboxItem>
                ))}
            </DropdownMenuSubContent>
          </DropdownMenuPortal>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            {t_i18n('Rows per page')}
          </DropdownMenuSubTrigger>
          <DropdownMenuPortal>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup
                value={String(table.getState().pagination.pageSize)}
                onValueChange={(pageSize) =>
                  table.setPageSize(Number(pageSize))
                }>
                {[50, 100, 200, 300, 500].map((pageSize) => (
                  <DropdownMenuRadioItem
                    value={String(pageSize)}
                    key={pageSize}>
                    {pageSize}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuPortal>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const SortIcon = ({ sortState }: { sortState: SortDirection | false }) => {
  const iconMapping = {
    desc: (
      <KeyboardArrowDownIcon className="ml-2 size-3 text-default-secondary" />
    ),
    asc: <KeyboardArrowUpIcon className="ml-2 size-3 text-default-secondary" />,
    default: null,
  }

  if (sortState === false) {
    return iconMapping.default
  }

  return iconMapping[sortState] || iconMapping.default
}

const DataTableOptionsHeader = <TData extends RowData, TValue>({
  column,
  menuItems,
  className,
}: {
  column: Column<TData, TValue>,
  menuItems?: ReactNode,
  className?: string,
}) => {
  const { t_i18n } = useContext(TableContext)

  if(!column.getCanSort() && !column.getCanHide() && !menuItems) {
    return null;
  }
  return (
    <div className={className}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="w-6 text-default-secondary">
            <MoreVertIcon className="size-4"/>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {column.getCanSort() && (
            <>
              <DropdownMenuItem onClick={() => column.toggleSorting(false)}>
                <KeyboardArrowUpIcon className="mr-2 size-3 text-default-secondary" />
                {t_i18n('Asc')}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => column.toggleSorting(true)}>
                <KeyboardArrowDownIcon className="mr-2 size-3 text-default-secondary" />
                {t_i18n('Desc')}
              </DropdownMenuItem>
            </>
          )}
          {(menuItems || (column.getCanHide() && column.getCanSort())) && (
            <DropdownMenuSeparator />
          )}

          {column.getCanHide() && (
            <DropdownMenuItem onClick={() => column.toggleVisibility(false)}>
              <VisibilityOffIcon className="mr-2 h-4 w-4 text-default-secondary" />
              {t_i18n('Hide')}
            </DropdownMenuItem>
          )}
          {menuItems}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
const DraggableTableHeader = <TData extends RowData, TValue>({
  header,
  sticky,
}: {
  header: Header<TData, TValue>,
  sticky: boolean,
}) => {
  const { attributes, isDragging, listeners, setNodeRef, transform } =
    useSortable({
      id: header.column.id,
    })

  const thStyles = useMemo(() => {
    const styles: Record<string, string | number> = {
      transform: transform ? getTransformString(transform) : '',
    }
    const size = header.getSize()
    // if size is -1, it means the column has no size and will expand to fit the available space
    if (size !== -1) {
      styles.minWidth = size
      styles.width = size
    }
    return styles
  }, [header, transform])

  const optionsHeader = (header.column.columnDef as ColumnDefWithOptionsHeader<TData, TValue>).optionsHeader;

  return (
    <TableHead
      key={header.id}
      colSpan={header.colSpan}
      className={cn(
        'transition-width truncate group z-10 whitespace-nowrap opacity-100 transition-transform duration-200 ease-in-out top-0 bg-elevation-heading normal-case',
        isDragging && 'z-10 bg-elevation-highlight opacity-80',
        sticky && 'sticky',
      )}
      ref={setNodeRef}
      style={thStyles}>
      {!header.column.getIsPinned() && (
        <button
          type="button"
          className={cn(
            'cursor-grab opacity-0 focus:opacity-100 group-hover:opacity-100 absolute left-0 top-0 bottom-0 w-4 text-default-secondary',
            isDragging && 'cursor-grabbing',
          )}
          {...attributes}
          {...listeners}>
          <DragIndicatorIcon className="size-3" />
        </button>
      )}
      <div
        className={cn('flex items-center justify-between', sticky && 'h-full')}>
        {header.isPlaceholder ? null : (
          <span
            className={
              cn(
                'flex items-center',
                header.column.getCanSort() &&
                'cursor-pointer select-none',
              )}
            onClick={header.column.getToggleSortingHandler()}
          >
            {flexRender(
              header.column.columnDef.header,
              header.getContext(),
            )}
            <SortIcon sortState={header.column.getIsSorted()}/>
          </span>
        )}
        <div className="opacity-0 group-hover:opacity-100">
          {
            optionsHeader ? flexRender(optionsHeader, header.getContext()) :
              <DataTableOptionsHeader
                column={header.column}
              />
          }
        </div>

      </div>
      {header.column.getCanResize() && (
        <div
          onDoubleClick={() => header.column.resetSize()}
          onMouseDown={header.getResizeHandler()}
          onTouchStart={header.getResizeHandler()}
          className={cn(
            'absolute right-0 top-0 bottom-0 flex justify-center w-2 cursor-col-resize select-none opacity-0',
            header.column.getIsResizing() && 'opacity-100',
            !isDragging && 'group-hover:opacity-100',
          )}
        >
          <span className="w-[0.125rem] h-full bg-filigran-brand-primary"/>
        </div>
      )}
    </TableHead>
  )
}

// eslint-disable-next-line @stylistic/comma-dangle -- a generic arrow function in TSX needs this comma
const DragAlongCell = <TData extends RowData,>({
  cell,
}: {
  cell: Cell<TData, unknown>,
  isLoading?: boolean,
}) => {
  const { isDragging, setNodeRef, transform } = useSortable({
    id: cell.column.id,
  })
  return (
    <TableCell
      key={cell.id}
      ref={setNodeRef}
      style={{
        maxWidth: cell.column.getSize(),
        width: cell.column.getSize(),
        transform: transform ? getTransformString(transform) : '',
      }}
      className={cn(
        'transition-width truncate group relative z-0 opacity-100 transition-transform duration-200 ease-in-out',
        isDragging && 'z-10 opacity-80',
      )}>
      <>{flexRender(cell.column.columnDef.cell, cell.getContext())}</>
    </TableCell>
  )
}

const DataTableHeadBarOptions = () => {
  const { table, t_i18n } = useContext(TableContext)
  const pageIndex = table.getState().pagination.pageIndex
  const pageSize = table.getState().pagination.pageSize
  return (
    <>
      <div className="shrink-0 box-border inline-flex h-9 items-center rounded border border-elevation-default">
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-9 rounded-none"
          onClick={() => table.previousPage()}
          disabled={!table.getCanPreviousPage()}
          aria-label={t_i18n('Go to previous page')}>
          <ArrowPreviousIcon className="size-3 text-filigran-brand-primary" />
        </Button>
        <Text as="div" variant="content-compact" className="px-2 text-default-secondary">
          <span className="text-default-primary">
            {table.getRowCount() > 0 ? pageIndex * pageSize + 1 : 0}
            {' - '}
            {Math.min((pageIndex + 1) * pageSize, table.getRowCount())}
          </span>{' '}
          / {table.getRowCount()}
        </Text>
        <Button
          variant="ghost"
          size="icon"
          className="h-9 w-9 rounded-none"
          onClick={() => table.nextPage()}
          disabled={!table.getCanNextPage()}
          aria-label={t_i18n('Go to next page')}>
          <ArrowNextIcon className="size-3 text-filigran-brand-primary" />
        </Button>

        <DataTableSelectColumnVisibility />
      </div>
    </>
  )
}

// eslint-disable-next-line @stylistic/comma-dangle -- a generic arrow function in TSX needs this comma
const LoadingRows = <TData extends RowData,>({ table }: { table: TableType<TData> }) => (
  <>
    {Array(30)
      .fill({})
      .map((_, index) => (
        <LoadingRow
          key={index}
          table={table}
        />
      ))}
  </>
)

// eslint-disable-next-line @stylistic/comma-dangle -- a generic arrow function in TSX needs this comma
const LoadingRow = <TData extends RowData,>({ table }: { table: TableType<TData> }) => (
  <>
    {table.getHeaderGroups().map((headerGroup) => (
      <TableRow
        className="hover:bg-inherit"
        key={headerGroup.id}>
        {headerGroup.headers.map((_, index) => (
          <TableCell key={index}>
            <Skeleton className="h-4 w-full" />
          </TableCell>
        ))}
      </TableRow>
    ))}
  </>
)

export interface SelectionState {
  selectAll: boolean,
  selectedIds: Set<string>,
  excludedIds: Set<string>,
}

export interface DataTableSelectionHandlers<TData extends RowData> {
  isRowSelected: (row: Row<TData>) => boolean,
  toggleRow: (row: Row<TData>) => void,
  toggleSelectAll: () => void,
  getSelectionCount: (table: TableType<TData>, totalCount?: number) => number,
  clearSelection: () => void,
  isAllSelected: (table: TableType<TData>) => boolean,
  isSomeSelected: (table: TableType<TData>) => boolean,
}

export function useRowSelection<TData extends RowData>(selection: SelectionState, setSelection: Dispatch<SetStateAction<SelectionState>>): DataTableSelectionHandlers<TData> {

  const isRowSelected = useCallback(
    (row: Row<TData>): boolean => {
      if (!row.getCanSelect()) {
        return false;
      }
      return selection.selectAll
        ? !selection.excludedIds.has(row.id)
        : selection.selectedIds.has(row.id);
    },
    [selection.selectAll, selection.excludedIds, selection.selectedIds],
  );

  const toggleRow = useCallback((row: Row<TData>): void => {
    if (!row.getCanSelect()) {
      return;
    }
    setSelection((prev) => {
      const key = prev.selectAll ? 'excludedIds' : 'selectedIds';
      const newSet = new Set(prev[key]);
      newSet.has(row.id) ? newSet.delete(row.id) : newSet.add(row.id);
      return { ...prev, [key]: newSet };
    });
  }, []);

  const toggleSelectAll = useCallback((): void => {
    setSelection((prev) => ({
      selectAll: !prev.selectAll,
      selectedIds: new Set<string>(),
      excludedIds: new Set<string>(),
    }));
  }, []);

  const getSelectionCount = useCallback(
    (table: TableType<TData>, totalCount?: number): number => {
      const selectableRows = table.getRowModel().rows.filter((r) => r.getCanSelect());
      const selectableCount = totalCount ?? selectableRows.length;
      if (selection.selectAll) {
        return selectableCount - selection.excludedIds.size;
      }
      return selection.selectedIds.size;
    },
    [selection.selectAll, selection.excludedIds.size, selection.selectedIds.size],
  );

  const clearSelection = useCallback((): void => {
    setSelection({
      selectAll: false,
      selectedIds: new Set<string>(),
      excludedIds: new Set<string>(),
    });
  }, []);

  const isAllSelected = useCallback(
    (table: TableType<TData>): boolean => {
      const selectableRows = table.getRowModel().rows.filter((r) => r.getCanSelect());
      const selectableCount = selectableRows.length;

      if (selectableCount === 0) {
        return false;
      }

      if (selection.selectAll) {
        return selection.excludedIds.size === 0;
      }
      return selection.selectedIds.size === selectableCount;
    },
    [selection.selectAll, selection.excludedIds.size, selection.selectedIds.size],
  );

  const isSomeSelected = useCallback(
    (table: TableType<TData>): boolean => {
      const selectableRows = table.getRowModel().rows.filter((r) => r.getCanSelect());
      const selectableCount = selectableRows.length;

      if (selectableCount === 0) {
        return false;
      }

      if (selection.selectAll) {
        // Some selected if we have exclusions but not all are excluded
        return selection.excludedIds.size > 0 && selection.excludedIds.size < selectableCount;
      }
      // Some selected if we have selections but not all are selected
      return selection.selectedIds.size > 0 && selection.selectedIds.size < selectableCount;
    },
    [selection.selectAll, selection.excludedIds.size, selection.selectedIds.size],
  );

  return {
    isRowSelected,
    toggleRow,
    toggleSelectAll,
    getSelectionCount,
    clearSelection,
    isAllSelected,
    isSomeSelected,
  };
}

interface SelectionHeaderProps {
  totalSelectableCount?: number,
  actions?: (props: {
    selectionState: SelectionState,
  }) => ReactNode,
  selectionState: SelectionState,
}

const DefaultSelectionHeader =
  ({ totalSelectableCount, actions, selectionState }: SelectionHeaderProps)=> {
    const { table, selectionHandlers } = useContext(TableContext);

    if (! selectionHandlers) {
      return null;
    }

    const selectedCount = selectionHandlers.getSelectionCount(table, totalSelectableCount) || 0;
    return ( <div
      className={cn(
        'flex justify-between items-center w-full pl-4',
        'transition-all duration-200 ease-in-out',
        selectedCount > 0
          ? 'bg-elevation-hover py-3 h-12 mt-4 mb-2'
          : 'h-0 overflow-hidden',
      )}>
      <div>
        <div className="flex items-center gap-2">
          <span className="text-sm font-normal lowercase">
            {`${selectedCount} selected`}
          </span>
          <Button
            variant="ghost-primary"
            size="icon"
            className="h-5 w-5"
            onClick={selectionHandlers.clearSelection}
            title="Clear selection">
            <CloseIcon className="h-2 w-2"/>
          </Button>
        </div>
      </div>
      { actions &&
      <div className="pr-0">
        <div className="flex items-center justify-end gap-1 px-4">
          {actions({
            selectionState,
          })}
        </div>
      </div>}
    </div>);
  }

export function createDefaultSelectionColumn<TData extends RowData>(
): ColumnDefWithOptionsHeader<TData, unknown> {
  return {
    id: 'select',
    size: 40,
    header: ({ table }) => {
      const { selectionHandlers } = useContext(TableContext) as TableContextProps<TData>;
      if (! selectionHandlers) {
        return null;
      }
      return (
        <Checkbox
          className="flex bg-elevation-heading"
          checked={
            selectionHandlers.isAllSelected(table)
              ? true
              : selectionHandlers.isSomeSelected(table)
                ? 'indeterminate'
                : false
          }
          onCheckedChange={() => selectionHandlers.toggleSelectAll()}
          aria-label="Select all"
        />
      )
    },
    cell: ({ row }) => {
      const { selectionHandlers } = useContext(TableContext) as TableContextProps<TData>;
      if (!selectionHandlers) {
        return null;
      }
      return (
        <Checkbox
          className="flex bg-elevation-heading"
          checked={selectionHandlers.isRowSelected(row)}
          onClick={(e) => e.stopPropagation()}
          onCheckedChange={() => selectionHandlers.toggleRow(row)}
          aria-label="Select row"
        />
      )
    },
    enableSorting: false,
    enableHiding: false,
    enableResizing: false,
  };
}

export interface DataTableSelectionConfig<TData extends RowData> {
  createSelectionColumn?: boolean,
  totalSelectableCount?: number,
  selectionState?: {
    state: SelectionState,
    onSelectionChange: Dispatch<SetStateAction<SelectionState>>,
  },
  handlers?: {
    isRowSelected?: (row: Row<TData>) => boolean,
    toggleRow?: (row: Row<TData>) => void,
    toggleSelectAll?: () => void,
    getSelectionCount?: (table: TableType<TData>, totalCount?: number) => number,
    clearSelection?: () => void,
    isAllSelected?: (table: TableType<TData>) => boolean,
    isSomeSelected?: (table: TableType<TData>) => boolean,
  },
  selectionHeader?: {
    custom?: (props: {
      selectionState: SelectionState,
    }) => ReactNode,
    actions?: (props: {
      selectionState: SelectionState,
    }) => ReactNode,
  },
}

function GenericDataTable<TData extends RowData & { id: string }, TValue>(
  {
    columns,
    data,
    tableState,
    tableOptions,
    toolbar,
    onClickRow,
    isLoading = false,
    i18nKey,
    onResetTable,
    sticky = false,
    selectionOptions,
  }: DataTableProps<TData, TValue>,
  ref?: any,
) {
  if (selectionOptions && selectionOptions?.createSelectionColumn !== false) {
    columns.unshift(createDefaultSelectionColumn<TData>() as ColumnDefWithOptionsHeader<TData, TValue>);
    if (!tableState) {
      tableState = {};
    }
    if (!tableState.columnPinning) {
      tableState.columnPinning = { start: [], end: [] };
    }
    const start = tableState.columnPinning.start ?? [];
    tableState.columnPinning.start = [
      'select',
      ...start.filter((c) => c !== 'select'),
    ];
  }

  const [columnOrder, setColumnOrder] = useState<Array<string>>(() =>
    columns.map((c) => c.id!),
  )

  const t_i18n = (key: string): string => {
    const mergeI18n: { [index: string]: string } = { ...defaultI18nKey, ...i18nKey }
    return mergeI18n[key] || key
  }
  // useLegacyTable reads the get*RowModel options once, on the first render: a row model option switched
  // on after mount is ignored.
  const table = useLegacyTable({
    data,
    columns: columns as Array<ColumnDef<TData, unknown>>,
    columnResizeMode: 'onChange',
    getCoreRowModel: getCoreRowModel(),
    onColumnOrderChange: setColumnOrder,
    getRowId: (c) => c.id,
    state: {
      columnOrder,
      ...tableState,
    },
    defaultColumn: {
      minSize: -1,
    },
    ...tableOptions,
  })

  useImperativeHandle(ref, () => table)
  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    if (active && over && active.id !== over.id) {
      table.setColumnOrder((columnOrder) => {
        const oldIndex = columnOrder.indexOf(active.id as string)
        const newIndex = columnOrder.indexOf(over.id as string)
        return arrayMove(columnOrder, oldIndex, newIndex) // this is just a splice util
      })
    }
  }

  const sensors = useSensors(
    useSensor(MouseSensor, {}),
    useSensor(TouchSensor, {}),
    useSensor(KeyboardSensor, {}),
  )
  const id = useId()
  const [selection, setSelection] = useState<SelectionState>({
    selectAll: false,
    selectedIds: new Set<string>(),
    excludedIds: new Set<string>(),
  });
  const selectionState = selectionOptions?.selectionState?.state ?? selection;
  const defaultSelectionHandlers = useRowSelection(
    selectionState,
    selectionOptions?.selectionState?.onSelectionChange ?? setSelection,
  );

  const selectionHandlers = {
    ...defaultSelectionHandlers,
    ...selectionOptions?.handlers,
  }

  const defaultSelectionHeader = <DefaultSelectionHeader
    totalSelectableCount={selectionOptions?.totalSelectableCount}
    actions={selectionOptions?.selectionHeader?.actions}
    selectionState={selectionState} />;
  return (
    <TableContext.Provider value={{ table, t_i18n, onResetTable, selectionHandlers: selectionHandlers } as TableContextProps<any>}>
      {toolbar ? <>{toolbar}</> : <DefaultToolbar />}
      <DndContext
        id={id}
        collisionDetection={closestCenter}
        modifiers={[restrictToHorizontalAxis]}
        onDragEnd={handleDragEnd}
        sensors={sensors}>
        {/* do not remove twp, the class is used to isolate preflight style */}
        <div className="twp mt-3 sm:mt-4">
          {selectionOptions && (selectionOptions.selectionHeader?.custom ? <>{selectionOptions.selectionHeader.custom}</> : <>{defaultSelectionHeader}</>)}
          <Table
            style={{ width: table.getCenterTotalSize() }}
            sticky={sticky}>
            <TableHeader className="[&_tr]:border-b">
              {table.getHeaderGroups().map((headerGroup) => (
                <TableRow
                  className="hover:bg-inherit"
                  key={headerGroup.id}>
                  <SortableContext
                    items={table.getState().columnOrder}
                    strategy={horizontalListSortingStrategy}>
                    {headerGroup.headers.map((header) => (
                      <DraggableTableHeader
                        key={header.id}
                        header={header}
                        sticky={sticky}
                      />
                    ))}
                  </SortableContext>
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              <>{isLoading && <LoadingRows table={table} />}</>
              {!isLoading &&
              table.getRowModel().rows.map((row) => (
                <TableRow
                  key={row.id}
                  className={cn(
                    row.getCanSelect() && 'hover:bg-elevation-hover',
                    onClickRow ? 'cursor-pointer' : '',
                    !row.getCanSelect() &&
                      'cursor-auto opacity-50',
                  )}
                  onClick={() =>
                    onClickRow && row.getCanSelect() ? onClickRow(row) : null
                  }>
                  {row.getVisibleCells().map((cell) => (
                    <SortableContext
                      key={cell.id}
                      items={table.getState().columnOrder}
                      strategy={horizontalListSortingStrategy}>
                      <DragAlongCell
                        key={cell.id}
                        cell={cell}
                      />
                    </SortableContext>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </DndContext>
    </TableContext.Provider>
  )
}

const DataTable = fixedForwardRef(GenericDataTable)

export {
  DataTable,
  DataTableHeadBarOptions,
  DataTableOptionsHeader,
  type DatatableI18nKey,
  type ColumnDefWithOptionsHeader,
}
