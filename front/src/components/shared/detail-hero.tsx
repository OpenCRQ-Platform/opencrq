import { Chip, Hero, HeroHeader, Text, Thumbnail } from '@filigran/design-system';
import type { FunctionComponent, ReactNode } from 'react';
import { useId } from 'react';
import { TooltipHint, TooltipHintProvider } from './tooltip-hint';

interface DetailHeroProps {
  icon: ReactNode,
  /** The kind of object the page is about, shown as a chip under its name. */
  kind: string,
  name: string,
  actions: ReactNode,
}

/** The header of a one-page detail: what the object is and its name, without any figure. */
export const DetailHero: FunctionComponent<DetailHeroProps> = ({ icon, kind, name, actions }) => {
  const titleId = useId();
  return (
    <Hero role="region" aria-labelledby={titleId}>
      <HeroHeader icon={<Thumbnail elevation={2}>{icon}</Thumbnail>} action={actions}>
        <div className="flex min-w-0 flex-col gap-1.5">
          <TooltipHintProvider>
            <TooltipHint hint={name}>
              <Text as="h1" id={titleId} variant="title-md" className="m-0 min-w-0 truncate">{name}</Text>
            </TooltipHint>
          </TooltipHintProvider>
          <div className="flex flex-wrap gap-2">
            <Chip label={kind} />
          </div>
        </div>
      </HeroHeader>
    </Hero>
  );
};
