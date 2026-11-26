import { Chip, Hero, HeroHeader, Text, Thumbnail } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Building2 } from 'lucide-react';
import type { FunctionComponent, ReactNode } from 'react';
import { useId } from 'react';
import { TooltipHint, TooltipHintProvider } from '../../../components/shared/tooltip-hint';
import { businessResourceName } from '../../business-value-categories';

interface PrimaryAssetHeroProps {
  name: string,
  reference: string | null,
  /** The business resources it carries, which say what kind of primary asset it is. */
  businessResources: ReadonlyArray<{ id: string, code: string, name: string }>,
  actions: ReactNode,
}

export const PrimaryAssetHero: FunctionComponent<PrimaryAssetHeroProps> = ({ name, reference, businessResources, actions }) => {
  const titleId = useId();
  return (
    <Hero role="region" aria-labelledby={titleId}>
      <HeroHeader
        icon={(
          <Thumbnail elevation={2}>
            <Building2 size={24} aria-hidden />
          </Thumbnail>
        )}
        action={actions}
      >
        <div className="flex min-w-0 flex-col gap-1.5">
          <TooltipHintProvider>
            <TooltipHint hint={name}>
              <Text as="h1" id={titleId} variant="title-md" className="m-0 flex min-w-0 items-baseline gap-2">
                {reference !== null && <span className="shrink-0 text-default-secondary">{reference}</span>}
                <span className="truncate">{name}</span>
              </Text>
            </TooltipHint>
          </TooltipHintProvider>
          <div className="flex flex-wrap gap-2">
            <Chip label={t`Primary asset`} />
            {businessResources.map((resource) => <Chip key={resource.id} label={businessResourceName(resource)} />)}
          </div>
        </div>
      </HeroHeader>
    </Hero>
  );
};
