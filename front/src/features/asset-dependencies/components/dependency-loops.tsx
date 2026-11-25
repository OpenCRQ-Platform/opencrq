import { plural } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { compareText } from '@app/utils/text-fold';
import type { FunctionComponent } from 'react';
import type { FlaggedHit } from '../downstream-impact-utils';

type Loop = FlaggedHit & { loopPath: Array<string> };

export const isLoop = (hit: FlaggedHit): hit is Loop => hit.loopPath !== null;

interface DependencyLoopsProps {
  loops: ReadonlyArray<Loop>,
  nameOf: (assetId: string) => string,
}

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

/** The assets an outage stops that the stopped asset also relies on, each with both halves of its loop. */
export const DependencyLoops: FunctionComponent<DependencyLoopsProps> = ({ loops, nameOf }) => {
  const sorted = [...loops].sort((first, second) => first.distance - second.distance || compareText(nameOf(first.assetId), nameOf(second.assetId)));
  return (
    <details className="txt-sub-content text-default-secondary">
      <summary className="cursor-pointer">
        {plural(loops.length, {
          one: '# of them is also upstream of this asset: a dependency loop. It still stops.',
          other: '# of them are also upstream of this asset: dependency loops. They still stop.',
        })}
      </summary>
      <ul className="mt-2 flex list-disc flex-col gap-1 pl-5">
        {sorted.map((loop) => <LoopLine key={loop.assetId} loop={loop} nameOf={nameOf} />)}
      </ul>
    </details>
  );
};
