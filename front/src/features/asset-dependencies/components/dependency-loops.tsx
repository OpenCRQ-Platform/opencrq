import { plural } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { compareText } from '@app/utils/text-fold';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent } from 'react';
import type { ClosingLink, FlaggedHit } from '../downstream-impact-utils';
import type { PrimaryGraphLink } from '../primary-asset-graph-utils';
import { Text } from '@filigran/design-system';
import { useTenant } from '../../../providers/tenant-provider';
import { closingLinks, leadingClosingLinks } from '../downstream-impact-utils';
import { getLinkStrengthLabel } from '../link-strength-labels';

type Loop = FlaggedHit & { loopPath: Array<string> };

export const isLoop = (hit: FlaggedHit): hit is Loop => hit.loopPath !== null;

interface DependencyLoopsProps {
  loops: ReadonlyArray<Loop>,
  nameOf: (assetId: string) => string,
  /** Every link between primary assets of the risk scope, which name the link closing each loop. */
  links: ReadonlyArray<PrimaryGraphLink>,
  /** On a supporting asset, the primary assets it supports. */
  directIds?: ReadonlyArray<string>,
  organizationId: string,
}

/** Opens the dependent end's Dependencies tab, where the link is edited. */
const ClosingLinkItem: FunctionComponent<{ link: ClosingLink, nameOf: (assetId: string) => string, organizationId: string }> = ({ link, nameOf, organizationId }) => {
  const { tenantId } = useTenant();
  const dependent = nameOf(link.dependentId);
  const provider = nameOf(link.providerId);
  const strength = getLinkStrengthLabel(link.strength);
  const loops = plural(link.count, { one: '# loop', other: '# loops' });
  return (
    <li>
      <Link
        to="/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId"
        params={{ tenantId, organizationId, primaryAssetId: link.dependentId }}
        className="text-primary hover:underline"
      >
        <Trans>{dependent} depends on {provider}, {strength}</Trans>
      </Link>
      {' '}
      <span>({loops})</span>
    </li>
  );
};

/** Each half of the loop names only the assets between its two ends, as the table's Through column does. */
const LoopLine: FunctionComponent<{ loop: Loop, nameOf: (assetId: string) => string }> = ({ loop, nameOf }) => {
  const name = <span className="font-medium">{nameOf(loop.assetId)}</span>;
  const down = loop.path.slice(1, -1).map(nameOf).join(' → ');
  const up = loop.loopPath.slice(1, -1).map(nameOf).join(' → ');
  if (down === '' && up === '') {
    return <li><Trans>{name} depends on this asset directly, and this asset relies on it directly.</Trans></li>;
  }
  if (down === '') {
    return <li><Trans>{name} depends on this asset directly, and this asset relies on it through {up}.</Trans></li>;
  }
  if (up === '') {
    return <li><Trans>{name} depends on this asset through {down}, and this asset relies on it directly.</Trans></li>;
  }
  return <li><Trans>{name} depends on this asset through {down}, and this asset relies on it through {up}.</Trans></li>;
};

/** A supporting asset relies on no primary asset: the loop runs between the primary assets it supports and the one named. */
const SupportedLoopLine: FunctionComponent<{ loop: Loop, nameOf: (assetId: string) => string }> = ({ loop, nameOf }) => {
  const name = <span className="font-medium">{nameOf(loop.assetId)}</span>;
  const source = nameOf(loop.loopPath[1] ?? '');
  const up = loop.loopPath.slice(2, -1).map(nameOf).join(' → ');
  if (up === '') {
    return <li><Trans>{name} stops, and {source}, which this asset supports, depends on it directly.</Trans></li>;
  }
  return <li><Trans>{name} stops, and {source}, which this asset supports, depends on it through {up}.</Trans></li>;
};

/** The assets an outage stops that the stopped asset also relies on, each with both halves of its loop. */
export const DependencyLoops: FunctionComponent<DependencyLoopsProps> = ({ loops, nameOf, links, directIds, organizationId }) => {
  const sorted = [...loops].sort((first, second) => first.distance - second.distance || compareText(nameOf(first.assetId), nameOf(second.assetId)));
  const { leading, rest } = leadingClosingLinks(closingLinks(links, loops, directIds));
  return (
    <Text as="div" variant="content-compact" className="flex flex-col gap-1.5 text-default-secondary">
      <details>
        <summary className="cursor-pointer">
          {directIds === undefined
            ? plural(loops.length, {
              one: '# of them is also upstream of this asset: a dependency loop. It still stops.',
              other: '# of them are also upstream of this asset: dependency loops. They still stop.',
            })
            : plural(loops.length, {
              one: '# of them is in a loop with the primary assets this asset supports: one of those depends on it. It still stops.',
              other: '# of them are in a loop with the primary assets this asset supports: one of those depends on each. They still stop.',
            })}
        </summary>
        <ul className="mt-2 flex list-disc flex-col gap-1 pl-5">
          {sorted.map((loop) => (directIds === undefined
            ? <LoopLine key={loop.assetId} loop={loop} nameOf={nameOf} />
            : <SupportedLoopLine key={loop.assetId} loop={loop} nameOf={nameOf} />))}
        </ul>
      </details>
      {leading.length > 0 && (
        <div className="flex flex-col gap-1">
          <span><Trans>Loops close through:</Trans></span>
          <ul className="m-0 flex list-disc flex-col gap-1 pl-5 font-medium">
            {leading.map((link) => (
              <ClosingLinkItem key={`${link.dependentId}>${link.providerId}`} link={link} nameOf={nameOf} organizationId={organizationId} />
            ))}
          </ul>
          {rest.length > 0 && (
            <details>
              <summary className="cursor-pointer">{plural(rest.length, { one: '# more', other: '# more' })}</summary>
              <ul className="mt-1 flex list-disc flex-col gap-1 pl-5">
                {rest.map((link) => (
                  <ClosingLinkItem key={`${link.dependentId}>${link.providerId}`} link={link} nameOf={nameOf} organizationId={organizationId} />
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </Text>
  );
};
