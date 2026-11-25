import type { PrimaryToPrimaryLinkStrength } from '@app/module/client';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent, ReactNode } from 'react';
import type { LinkDelta, StoredLink } from '../manage-dependencies-utils';
import { EmptyValue } from '../../../components/ui/empty-value';
import { getLinkStrengthLabel } from '../link-strength-labels';
import { linkStateOf, toggleLink } from '../manage-dependencies-utils';
import { LinkCheckbox, LinkStatusChip } from './manage-dependencies-cells';

export interface PrimaryToPrimaryLinkRow {
  /** The link's own id: the same primary asset can be linked in both directions. */
  id: string,
  direction: 'provides' | 'depends',
  relatedAssetName: string,
  strength: PrimaryToPrimaryLinkStrength,
  dependencyResourceTypeName: string | null,
}

interface PrimaryToPrimaryLinksListProps {
  sentence: ReactNode,
  links: ReadonlyArray<PrimaryToPrimaryLinkRow>,
  delta: LinkDelta<PrimaryToPrimaryLinkRow>,
  onDeltaChange: (delta: LinkDelta<PrimaryToPrimaryLinkRow>) => void,
}

/** The links are declared by drawing them on the graph, so the list unticks one to remove it and never adds. */
export const PrimaryToPrimaryLinksList: FunctionComponent<PrimaryToPrimaryLinksListProps> = ({ sentence, links, delta, onDeltaChange }) => (
  <div className="flex flex-col gap-3">
    <div>
      <p>{sentence}</p>
      <p className="txt-sub-content text-muted-foreground">
        <Trans>Untick a dependency to remove it. A new one is declared by drawing it on the graph.</Trans>
      </p>
    </div>
    {links.length === 0
      ? <p className="txt-sub-content text-default-secondary"><Trans>No dependency between primary assets.</Trans></p>
      : (
        <table className="w-full text-left txt-table">
          <thead>
            <tr className="txt-container-title text-default-secondary">
              <th className="w-10 py-2 pr-2"><span className="sr-only">{t`Linked`}</span></th>
              <th className="py-2 pr-2">{t`Relationship`}</th>
              <th className="py-2 pr-2">{t`Primary asset`}</th>
              <th className="py-2 pr-2">{t({ message: 'Strength', context: 'of a dependency' })}</th>
              <th className="py-2 pr-2">{t`Runs through`}</th>
            </tr>
          </thead>
          <tbody>
            {links.map((link) => {
              const stored: StoredLink = { linkId: link.id, roles: null };
              const state = linkStateOf(delta, link.id, stored);
              return (
                <tr key={link.id} className="border-t border-elevation-subtle-soft">
                  <td className="py-2 pr-2">
                    <LinkCheckbox
                      name={link.relatedAssetName}
                      linked={state.linked}
                      onToggle={() => onDeltaChange(toggleLink(delta, link, stored))}
                    />
                  </td>
                  <td className="py-2 pr-2">
                    <span className="flex items-center gap-1.5">
                      <span className="text-muted-foreground" aria-hidden>{link.direction === 'depends' ? '←' : '→'}</span>
                      <span>{link.direction === 'depends' ? t`Depends on` : t`Supports`}</span>
                    </span>
                  </td>
                  <td className="py-2 pr-2">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="min-w-0 truncate font-medium" title={link.relatedAssetName}>{link.relatedAssetName}</span>
                      <span className="shrink-0"><LinkStatusChip pending={state.pending} /></span>
                    </span>
                  </td>
                  <td className="py-2 pr-2">{getLinkStrengthLabel(link.strength)}</td>
                  <td className="py-2 pr-2">
                    {link.dependencyResourceTypeName === null ? <EmptyValue /> : link.dependencyResourceTypeName}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
  </div>
);
