import { IconButton, SearchField, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Search } from 'lucide-react';
import type { ReactElement, Ref } from 'react';
import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { SearchCandidate, SearchMatches } from './column-graph-search-utils';
import { isSameSearch, nextMatchIndex, searchNodes } from './column-graph-search-utils';
import { ToolHint } from './column-graph-shortcuts-dialog';

export interface ColumnGraphSearchHandle {
  /** Focuses the field, opening it first when the toolbar shows an icon in its place. */
  focus: () => void,
}

interface ColumnGraphSearchProps {
  /** Whether the toolbar has no room for the field: an icon button opens it over the canvas instead. */
  collapsed: boolean,
  candidates: () => ReadonlyArray<SearchCandidate>,
  onSelect: (matchIds: ReadonlyArray<string>) => void,
  onLocate: (id: string) => void,
  onClear: () => void,
  /** Whether the selection the search made is still the one in force, which Enter walks through. */
  holdsSelection: () => boolean,
  ref?: Ref<ColumnGraphSearchHandle>,
}

interface Round {
  query: string,
  /** The match last located, `null` while the matches were only selected. */
  located: number | null,
}

const statusLines = (found: SearchMatches, located: number | null): Array<string> => {
  const lines: Array<string> = [];
  const drawn = found.drawnIds.length;
  if (drawn > 0) {
    const position = (located ?? 0) + 1;
    lines.push(located === null ? plural(drawn, { one: '# match', other: '# matches' }) : t`Match ${position} of ${drawn}`);
  }
  if (found.hiddenCount > 0) {
    lines.push(plural(found.hiddenCount, { one: '# match is hidden', other: '# matches are hidden' }));
  }
  if (found.fadedCount > 0) {
    lines.push(plural(found.fadedCount, { one: '# match is filtered out', other: '# matches are filtered out' }));
  }
  return lines.length === 0 ? [t`No node matches`] : lines;
};

const Status = ({ lines }: { lines: ReadonlyArray<string> }): ReactElement => (
  <div role="status" className="flex flex-col">
    {lines.map((line) => (
      <Text key={line} variant="content-caption" as="div" className="whitespace-nowrap text-default-secondary">{line}</Text>
    ))}
  </div>
);

/**
 * The search of a graph's toolbar. It holds its own text, so a keystroke re-renders this field and
 * not the canvas: the graph is only asked to act on Enter.
 */
export const ColumnGraphSearch = ({ collapsed, candidates, onSelect, onLocate, onClear, holdsSelection, ref }: ColumnGraphSearchProps): ReactElement => {
  const [text, setText] = useState('');
  const [round, setRound] = useState<Round | null>(null);
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useImperativeHandle(ref, () => ({
    focus: () => {
      setOpen(true);
      inputRef.current?.focus();
    },
  }));
  useEffect(() => {
    if (collapsed && open) {
      inputRef.current?.focus();
    }
  }, [collapsed, open]);

  const hasText = text.trim() !== '';
  const found = hasText ? searchNodes(candidates(), text) : null;
  const located = round !== null && isSameSearch(round.query, text) ? round.located : null;

  const clear = (): void => {
    setText('');
    setRound(null);
    onClear();
  };

  const submit = (): void => {
    if (!hasText) {
      clear();
      return;
    }
    const { drawnIds } = searchNodes(candidates(), text);
    if (drawnIds.length === 0) {
      setRound(null);
      return;
    }
    if (round !== null && isSameSearch(round.query, text) && holdsSelection()) {
      const index = nextMatchIndex(drawnIds.length, round.located);
      onLocate(drawnIds[index]);
      setRound({ query: text, located: index });
      return;
    }
    onSelect(drawnIds);
    setRound({ query: text, located: null });
  };

  const field = (
    <SearchField
      ref={inputRef}
      aria-label={t`Search the graph`}
      placeholder={t`Search the graph`}
      clearLabel={t`Clear the search`}
      value={text}
      onChange={(event) => setText(event.target.value)}
      onClear={clear}
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') {
          return;
        }
        event.preventDefault();
        clear();
        inputRef.current?.blur();
        if (collapsed) {
          setOpen(false);
          buttonRef.current?.focus();
        }
      }}
    />
  );
  const status = found === null ? null : <Status lines={statusLines(found, located)} />;

  if (!collapsed) {
    return (
      <div className="relative flex shrink-0 items-center">
        {field}
        {status !== null && (
          <div className="pointer-events-none absolute bottom-full right-0 mb-1 rounded-md border border-elevation-subtle-soft bg-[var(--fds-bg-elevation-default-layer-1)] px-2 py-1 shadow-md">
            {status}
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="relative flex shrink-0 items-center">
      <ToolHint label={t`Search the graph`} shortcut="search">
        <IconButton
          ref={buttonRef}
          priority="tertiary"
          active={hasText}
          aria-expanded={open}
          aria-label={t`Search the graph`}
          icon={<Search className="size-4" aria-hidden />}
          onClick={() => setOpen((current) => !current)}
        />
      </ToolHint>
      {open && (
        <div
          className="absolute bottom-full right-0 z-20 mb-2 flex flex-col gap-1 rounded-md border border-elevation-subtle-soft bg-[var(--fds-bg-elevation-default-layer-1)] p-2 shadow-md"
          onBlur={(event) => {
            if (!hasText && !event.currentTarget.contains(event.relatedTarget)) {
              setOpen(false);
            }
          }}
        >
          {field}
          {status}
        </div>
      )}
    </div>
  );
};
