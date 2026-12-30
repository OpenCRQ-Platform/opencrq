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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@filigran/design-system';
import type { FunctionComponent, RefObject } from 'react';
import { useCanManagePlatform } from '../../../hooks/utils/use-can-manage-platform';
import { useXtmOneLicense } from '../hooks/use-xtm-one-license';
import { isXtmOneAnswerPending } from '../filigran-license-utils';
import { EnterpriseOffer, EnterpriseOfferLinks } from './enterprise-offer';
import { connectXtmOneText, LicenseMessageView } from './license-message-view';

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
  const { state, message, offersEnterprise, installUrl } = useXtmOneLicense();
  const isOffered = offersEnterprise || isXtmOneAnswerPending(state);
  const installDescription = canManagePlatform ? adminDescription : memberDescription;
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
        {message === null || message.kind === 'install-in-xtm-one'
          ? <DialogDescription>{state.xtmOneConfigured === false ? connectXtmOneText(canManagePlatform) : installDescription}</DialogDescription>
          : (
            <DialogDescription asChild>
              <div>
                <LicenseMessageView message={message} outageEdition={{ kind: 'community' }} canManagePlatform={canManagePlatform} elevation={1} />
              </div>
            </DialogDescription>
          )}
        {isOffered && (
          <>
            <EnterpriseOffer installUrl={installUrl} />
            <DialogFooter>
              <EnterpriseOfferLinks />
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};
