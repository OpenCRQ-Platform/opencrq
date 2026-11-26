import { Paper } from '@filigran/design-system';
import type { FunctionComponent, ReactNode } from 'react';
import { SectionCard } from '../../../components/shared/section-card';

interface LinksFrameProps {
  bare: boolean,
  title: string,
  children: ReactNode,
}

/** A titled card, or the card alone where the section around it already carries the title. */
export const LinksFrame: FunctionComponent<LinksFrameProps> = ({ bare, title, children }) => (bare
  ? <Paper><div className="flex flex-col gap-6">{children}</div></Paper>
  : <SectionCard title={title}>{children}</SectionCard>);
