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

import { Alert, Button, Chip } from '@filigran/design-system';
import { i18n } from '@lingui/core';
import { msg, plural, t } from '@lingui/core/macro';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FunctionComponent } from 'react';
import type { LicenseType, ShownLicense } from '../filigran-license-utils';
import { SettingsCard, SettingsField } from '../../../components/shared';
import { EmptyValue } from '../../../components/ui/empty-value';
import { useCanManagePlatform } from '../../../hooks/utils/use-can-manage-platform';
import { useEditionStatus } from '../hooks/use-edition-status';
import { useXtmOneLicense } from '../hooks/use-xtm-one-license';
import { formatDate } from '../../../utils';
import { useTRPC } from '../../../lib';
import { installedLicenseRefusal, shownLicense } from '../filigran-license-utils';
import { licenseDaysRemaining } from '../license-expiry-utils';
import { xtmOneOutageEdition } from '../xtm-one-outage-consequence';
import { EnterpriseOffer, EnterpriseOfferLinks } from './enterprise-offer';
import { connectXtmOneText, LicenseMessageView } from './license-message-view';

const LICENSE_TYPE_LABELS: Record<LicenseType, () => string> = {
  standard: () => t`Standard`,
  lts: () => t`LTS (long-term support)`,
  trial: () => t`Trial`,
  nfr: () => t`NFR (not for resale)`,
  ci: () => t`CI (continuous integration)`,
};

const validityText = (expiresAt: Date): string => {
  const until = formatDate(expiresAt);
  const daysLeft = licenseDaysRemaining(expiresAt);
  // Only a license with a grace period keeps entitling past its own date.
  if (daysLeft === 0) {
    return i18n._({ id: '{until} (expired, in grace period)', message: '{until} (expired, in grace period)', values: { until } });
  }
  return plural(daysLeft, { one: `${until} (# day left)`, other: `${until} (# days left)` });
};

const toDate = (value: Date | string | null | undefined): Date | null => (value == null ? null : new Date(value));

const LicenseFields: FunctionComponent<{ license: ShownLicense }> = ({ license }) => (
  <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-x-6 gap-y-4">
    <SettingsField label={t`License type`}>
      {license.type !== null ? LICENSE_TYPE_LABELS[license.type]() : <EmptyValue />}
    </SettingsField>
    <SettingsField label={t`License valid until`}>
      {license.expiresAt !== null ? validityText(license.expiresAt) : <EmptyValue />}
    </SettingsField>
    <SettingsField label={t`Source`}>
      {license.source === 'local' ? t`Installed on this instance` : t`Distributed by XTM One`}
    </SettingsField>
  </div>
);

const useRefreshLicense = () => {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return async () => {
    // eslint-disable-next-line no-restricted-syntax -- the Filigran license lives in `platform_metadata`, which carries no trigger, so no doorbell rings when it is installed or removed.
    await Promise.all([queryClient.invalidateQueries(trpc.authStatus.queryFilter()), queryClient.invalidateQueries(trpc.edition.pathFilter())]);
  };
};

/**
 * The Filigran license comes from XTM One only (Filigran License v2, 17 Nov 2026): the card points
 * to XTM One and never offers to install one here. A license installed here before is still shown,
 * with "Remove"; the Enterprise Edition XTM One grants cannot be removed from OpenCRQ.
 */
export const FiligranLicenseCard: FunctionComponent = () => {
  const trpc = useTRPC();
  const { state, message, offersEnterprise, installUrl } = useXtmOneLicense();
  const { isEnterpriseEdition } = state;
  const { data: status } = useEditionStatus();
  const canManagePlatform = useCanManagePlatform();
  const { data: installed } = useQuery(trpc.edition.getFiligranLicense.queryOptions(undefined, {
    enabled: canManagePlatform,
    retry: false,
    meta: { skipErrorToast: true },
  }));
  const refresh = useRefreshLicense();
  const remove = useMutation(trpc.edition.removeFiligranLicense.mutationOptions({
    meta: { successMessage: msg`Filigran license removed.` },
    onSuccess: refresh,
  }));

  const input = {
    ...state,
    status: status && {
      licenseType: status.licenseType,
      licenseExpiresAt: toDate(status.licenseExpiresAt),
      licenseSource: status.licenseSource,
    },
    installed: installed == null ? installed : { ...installed, expiresAt: toDate(installed.expiresAt) },
  };
  const license = shownLicense(input);
  const installedRefusal = installedLicenseRefusal(input);
  const outageEdition = xtmOneOutageEdition(isEnterpriseEdition, license?.source ?? status?.licenseSource, toDate(status?.endsAt));

  return (
    <SettingsCard
      icon="key-round"
      title={t`Filigran license`}
      chip={(
        <Chip
          severity={isEnterpriseEdition ? 'ee' : 'neutral'}
          label={isEnterpriseEdition ? t`Enterprise Edition` : t`Community Edition`}
        />
      )}
    >
      {license !== null && <LicenseFields license={license} />}
      {installedRefusal !== null && (
        <Alert
          elevation={1}
          severity="warning"
          title={t`The Filigran license installed on this instance does not entitle it`}
          description={installedRefusal}
        />
      )}
      {message !== null && <LicenseMessageView message={message} outageEdition={outageEdition} canManagePlatform={canManagePlatform} />}
      {canManagePlatform && installed != null && (
        <div>
          <Button priority="secondary" onClick={() => remove.mutate()} disabled={remove.isPending}>
            {t`Remove`}
          </Button>
        </div>
      )}
      {state.xtmOneConfigured === false && <Alert elevation={1} severity="info" title={connectXtmOneText(canManagePlatform)} />}
      {offersEnterprise && (
        <>
          <EnterpriseOffer installUrl={installUrl} />
          <div className="flex flex-wrap gap-2">
            <EnterpriseOfferLinks withIcon />
          </div>
        </>
      )}
    </SettingsCard>
  );
};
