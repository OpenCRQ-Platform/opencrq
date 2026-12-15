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
import type { FunctionComponent } from 'react';
import { xtmOneLicenseSettingsUrl } from '../filigran-license-utils';

interface EnterpriseEditionDialogProps {
  open: boolean,
  onOpenChange: (open: boolean) => void,
  onCloseAutoFocus: (event: Event) => void,
  title: string,
  /** What a platform administrator is told, and what anyone else is told, to switch to Enterprise Edition. */
  adminDescription: string,
  memberDescription: string,
  canManagePlatform: boolean,
  xtmOneUrl: string | null,
}

/** Explains that a feature needs Enterprise Edition, with the license settings in XTM One for an administrator. */
export const EnterpriseEditionDialog: FunctionComponent<EnterpriseEditionDialogProps> = ({
  open,
  onOpenChange,
  onCloseAutoFocus,
  title,
  adminDescription,
  memberDescription,
  canManagePlatform,
  xtmOneUrl,
}) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent size="sm" onCloseAutoFocus={onCloseAutoFocus}>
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
