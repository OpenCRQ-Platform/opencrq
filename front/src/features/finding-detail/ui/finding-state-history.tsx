import { Avatar, Chip, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import type { FindingHistoryEntry } from '../../supporting-assets/components/finding-history';
import type { FlawKind } from '../dismissal-vocabulary';
import { describeHistoryRow, HistoryEntryIcon, HistoryTestedOn } from '../../supporting-assets/components/finding-history';
import { SectionCard } from '../../../components/shared';
import { DisplayDrawer } from '../../../components/shared/display-drawer';
import { formatDateTime } from '../../../utils';
import { applicableStateLabel, dismissedStateLabel } from '../dismissal-vocabulary';
import { enteredBefore } from '../finding-cause-utils';

interface FindingStateHistoryProps {
  /** Chronological, as stored. */
  history: Array<FindingHistoryEntry>,
  kind: FlawKind,
  connectorName: string,
}

/** Every state change of a finding a test observed, oldest first, each opening its event drawer. */
export const FindingStateHistory: FunctionComponent<FindingStateHistoryProps> = ({ history, kind, connectorName }) => {
  const [selectedEntry, setSelectedEntry] = useState<FindingHistoryEntry | null>(null);
  const selectedDescription = selectedEntry === null
    ? null
    : describeHistoryRow(
      selectedEntry,
      history[history.findIndex((h) => h.id === selectedEntry.id) - 1] ?? null,
      { kind, connectorName, enteredBefore: enteredBefore(history, history.findIndex((h) => h.id === selectedEntry.id)) },
    );

  return (
    <>
      <SectionCard title={t`History`}>
        {history.length === 0 ? (
          <Text as="span" variant="content-compact" className="text-default-secondary"><Trans>No history yet.</Trans></Text>
        ) : (
          <ul className="divide-y">
            {history.map((entry, index) => {
              const { title, testedAt } = describeHistoryRow(entry, history[index - 1] ?? null, { kind, connectorName, enteredBefore: enteredBefore(history, index) });
              return (
                <li
                  key={entry.id}
                  className="flex items-center justify-between py-3 px-2 rounded-md cursor-pointer hover:bg-elevation-hover transition-colors"
                  onClick={() => setSelectedEntry(entry)}
                >
                  <div className="flex gap-x-2 items-center">
                    <HistoryEntryIcon state={entry.state} isFirst={index === 0} />
                    <div className="flex flex-col">
                      <Text variant="content-compact">{title}</Text>
                      <Text as="span" variant="content-compact" className="text-default-secondary"><HistoryTestedOn testedAt={testedAt} /></Text>
                    </div>
                  </div>
                  <Text variant="content-compact" className="text-default-secondary">
                    {formatDateTime(entry.stateChangedAt)}
                  </Text>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>

      {selectedEntry && (
        <DisplayDrawer
          open
          onClose={() => setSelectedEntry(null)}
          overline={t`Event`}
          title={selectedDescription?.title ?? t`Event`}
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              {selectedDescription?.actor ? <Avatar name={selectedDescription.actor} showName /> : null}
              <div className="flex flex-col">
                <Text variant="content-compact" className="text-default-secondary">
                  {formatDateTime(selectedEntry.stateChangedAt)}
                </Text>
                <Text as="span" variant="content-compact" className="text-default-secondary"><HistoryTestedOn testedAt={selectedDescription?.testedAt ?? null} /></Text>
              </div>
            </div>
            <div className="space-y-2">
              <Text variant="content-compact"><Trans>State</Trans></Text>
              {selectedEntry.state === 'dismissed'
                ? <Chip label={dismissedStateLabel({ kind, ...selectedEntry })} />
                : <Chip label={applicableStateLabel(kind)} />}
            </div>
            {selectedEntry.reason && (
              <div className="space-y-1">
                <Text variant="content-compact"><Trans>Reason</Trans></Text>
                <Text variant="content-compact" className="italic">"{selectedEntry.reason}"</Text>
              </div>
            )}
          </div>
        </DisplayDrawer>
      )}
    </>
  );
};
