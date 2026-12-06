import { Chip, Icon, IconButton, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent, ReactNode } from 'react';
import type { ScenarioFramingScenario } from '../use-scenario-framing';
import { CardField, InfoTooltip, SectionCard, TooltipHint, TooltipHintProvider } from '../../../../components/shared';
import { EMPTY_VALUE } from '../../../../utils/empty-value';
import { useOpenRiskScenarioEdit } from '../risk-scenario-edit-context';
import { useScenarioFraming } from '../use-scenario-framing';

interface ScenarioCardProps {
  scenario: ScenarioFramingScenario & {
    description: string | null,
    primaryAssets: Array<{ id: string, name: string }>,
    attackOutcome: { name: string } | null,
    owner: { name: string | null } | null,
  },
  /** `undefined` while the risk scope loads. */
  riskScopeName: string | undefined,
}

const Empty: FunctionComponent = () => <Text as="span" variant="content-compact">{EMPTY_VALUE}</Text>;

const ValueChip: FunctionComponent<{ label: string | null | undefined }> = ({ label }) => (
  label ? <Chip className="max-w-full" label={label} /> : <Empty />
);

const Field: FunctionComponent<{ title: string, children: ReactNode }> = ({ title, children }) => (
  <CardField title={title}>
    <div className="flex flex-wrap items-center gap-1">{children}</div>
  </CardField>
);

export const ScenarioCard: FunctionComponent<ScenarioCardProps> = ({ scenario, riskScopeName }) => {
  const openEdit = useOpenRiskScenarioEdit();
  const { framing, entryPath } = useScenarioFraming(scenario);
  const editLabel = t`Edit Risk Scenario`;
  return (
    <SectionCard
      title={t({ message: 'Scenario', context: 'overview card title' })}
      titleVariant="inside"
      contentClassName="gap-4"
      headerAction={openEdit && (
        <TooltipHintProvider>
          <TooltipHint hint={editLabel}>
            <IconButton
              priority="tertiary"
              size="sm"
              aria-label={editLabel}
              icon={<Icon name="pencil" size={16} />}
              onClick={() => openEdit('name')}
            />
          </TooltipHint>
        </TooltipHintProvider>
      )}
    >
      <Text variant="content-base" className="whitespace-pre-line">{scenario.description || EMPTY_VALUE}</Text>
      <Field title={t`Attack Outcome`}>
        <ValueChip label={scenario.attackOutcome?.name} />
      </Field>
      <Field title={t`Primary Assets`}>
        {scenario.primaryAssets.length > 0
          ? scenario.primaryAssets.map((asset) => <Chip key={asset.id} className="max-w-full" label={asset.name} />)
          : <Empty />}
      </Field>
      {framing && (
        <Field title={t`Framing`}>
          <Chip className="max-w-[calc(100%-1.5rem)]" label={framing.name} />
          <InfoTooltip label={t`What this framing answers`} side="bottom">{framing.question}</InfoTooltip>
        </Field>
      )}
      {entryPath !== null && (
        <Field title={t`Entry path`}>
          <ValueChip label={entryPath} />
        </Field>
      )}
      <Field title={t`Risk scope`}>
        <ValueChip label={riskScopeName} />
      </Field>
      <Field title={t`Owner`}>
        <ValueChip label={scenario.owner?.name} />
      </Field>
    </SectionCard>
  );
};
