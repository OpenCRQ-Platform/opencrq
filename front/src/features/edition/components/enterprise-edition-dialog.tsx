/*
Copyright (c) 2026 Filigran SAS

This file is part of the OpenCRQ Enterprise Edition ("EE") and is
licensed under the OpenCRQ Enterprise Edition License (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    https://github.com/OpenCRQ-Platform/opencrq/blob/main/LICENSE

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
*/

import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Icon,
} from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import type { FunctionComponent, RefObject } from 'react';
import { useCanManagePlatform } from '../../../hooks/utils/use-can-manage-platform';
// Direct module imports: the xtm-one barrel reaches Ask Ariane, which imports this dialog.
import { useXtmOneSettings } from '../../xtm-one/hooks/use-xtm-one-settings';
import { toHttpUrl } from '../../xtm-one/utils/to-http-url';
import { xtmOneLicenseSettingsUrl } from '../filigran-license-utils';

interface EnterpriseEditionDialogProps {
  open: boolean,
  onOpenChange: (open: boolean) => void,
  /** Radix gives the focus back to a `DialogTrigger` only, and the button that opens this dialog sits outside it. */
  returnFocusRef: RefObject<HTMLElement | null>,
  title: string,
  adminDescription: string,
  memberDescription: string,
}

export const EnterpriseEditionDialog: FunctionComponent<EnterpriseEditionDialogProps> = ({
  open,
  onOpenChange,
  returnFocusRef,
  title,
  adminDescription,
  memberDescription,
}) => {
  // Read while the dialog is closed, so it never opens on the wrong audience's text.
  const canManagePlatform = useCanManagePlatform();
  const { data: settings } = useXtmOneSettings();
  const xtmOneUrl = settings?.configured === true ? toHttpUrl(settings.url) : null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="sm"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocusRef.current?.focus();
        }}
      >
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{canManagePlatform ? adminDescription : memberDescription}</DialogDescription>
        <DialogFooter>
          <DialogClose asChild>
            <Button priority="secondary">{t`Close`}</Button>
          </DialogClose>
          {canManagePlatform && xtmOneUrl !== null && (
            <Button asChild>
              <a href={xtmOneLicenseSettingsUrl(xtmOneUrl)} target="_blank" rel="noopener noreferrer">
                {t`Install the license in XTM One`}
                <Icon name="external-link" size={16} />
              </a>
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
