import { Text } from '@filigran/design-system';
import type { StrengthRung } from '@app/module/client';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';
import type { NamedRungs } from '../utils/named-rungs-utils';
import { cn } from '../../../../utils';
import { namedRungScale } from './strength-label';

interface NamedRungScaleProps {
  /** The layer's level names; null draws nothing. */
  named: NamedRungs | null,
  /** The rung declared for the control, marked on the scale; null marks none. */
  declared: StrengthRung | null,
}

/**
 * A layer's levels, lowest first, each with what it means, filled up to the declared one since each
 * level includes the ones below it. Nothing for a control, which names none of its own.
 */
export const NamedRungScale: FunctionComponent<NamedRungScaleProps> = ({ named, declared }) => {
  const scale = namedRungScale(named);
  if (scale === null) {
    return null;
  }
  const declaredIndex = scale.findIndex(({ rung }) => rung === declared);
  return (
    <div className="@container">
      <ol aria-label={t`Strength levels`} className="grid grid-cols-1 gap-3 @[36rem]:grid-cols-4">
        {scale.map(({ rung, name, meaning }, index) => {
          const isDeclared = index === declaredIndex;
          return (
            <li key={rung} aria-current={isDeclared ? 'step' : undefined} className="flex gap-2 @[36rem]:flex-col">
              <span
                aria-hidden
                className={cn(
                  'w-1.5 shrink-0 rounded-full @[36rem]:h-1.5 @[36rem]:w-full',
                  index <= declaredIndex ? 'bg-filigran-brand-primary' : 'bg-elevation-highlight',
                )}
              />
              <div className="flex flex-col gap-0.5">
                <Text as="span" variant={isDeclared ? 'content-compact-bold' : 'content-compact'} className={isDeclared ? undefined : 'text-default-secondary'}>
                  {name}
                </Text>
                {isDeclared && (
                  <Text as="span" variant="content-caption" className="font-medium uppercase text-filigran-brand-primary">
                    <Trans>Declared</Trans>
                  </Text>
                )}
                <Text as="span" variant="content-caption" className="text-default-secondary">{meaning}</Text>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
};
