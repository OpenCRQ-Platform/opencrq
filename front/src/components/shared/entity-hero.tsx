import { Hero, HeroBody, HeroHeader, Icon, Text, Thumbnail } from '@filigran/design-system';
import type { IconName } from '@filigran/design-system';
import type { FunctionComponent, ReactNode } from 'react';
import { KPI_TILE_GUTTER } from './kpi-tile';

interface EntityHeroProps {
  /** The glyph of the kind of entity, in the thumbnail. */
  kindIcon: IconName,
  /** The kind of entity, above its title. */
  overline: string,
  title: ReactNode,
  subtitle?: ReactNode,
  actions?: ReactNode,
  /** The readings under the rule: `HeroStat`s and `KpiTile`s. Left out, the hero is its header alone. */
  children?: ReactNode,
}

/** The header of an entity's page: its kind, its name, what can be done to it and the readings that triage it. */
export const EntityHero: FunctionComponent<EntityHeroProps> = ({ kindIcon, overline, title, subtitle, actions, children }) => (
  <Hero>
    <HeroHeader
      icon={(
        <Thumbnail elevation={2}>
          <Icon name={kindIcon} size={24} aria-hidden />
        </Thumbnail>
      )}
      action={actions}
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <Text as="span" variant="content-caption" className="font-semibold uppercase tracking-[var(--fds-tracking-relaxed)] text-default-secondary">{overline}</Text>
        <Text as="h1" variant="title-md" className="m-0 min-w-0 truncate">{title}</Text>
        {subtitle !== undefined && subtitle !== null && <div className="min-w-0 truncate">{subtitle}</div>}
      </div>
    </HeroHeader>
    {children !== undefined && (
      // The tiles carry their own trailing rule and gutter, which the column gap leaves centred between two of them.
      <HeroBody className="flex-wrap items-center gap-y-3" style={{ columnGap: KPI_TILE_GUTTER }}>
        {children}
      </HeroBody>
    )}
  </Hero>
);
