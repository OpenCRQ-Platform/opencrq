import {
  Button,
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Text,
} from '@filigran/design-system';
import type { AddableLinkEffect, CapabilityFunction } from '@app/module/client';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { SingleSelectField } from '../../../../components/shared';
import { useTRPC } from '../../../../lib';
import { effectDescription, effectLabel, functionLabel } from '../ui/function-badge';
import { addableEffectsOf } from '../utils/link-effect-utils';

interface AddTechniqueDialogProps {
  open: boolean,
  onOpenChange: (open: boolean) => void,
  capabilityFunction: CapabilityFunction,
  coveredTechniqueIds: Array<string>,
  onConfirm: (techniqueId: string, effect: AddableLinkEffect) => void,
}

export const AddTechniqueDialog: FunctionComponent<AddTechniqueDialogProps> = ({
  open,
  onOpenChange,
  capabilityFunction,
  coveredTechniqueIds,
  onConfirm,
}) => {
  const trpc = useTRPC();
  const [techniqueId, setTechniqueId] = useState<string | null>(null);
  const [effect, setEffect] = useState<AddableLinkEffect | null>(null);
  const { data: techniques } = useQuery(trpc.mitreAttack.getTechniques.queryOptions(undefined, { enabled: open }));

  const isPrevention = capabilityFunction === 'prevent';
  const covered = new Set(coveredTechniqueIds);
  const options = (techniques ?? [])
    .filter((technique) => !covered.has(technique.id))
    .map((technique) => ({ label: `${technique.externalId} - ${technique.name}`, value: technique.id }));
  const effects = addableEffectsOf(capabilityFunction);
  const effectOptions = effects.map((value) => ({ label: `${functionLabel(capabilityFunction)} · ${effectLabel(value)}`, value }));

  const close = () => {
    setTechniqueId(null);
    setEffect(null);
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          close();
        }
      }}
    >
      <DialogContent>
        <DialogTitle><Trans>Link a technique</Trans></DialogTitle>
        <DialogDescription>
          {isPrevention
            ? <Trans>Pick a technique this control prevents. The addition lands on prevention and is kept across catalogue updates.</Trans>
            : <Trans>Pick a technique this control detects. The addition lands on detection and is kept across catalogue updates.</Trans>}
        </DialogDescription>

        <DialogBody className="flex flex-col gap-4">
          <SingleSelectField
            options={options}
            value={techniqueId}
            onChange={setTechniqueId}
            label={t`Technique`}
            placeholder={t`Select a technique`}
            emptyMessage={t`No techniques found`}
          />
          <SingleSelectField
            options={effectOptions}
            value={effect}
            onChange={(value) => setEffect(effects.find((candidate) => candidate === value) ?? null)}
            label={t`Effect on the attack`}
            placeholder={t`Select what the control does against it`}
            emptyMessage={t`No effects found`}
          />
          {effect !== null && <Text variant="content-compact" className="-mt-2 text-default-secondary">{effectDescription(effect)}</Text>}
        </DialogBody>

        <DialogFooter>
          <DialogClose asChild>
            <Button priority="secondary" onClick={close}><Trans>Cancel</Trans></Button>
          </DialogClose>
          <Button
            disabled={techniqueId === null || effect === null}
            onClick={() => {
              if (techniqueId !== null && effect !== null) {
                onConfirm(techniqueId, effect);
              }
              close();
            }}
          >
            <Trans>Link</Trans>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
