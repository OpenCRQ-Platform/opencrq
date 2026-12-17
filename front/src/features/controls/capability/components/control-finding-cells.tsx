import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Chip } from '@filigran/design-system';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent, MouseEvent, ReactElement } from 'react';
import { ControlIdPill } from '../../../../components/shared';
import { FilterPill, FilterPillItem } from '../../../../components/ui/filter-pill';

export interface ControlMember {
  id: string,
  externalId: string,
  name: string,
}

export const cellLinkClassName = 'block min-w-0 truncate text-filigran-brand-primary underline-offset-4 hover:underline';

/** A link in a cell of a row that opens something else: the row must not take its click too. */
export const stopRowClick = (event: MouseEvent): void => event.stopPropagation();

/** A control opens its page, a layer its control's overview on the layer's drawer. */
export const ControlMemberLink: FunctionComponent<{ member: ControlMember, controlId: string }> = ({ member, controlId }) => (
  <Link
    from="/$tenantId/{-$organizationId}/controls/$controlId"
    to="/$tenantId/{-$organizationId}/controls/$controlId/overview"
    params={{ controlId }}
    search={member.id === controlId ? {} : { layer: member.id }}
    className="flex min-w-0 items-center gap-2 text-filigran-brand-primary underline-offset-4 hover:underline"
    onClick={stopRowClick}
  >
    <ControlIdPill externalId={member.externalId} />
    <span className="min-w-0 truncate">{member.name}</span>
  </Link>
);

/** The control or layers a measurement rule counts the finding against, or that it counts against none, its asset not being of a family the control protects. */
export const CountsAgainstCell: FunctionComponent<{ ids: ReadonlyArray<string>, members: ReadonlyArray<ControlMember>, controlId: string }> = ({ ids, members, controlId }): ReactElement => {
  const targets = members.filter((member) => ids.includes(member.id));
  if (targets.length === 0) {
    return <Chip label={t({ message: 'Does not count', context: 'control finding counts against' })} />;
  }
  return (
    <span className="flex min-w-0 items-center gap-3">
      {targets.map((member) => <ControlMemberLink key={member.id} member={member} controlId={controlId} />)}
    </span>
  );
};

export const CountsAgainstFilter: FunctionComponent<{
  value: string | undefined,
  members: ReadonlyArray<ControlMember>,
  onChange: (value: string | undefined) => void,
}> = ({ value, members, onChange }) => {
  const chosen = members.find((member) => member.id === value);
  return (
    <FilterPill label={t`Counts against`} valueLabel={chosen === undefined ? undefined : `${chosen.externalId} ${chosen.name}`}>
      <FilterPillItem selected={chosen === undefined} onSelect={() => onChange(undefined)}>
        <Trans>The control and its layers</Trans>
      </FilterPillItem>
      {members.map((member) => (
        <FilterPillItem key={member.id} selected={chosen?.id === member.id} onSelect={() => onChange(member.id)}>
          {`${member.externalId} ${member.name}`}
        </FilterPillItem>
      ))}
    </FilterPill>
  );
};
