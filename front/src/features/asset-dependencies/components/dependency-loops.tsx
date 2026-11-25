import { plural } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { compareText } from '@app/utils/text-fold';
import type { FunctionComponent } from 'react';
import type { DependencyLoop } from '../downstream-impact-utils';

interface DependencyLoopsProps {
  loops: ReadonlyArray<DependencyLoop>,
  nameOf: (assetId: string) => string,
}

/** Each half of the loop names only the assets between its two ends, as the table's Through column does. */
const LoopLine: FunctionComponent<{ loop: DependencyLoop, nameOf: (assetId: string) => string }> = ({ loop, nameOf }) => {
  const name = <span className="font-medium">{nameOf(loop.hit.assetId)}</span>;
  const down = loop.hit.path.slice(1, -1).map(nameOf).join(' → ');
  const up = loop.upPath.slice(1, -1).map(nameOf).join(' → ');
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

/** The assets an outage reaches back to through a loop, left out of those it stops, each with both halves of its loop. */
export const DependencyLoops: FunctionComponent<DependencyLoopsProps> = ({ loops, nameOf }) => {
  const sorted = [...loops].sort((first, second) => first.hit.distance - second.hit.distance || compareText(nameOf(first.hit.assetId), nameOf(second.hit.assetId)));
  return (
    <details className="txt-sub-content text-default-secondary">
      <summary className="cursor-pointer">
        {plural(loops.length, {
          one: '# dependency loop: this asset also relies on the primary asset it comes back to, which is not counted as stopped.',
          other: '# dependency loops: this asset also relies on the primary assets they come back to, which are not counted as stopped.',
        })}
      </summary>
      <ul className="mt-2 flex list-disc flex-col gap-1 pl-5">
        {sorted.map((loop) => <LoopLine key={loop.hit.assetId} loop={loop} nameOf={nameOf} />)}
      </ul>
    </details>
  );
};
