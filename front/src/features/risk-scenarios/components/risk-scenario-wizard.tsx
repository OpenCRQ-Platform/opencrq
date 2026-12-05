import { Button, Input, Text } from '@filigran/design-system';
import { zodResolver } from '@hookform/resolvers/zod';
import { msg, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useNavigate } from '@tanstack/react-router';
import type { FunctionComponent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { uuidv7 } from 'uuidv7';
import { z } from 'zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { MissingDataAccordion, NullableInput, OwnerSelect } from '../../../components/shared';
import { WizardStepIndicator } from '../../../components/shared/wizard-step-indicator';
import { useTRPC } from '../../../lib';
import { EMPTY_VALUE } from '../../../utils/empty-value';
import { countCompatibleCells, generateScenarioName, partitionAssetsByCompatibility, resolveAssetNames } from '../risk-scenario-utils';
import { DEFAULT_SCENARIO_ENTRY, scenarioEntryInput, scenarioEntrySchema } from '../scenario-entry-utils';
import { ScenarioEntryFields } from './scenario-entry-fields';
import { entryPathLabel, scenarioFramingNames, scenarioFramingNameSuffixes } from './scenario-entry-names';
import { WizardMultiSelectionGrid, WizardSelectionGrid } from './wizard-selection-card';

const formSchema = z.object({
  organizationId: z.string().min(1),
  attackOutcomeId: z.string().min(1),
  primaryAssetIds: z.array(z.string()).min(1),
  name: z.string().min(1),
  description: z.string().nullable(),
  ownerId: z.string().nullable(),
  entry: scenarioEntrySchema,
});

type FormValues = z.infer<typeof formSchema>;

interface WizardStep {
  key: string,
  label: () => string,
  fields: Array<keyof FormValues>,
}

const ORGANIZATION_STEP: WizardStep = { key: 'organization', label: () => t`Risk scope`, fields: ['organizationId'] };

const OUTCOME_STEP: WizardStep = { key: 'outcome', label: () => t`Outcome`, fields: ['attackOutcomeId'] };
const ENTRY_STEP: WizardStep = { key: 'entry', label: () => t`Attack entry`, fields: ['entry'] };
const ASSET_STEP: WizardStep = { key: 'asset', label: () => t`Target Assets`, fields: ['primaryAssetIds'] };
const REVIEW_STEP: WizardStep = { key: 'review', label: () => t`Review & Create`, fields: ['name'] };

interface ReviewSummaryCardProps {
  label: string,
  name: string,
}

const ReviewSummaryCard: FunctionComponent<ReviewSummaryCardProps> = ({ label, name }) => (
  <div className="flex flex-col gap-1">
    <Text as="span" variant="content-compact-medium" className="text-default-secondary">{label}</Text>
    <div className="flex items-center gap-2 rounded-lg border px-3 py-2">
      <Text as="span" variant="content-compact-medium">{name}</Text>
    </div>
  </div>
);

interface RiskScenarioWizardProps {
  organizationId?: string,
  /** Prefills the outcome step, e.g. from a threat's "Quantify risk" action; the reader can still change it. */
  initialAttackOutcomeId?: string,
}

export const RiskScenarioWizard: FunctionComponent<RiskScenarioWizardProps> = ({ organizationId, initialAttackOutcomeId }) => {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const [currentStep, setCurrentStep] = useState(0);
  const nameManuallyEdited = useRef(false);

  const navigateBack = () => {
    if (organizationId !== undefined) {
      void navigate({
        to: '/$tenantId/{-$organizationId}/risk-scenarios',
        params: (prev) => ({ ...prev, tenantId: prev.tenantId!, organizationId }),
      });
    } else {
      void navigate({
        to: '/$tenantId/{-$organizationId}/risk-scenarios',
        params: (prev) => ({ ...prev, tenantId: prev.tenantId! }),
      });
    }
  };

  const createRiskScenario = useMutation(trpc.riskScenarios.createRiskScenario.mutationOptions({
    meta: { successMessage: msg`Risk scenario created successfully.` },
    onSuccess: (_data, variables) => {
      void navigate({
        to: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId/overview',
        params: (prev) => ({ ...prev, tenantId: prev.tenantId!, riskScenarioId: variables.id }),
      });
    },
  }));

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      organizationId: organizationId ?? '',
      attackOutcomeId: initialAttackOutcomeId ?? '',
      primaryAssetIds: [],
      name: '',
      description: null,
      ownerId: null,
      entry: DEFAULT_SCENARIO_ENTRY,
    },
  });

  // Watch fields for auto-name generation
  const attackOutcomeId = useWatch({ control: form.control, name: 'attackOutcomeId' });
  const primaryAssetIds = useWatch({ control: form.control, name: 'primaryAssetIds' });
  const selectedOrganizationId = useWatch({ control: form.control, name: 'organizationId' });
  const entry = useWatch({ control: form.control, name: 'entry' });

  // Fetch data for selections and name generation
  const { data: organizations } = useQuery(trpc.organizations.getOrganizations.queryOptions(
    undefined,
    { enabled: organizationId === undefined },
  ));
  const { data: attackOutcomes } = useQuery(trpc.attackOutcomes.getAttackOutcomes.queryOptions());
  const { data: primaryAssets } = useQuery(trpc.primaryAssets.getPrimaryAssets.queryOptions(
    { organizationId: selectedOrganizationId },
    { enabled: !!selectedOrganizationId },
  ));

  // Auto-generate name
  useEffect(() => {
    if (nameManuallyEdited.current) {
      return;
    }

    const outcome = attackOutcomes?.find((o) => o.id === attackOutcomeId);
    const outcomeName = outcome?.name;
    const assetNames = resolveAssetNames(primaryAssetIds, primaryAssets);
    const framingName = outcome?.scenarioProposals.includes('framing') ? scenarioFramingNameSuffixes()[entry.framing] : undefined;

    const scenarioName = generateScenarioName({ outcomeName, assetNames, framingName });
    if (scenarioName) {
      form.setValue('name', scenarioName);
    }
  }, [attackOutcomeId, primaryAssetIds, attackOutcomes, primaryAssets, entry.framing, form]);

  // Resolve selected names for review summary
  const selectedOutcome = attackOutcomes?.find((o) => o.id === attackOutcomeId);
  const selectedOutcomeName = selectedOutcome?.name;
  const proposals = selectedOutcome?.scenarioProposals ?? [];
  const { data: entryTechniques } = useQuery(trpc.riskScenarios.getEntryInitialAccessTechniques.queryOptions(
    undefined,
    { enabled: entry.entryPath === 'chosen_initial_access' },
  ));

  const steps = [
    ...(organizationId === undefined ? [ORGANIZATION_STEP] : []),
    OUTCOME_STEP,
    ...(proposals.length > 0 ? [ENTRY_STEP] : []),
    ASSET_STEP,
    REVIEW_STEP,
  ];
  const selectedAssetNames = resolveAssetNames(primaryAssetIds, primaryAssets);

  // The categories the chosen outcome can reach. Re-queried whenever the outcome changes at step 0,
  // so going back and switching outcome refreshes the suggestion instead of freezing the first one.
  const { data: compatibleCategoryIds, isLoading: isLoadingCompatibleCategoryIds } = useQuery(trpc.lossDrivers.getCompatibleBusinessValueCategoryIds.queryOptions(
    { attackOutcomeId },
    { enabled: !!attackOutcomeId },
  ));
  const { suggested: suggestedAssets, others: otherAssets } = partitionAssetsByCompatibility(
    primaryAssets ?? [],
    compatibleCategoryIds ?? [],
  );
  const compatibleCellCount = countCompatibleCells(primaryAssets ?? [], primaryAssetIds, compatibleCategoryIds ?? []);

  const handleNext = async () => {
    const fields = steps[currentStep]?.fields;
    if (!fields) {
      return;
    }
    const valid = await form.trigger(fields);
    if (valid) {
      setCurrentStep((s) => Math.min(s + 1, steps.length - 1));
    }
  };

  const selectOrganization = (id: string) => {
    form.setValue('organizationId', id, { shouldValidate: true });
    // Primary assets belong to the organization: a different unit invalidates the selection.
    form.setValue('primaryAssetIds', []);
  };

  // Another outcome proposes other choices, or none: what was chosen for the previous one is dropped.
  const selectOutcome = (id: string) => {
    if (id !== attackOutcomeId) {
      form.setValue('entry', DEFAULT_SCENARIO_ENTRY);
    }
    form.setValue('attackOutcomeId', id, { shouldValidate: true });
  };

  const handleBack = () => {
    setCurrentStep((s) => Math.max(s - 1, 0));
  };

  const toggleAsset = (id: string) => {
    const current = form.getValues('primaryAssetIds');
    const updated = current.includes(id)
      ? current.filter((i) => i !== id)
      : [...current, id];
    form.setValue('primaryAssetIds', updated, { shouldValidate: true });
  };

  const onSubmit = (values: FormValues) => {
    createRiskScenario.mutate({
      id: uuidv7(),
      organizationId: values.organizationId,
      name: values.name,
      description: values.description,
      ownerId: values.ownerId,
      attackOutcomeId: values.attackOutcomeId,
      primaryAssetIds: values.primaryAssetIds,
      ...scenarioEntryInput(proposals, values.entry),
    });
  };

  return (
    <div className="flex flex-col gap-8">
      <div>
        <Text as="h1" variant="title-md" className="font-bold"><Trans>Create Risk Scenario</Trans></Text>
        <Text variant="content-compact" className="mt-1 text-default-secondary">
          <Trans>Define a risk scenario by selecting an outcome and target assets.</Trans>
        </Text>
      </div>

      <WizardStepIndicator steps={steps} currentStep={currentStep} />

      <form noValidate onSubmit={(e) => e.preventDefault()} className="flex flex-col gap-6">
        {steps[currentStep]?.key === 'organization' && (
          <div className="flex flex-col gap-4">
            <Text as="h2" variant="title-sm" className="font-semibold"><Trans>Select a risk scope</Trans></Text>
            <Text variant="content-compact" className="text-default-secondary">
              <Trans>Which risk scope is this risk scenario about?</Trans>
            </Text>
            <WizardSelectionGrid
              items={organizations ?? []}
              selectedId={selectedOrganizationId || null}
              onSelect={selectOrganization}
            />
          </div>
        )}

        {steps[currentStep]?.key === 'outcome' && (
          <div className="flex flex-col gap-4">
            <Text as="h2" variant="title-sm" className="font-semibold"><Trans>Select an Attack Outcome</Trans></Text>
            <Text variant="content-compact" className="text-default-secondary">
              <Trans>What is the expected impact of this threat?</Trans>
            </Text>
            <WizardSelectionGrid
              items={attackOutcomes ?? []}
              selectedId={attackOutcomeId || null}
              onSelect={selectOutcome}
            />
          </div>
        )}

        {steps[currentStep]?.key === 'entry' && (
          <div className="flex flex-col gap-4">
            <Text as="h2" variant="title-sm" className="font-semibold"><Trans>How the attack starts</Trans></Text>
            <Text variant="content-compact" className="text-default-secondary">
              <Trans>Choose how much of the attack the scenario prices and where it starts. Both can be changed on the scenario later.</Trans>
            </Text>
            <Controller
              control={form.control}
              name="entry"
              render={({ field }) => (
                <ScenarioEntryFields
                  proposals={proposals}
                  value={field.value}
                  onChange={field.onChange}
                  techniqueError={form.formState.errors.entry?.initialAccessTechniqueExternalId?.message}
                />
              )}
            />
          </div>
        )}

        {steps[currentStep]?.key === 'asset' && (
          <div className="flex flex-col gap-4">
            <Text as="h2" variant="title-sm" className="font-semibold"><Trans>Select Target Assets</Trans></Text>
            <Text variant="content-compact" className="text-default-secondary">
              <Trans>Select the primary assets impacted by this risk scenario.</Trans>
            </Text>
            {suggestedAssets.length > 0 && (
              <div className="flex flex-col gap-3">
                <Text as="span" variant="title-xs"><Trans>Suggested for this outcome</Trans></Text>
                <WizardMultiSelectionGrid
                  items={suggestedAssets}
                  selectedIds={primaryAssetIds}
                  onToggle={toggleAsset}
                />
              </div>
            )}
            {otherAssets.length > 0 && (
              <div className="flex flex-col gap-3">
                {suggestedAssets.length > 0 && (
                  <Text as="span" variant="title-xs" className="text-default-secondary"><Trans>Other assets</Trans></Text>
                )}
                <WizardMultiSelectionGrid
                  items={otherAssets}
                  selectedIds={primaryAssetIds}
                  onToggle={toggleAsset}
                />
              </div>
            )}
          </div>
        )}

        {steps[currentStep]?.key === 'review' && (
          <div className="flex flex-col gap-6">
            <Text as="h2" variant="title-sm" className="font-semibold"><Trans>Review & Create</Trans></Text>
            <Text variant="content-compact" className="text-default-secondary">
              <Trans>Review your selections, adjust the name if needed, and create the scenario.</Trans>
            </Text>

            {/* Summary grid */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {organizationId === undefined && (
                <ReviewSummaryCard
                  label={t`Risk scope`}
                  name={organizations?.find((organization) => organization.id === selectedOrganizationId)?.name ?? EMPTY_VALUE}
                />
              )}
              <ReviewSummaryCard label={t`Attack Outcome`} name={selectedOutcomeName ?? EMPTY_VALUE} />
              {proposals.includes('framing') && <ReviewSummaryCard label={t`Framing`} name={scenarioFramingNames()[entry.framing]} />}
              {proposals.includes('entry_path') && <ReviewSummaryCard label={t`Entry path`} name={proposals.includes('framing') && entry.framing === 'access_assumed' ? t`Not used, the capture is given` : entryPathLabel(entry, entryTechniques)} />}
              <ReviewSummaryCard label={t`Target Assets`} name={selectedAssetNames.length > 0 ? selectedAssetNames.join(', ') : EMPTY_VALUE} />
            </div>

            {/* Non-blocking: the scenario is legal, it simply recommends no loss driver. */}
            {!isLoadingCompatibleCategoryIds && compatibleCellCount === 0 && (
              <MissingDataAccordion
                title={t`No loss driver is recommended`}
                items={[{
                  key: 'no-recommendation',
                  label: t`Outcome and targets`,
                  description: t`This outcome and the business resources of these assets have no combination in the loss model. You can still create the scenario and price any driver.`,
                }]}
              />
            )}

            <Controller
              control={form.control}
              name="name"
              render={({ field, fieldState }) => (
                <Input
                  {...field}
                  label={t`Name`}
                  required
                  className="max-w-lg"
                  onChange={(e) => {
                    nameManuallyEdited.current = true;
                    field.onChange(e);
                  }}
                  error={fieldState.error?.message}
                />
              )}
            />
            <Controller
              control={form.control}
              name="description"
              render={({ field, fieldState }) => (
                <NullableInput
                  {...field}
                  label={t`Description`}
                  className="max-w-lg"
                  placeholder={t`Optional description`}
                  error={fieldState.error?.message}
                />
              )}
            />
            <div className="max-w-lg">
              <Controller
                control={form.control}
                name="ownerId"
                render={({ field, fieldState }) => (
                  <OwnerSelect
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    inputRef={field.ref}
                    label={t`Owner`}
                    error={fieldState.error?.message}
                  />
                )}
              />
            </div>
          </div>
        )}

        {/* Navigation buttons */}
        <div className="flex items-center justify-between border-t pt-4">
          <Button
            type="button"
            priority="secondary"
            onClick={currentStep === 0 ? navigateBack : handleBack}
          >
            {currentStep === 0 ? t`Cancel` : t`Back`}
          </Button>
          {currentStep < steps.length - 1
            ? (
              <Button type="button" onClick={handleNext}>
                {t`Next`}
              </Button>
            )
            : (
              <Button type="button" onClick={() => void form.handleSubmit(onSubmit)()} disabled={createRiskScenario.isPending}>
                {createRiskScenario.isPending ? t`Creating...` : t`Create Scenario`}
              </Button>
            )}
        </div>
      </form>
    </div>
  );
};
