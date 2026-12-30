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
import { Button, Icon, Link, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { ENTERPRISE_TRIAL_URL, FILIGRAN_CONTACT_URL } from '../enterprise-offer-urls';

interface OfferLinkProps {
  href: string,
  label: string,
  priority: ComponentProps<typeof Button>['priority'],
  withIcon: boolean,
}

const OfferLink: FunctionComponent<OfferLinkProps> = ({ href, label, priority, withIcon }) => (
  <Button priority={priority} asChild>
    <a href={href} target="_blank" rel="noopener noreferrer">
      <span>
        {label}
        {' '}
        <span className="sr-only">{t`(opens in a new tab)`}</span>
      </span>
      {withIcon && <Icon name="external-link" size={16} />}
    </a>
  </Button>
);

interface EnterpriseOfferLinksProps {
  /** Off in a dialog, whose buttons carry no icon in the design system. */
  withIcon?: boolean,
}

/** The two buttons of the offer, for the caller's own row: a dialog puts them in its footer. */
export const EnterpriseOfferLinks: FunctionComponent<EnterpriseOfferLinksProps> = ({ withIcon }) => (
  <>
    <OfferLink href={FILIGRAN_CONTACT_URL} label={t`Contact sales`} priority="secondary" withIcon={withIcon === true} />
    <OfferLink href={ENTERPRISE_TRIAL_URL} label={t`Start free trial`} priority="primary" withIcon={withIcon === true} />
  </>
);

interface EnterpriseOfferProps {
  /** `null` for a reader who cannot install the license, or without an XTM One to install it in. */
  installUrl: string | null,
}

/** The ways to the Enterprise Edition, for a Community platform only: the caller checks the edition. */
export const EnterpriseOffer: FunctionComponent<EnterpriseOfferProps> = ({ installUrl }) => (
  <div className="flex flex-col gap-3">
    {installUrl !== null && (
      <div>
        <Link href={installUrl} external externalLabel={t`(opens in a new tab)`}>{t`Install the license in XTM One`}</Link>
      </div>
    )}
    <Text as="p" variant="content-compact" className="text-default-secondary">
      {t`The free trial is for XTM One: its license is installed there, and covers OpenCRQ once this instance is connected to it.`}
    </Text>
  </div>
);
