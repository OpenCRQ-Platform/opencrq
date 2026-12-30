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

import type { ComponentProps, FunctionComponent } from 'react';
import { Button, Icon, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { ENTERPRISE_TRIAL_URL, FILIGRAN_CONTACT_URL } from '../enterprise-offer-urls';

interface OfferLinkProps {
  href: string,
  label: string,
  priority: ComponentProps<typeof Button>['priority'],
}

const OfferLink: FunctionComponent<OfferLinkProps> = ({ href, label, priority }) => (
  <Button priority={priority} asChild>
    <a href={href} target="_blank" rel="noopener noreferrer">
      {label}
      <Icon name="external-link" size={16} />
    </a>
  </Button>
);

interface EnterpriseOfferProps {
  /** `null` for a reader who cannot install the license, or without an XTM One to install it in. */
  installUrl: string | null,
}

/** The ways to the Enterprise Edition, for a Community platform only: the caller checks the edition. */
export const EnterpriseOffer: FunctionComponent<EnterpriseOfferProps> = ({ installUrl }) => (
  <div className="flex flex-col gap-3">
    <Text as="p" variant="content-compact" className="text-default-secondary">
      {t`The free trial is for XTM One: its license is installed there, and covers OpenCRQ once this instance is connected to it.`}
    </Text>
    <div className="flex flex-wrap gap-2">
      <OfferLink href={ENTERPRISE_TRIAL_URL} label={t`Start free trial`} priority="primary" />
      <OfferLink href={FILIGRAN_CONTACT_URL} label={t`Contact sales`} priority="secondary" />
      {installUrl !== null && <OfferLink href={installUrl} label={t`Install the license in XTM One`} priority="secondary" />}
    </div>
  </div>
);
