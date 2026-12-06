import { RadioGroup, Text, Textarea } from '@filigran/design-system';
import { zodResolver } from '@hookform/resolvers/zod';
import { t } from '@lingui/core/macro';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { COVERAGE_BUCKETS, STRENGTH_RUNGS } from '@app/module/client';
import type { CoverageBucket, StrengthRung } from '@app/module/client';
import type { FunctionComponent } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import type { CapabilityDetail } from '../types/capability';
import { ControlIdPill, DrawerForm, DrawerFormActions, FormDrawer, useFormDrawerContext } from '../../../../components/shared';
import { RadioCard } from '../../../../components/shared/radio-card';
import { useToast, useTRPC } from '../../../../lib';
import { coverageLabel } from '../ui/coverage-label';
import { namedRungScale, strengthLabel } from '../ui/strength-label';
import { namedRungsOf } from '../utils/named-rungs-utils';

const formSchema = z.object({
  strengthRung: z.enum(STRENGTH_RUNGS),
  coverageBucket: z.enum(COVERAGE_BUCKETS).nullable(),
  comment: z.string(),
});

type FormValues = z.infer<typeof formSchema>;

const isStrengthRung = (value: string): value is StrengthRung => STRENGTH_RUNGS.some((rung) => rung === value);
const isCoverageBucket = (value: string): value is CoverageBucket => COVERAGE_BUCKETS.some((bucket) => bucket === value);

/**
 * Sets a layer's level as the control's own drawer would, through the same declaration. A layer
 * never declared needs its coverage too, since a first declaration names both.
 */
const LayerEditForm: FunctionComponent<{ layer: CapabilityDetail }> = ({ layer }) => {
  const trpc = useTRPC();
  const router = useRouter();
  const { toast } = useToast();
  const { closeDrawer } = useFormDrawerContext();
  const named = namedRungsOf(layer);
  const scale = namedRungScale(named);
  const isFirstDeclaration = layer.assessment === null;
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      strengthRung: layer.assessment?.strengthRung ?? 'L0',
      coverageBucket: layer.assessment?.coverageBucket ?? null,
      comment: '',
    },
  });
  const coverageBucket = useWatch({ control: form.control, name: 'coverageBucket' });
  const upsertAssessment = useMutation(trpc.controlCapabilities.upsertAssessment.mutationOptions({ meta: { skipSuccessToast: true } }));

  const onSubmit = async (values: FormValues) => {
    const input = {
      capabilityId: layer.id,
      strengthRung: values.strengthRung,
      coverageBucket: isFirstDeclaration ? values.coverageBucket : null,
      reattach: [],
      comment: values.comment.trim() || null,
    };
    try {
      await upsertAssessment.mutateAsync(input);
    } catch {
      // The global mutation handler has already reported it.
      return;
    }
    toast({ description: t`Layer level updated successfully.` });
    await router.invalidate();
    closeDrawer();
  };

  return (
    <DrawerForm
      form={form}
      onSubmit={onSubmit}
      footer={<DrawerFormActions isPending={upsertAssessment.isPending} disabled={isFirstDeclaration && coverageBucket === null} />}
    >
      <Controller
        control={form.control}
        name="strengthRung"
        render={({ field }) => (
          <div className="flex flex-col gap-3">
            <Text as="span" variant="title-xs">{t`Level`}</Text>
            <RadioGroup
              value={field.value}
              onValueChange={(next) => {
                if (isStrengthRung(next)) {
                  field.onChange(next);
                }
              }}
              aria-label={t`Level`}
              className="flex flex-col gap-3"
            >
              {(scale ?? STRENGTH_RUNGS.map((rung) => ({ rung, name: strengthLabel(rung), meaning: '' }))).map(({ rung, name, meaning }) => (
                <RadioCard key={rung} value={rung} title={name} description={meaning} />
              ))}
            </RadioGroup>
          </div>
        )}
      />
      {isFirstDeclaration && (
        <Controller
          control={form.control}
          name="coverageBucket"
          render={({ field }) => (
            <div className="flex flex-col gap-3">
              <Text as="span" variant="title-xs">{t`Coverage`}</Text>
              <Text variant="content-compact" className="text-default-secondary">
                {t`This layer was never declared: say how much of its perimeter it covers, once. Only its level is asked afterwards.`}
              </Text>
              <RadioGroup
                value={field.value ?? undefined}
                onValueChange={(next) => {
                  if (isCoverageBucket(next)) {
                    field.onChange(next);
                  }
                }}
                aria-label={t`Coverage`}
                className="grid grid-cols-2 gap-3"
              >
                {COVERAGE_BUCKETS.map((bucket) => (
                  <RadioCard key={bucket} value={bucket} title={coverageLabel(bucket)} description="" />
                ))}
              </RadioGroup>
            </div>
          )}
        />
      )}
      <Controller
        control={form.control}
        name="comment"
        render={({ field, fieldState }) => (
          <Textarea label={t`Comment`} rows={3} {...field} error={fieldState.error?.message} />
        )}
      />
    </DrawerForm>
  );
};

export const LayerEditDrawer: FunctionComponent<{ layer: CapabilityDetail, onClose: () => void }> = ({ layer, onClose }) => {
  const externalId = layer.externalId;
  return (
    <FormDrawer
      open
      onClose={onClose}
      title={t`Edit the layer ${externalId}`}
      overline={layer.name}
      badge={<ControlIdPill externalId={layer.externalId} size="compact" />}
    >
      <LayerEditForm layer={layer} />
    </FormDrawer>
  );
};
