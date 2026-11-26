import {
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Text,
} from '@filigran/design-system';
import { plural } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { AssetCategory, SupportToPrimaryLinkRole } from '@app/module/client';
import type { FunctionComponent, ReactNode } from 'react';
import { useState } from 'react';
import type { ExpandChoice, FoldedAsset } from '../graph-expand-utils';
import { getAssetCategoryLabel } from '../../../utils';
import { getLinkRoleLabel } from '../link-role-labels';
import { expandChoices, pickFolded } from '../graph-expand-utils';
import { FOLD_PAGE_SIZE } from '../supporting-asset-folds-utils';

/** A press that closed nothing yet: the second click of the double-click that opened the dialog lands on its overlay. */
const OPENING_CLICK_MS = 500;

export interface ExpandTarget {
  /** The node the assets are drawn next to. */
  nodeId: string,
  name: string,
  assets: Array<FoldedAsset>,
  /** The node's providers past the depth, which only a deeper walk draws. */
  beyondDepth: number,
}

interface ExpandFoldedDialogProps {
  target: ExpandTarget | null,
  onExpand: (nodeId: string, assetIds: Array<string>) => void,
  /** Draws one more level of the whole graph; left out once every level is drawn. */
  onDeepen?: () => void,
  onClose: () => void,
}

const toggled = <K extends string>(set: ReadonlySet<K>, key: K, on: boolean): Set<K> => {
  const next = new Set(set);
  if (on) {
    next.add(key);
  } else {
    next.delete(key);
  }
  return next;
};

interface ChoiceListProps<K extends string> {
  title: ReactNode,
  choices: Array<ExpandChoice<K>>,
  ticked: ReadonlySet<K>,
  labelOf: (key: K) => string,
  onTick: (key: K, on: boolean) => void,
}

const ChoiceList = <K extends string>({ title, choices, ticked, labelOf, onTick }: ChoiceListProps<K>) => (
  <fieldset className="flex flex-col gap-2">
    <legend className="mb-2">
      <Text as="span" variant="content-caption" className="text-default-secondary">{title}</Text>
    </legend>
    {choices.map((choice) => {
      const label = labelOf(choice.key);
      const { count } = choice;
      return (
        <Checkbox
          key={choice.key}
          checked={ticked.has(choice.key)}
          onCheckedChange={(checked) => onTick(choice.key, checked === true)}
          label={<Trans>{label} ({count})</Trans>}
        />
      );
    })}
  </fieldset>
);

const ExpandFoldedForm: FunctionComponent<Pick<ExpandFoldedDialogProps, 'onExpand' | 'onDeepen'> & { target: ExpandTarget }> = ({ target, onExpand, onDeepen }) => {
  const [types, setTypes] = useState<ReadonlySet<AssetCategory>>(new Set());
  const [roles, setRoles] = useState<ReadonlySet<SupportToPrimaryLinkRole>>(new Set());
  const choices = expandChoices(target.assets);
  const picked = pickFolded(target.assets, types, roles);
  const { name, beyondDepth } = target;
  const drawable = Math.min(picked.length, FOLD_PAGE_SIZE);
  const folded = target.assets.length;
  return (
    <>
      <DialogTitle><Trans>Expand {name}</Trans></DialogTitle>
      <DialogDescription>
        {folded > 0
          ? plural(folded, {
            one: '# asset is folded next to it. Tick the types to draw, and the roles to keep to.',
            other: '# assets are folded next to it. Tick the types to draw, and the roles to keep to.',
          })
          : <Trans>Nothing is folded next to it.</Trans>}
      </DialogDescription>
      <DialogBody className="flex flex-col gap-5">
        {choices.types.length > 0 && (
          <ChoiceList
            title={<Trans>Types</Trans>}
            choices={choices.types}
            ticked={types}
            labelOf={getAssetCategoryLabel}
            onTick={(key, on) => setTypes(toggled(types, key, on))}
          />
        )}
        {choices.roles.length > 0 && (
          <ChoiceList
            title={<Trans>Roles</Trans>}
            choices={choices.roles}
            ticked={roles}
            labelOf={getLinkRoleLabel}
            onTick={(key, on) => setRoles(toggled(roles, key, on))}
          />
        )}
        {picked.length > FOLD_PAGE_SIZE && (
          <Text as="p" variant="content-caption" className="text-default-secondary">
            {plural(FOLD_PAGE_SIZE, {
              one: 'Only # asset is drawn at a time, expand again for the next ones.',
              other: 'Only # assets are drawn at a time, expand again for the next ones.',
            })}
          </Text>
        )}
        {beyondDepth > 0 && (
          <Text as="p" variant="content-caption" className="text-default-secondary">
            {plural(beyondDepth, {
              one: '# more lies past the depth, which only one more level of the whole graph draws.',
              other: '# more lie past the depth, which only one more level of the whole graph draws.',
            })}
          </Text>
        )}
      </DialogBody>
      <DialogFooter>
        <DialogClose asChild>
          <Button priority="secondary"><Trans>Cancel</Trans></Button>
        </DialogClose>
        {beyondDepth > 0 && onDeepen !== undefined && (
          <DialogClose asChild>
            <Button priority="secondary" onClick={onDeepen}><Trans>Draw one more level</Trans></Button>
          </DialogClose>
        )}
        <DialogClose asChild>
          <Button disabled={picked.length === 0} onClick={() => onExpand(target.nodeId, picked)}>
            {picked.length === 0 ? <Trans>Expand</Trans> : plural(drawable, { one: 'Draw # asset', other: 'Draw # assets' })}
          </Button>
        </DialogClose>
      </DialogFooter>
    </>
  );
};

/** OpenCTI's investigation expand, on folded assets: counts by type and role, minus what is drawn, and only the ticked ones come in. */
export const ExpandFoldedDialog: FunctionComponent<ExpandFoldedDialogProps> = ({ target, onExpand, onDeepen, onClose }) => {
  const [openedAt, setOpenedAt] = useState(0);
  return (
    <Dialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      {target !== null && (
        <DialogContent
          size="sm"
          onOpenAutoFocus={() => setOpenedAt(Date.now())}
          onPointerDownOutside={(event) => {
            if (Date.now() - openedAt < OPENING_CLICK_MS) {
              event.preventDefault();
            }
          }}
        >
          <ExpandFoldedForm key={target.nodeId} target={target} onExpand={onExpand} onDeepen={onDeepen} />
        </DialogContent>
      )}
    </Dialog>
  );
};
