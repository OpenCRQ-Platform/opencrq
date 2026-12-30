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

import type { LicenseMessage, XtmOneLicenseState } from '../filigran-license-utils';
import { useCanManagePlatform } from '../../../hooks/utils/use-can-manage-platform';
// Direct module imports: the xtm-one barrel reaches Ask Ariane, which reads
// the edition, and the cycle would break at boot.
import { useXtmOneSettings } from '../../xtm-one/hooks/use-xtm-one-settings';
import { toHttpUrl } from '../../xtm-one/utils/to-http-url';
import { licenseMessage, offersEnterpriseEdition, xtmOneLicenseSettingsUrl } from '../filigran-license-utils';
import { useEnterpriseEdition } from './use-enterprise-edition';

interface XtmOneLicense {
  state: XtmOneLicenseState,
  message: LicenseMessage | null,
  offersEnterprise: boolean,
  /** `null` for a reader who cannot install the license, or when installing one in XTM One would not help. */
  installUrl: string | null,
}

/** What XTM One's state means for the Filigran license, shared by every surface that presents the Enterprise Edition. */
export const useXtmOneLicense = (): XtmOneLicense => {
  const isEnterpriseEdition = useEnterpriseEdition();
  const canManagePlatform = useCanManagePlatform();
  const { data: xtmOne } = useXtmOneSettings();
  const state: XtmOneLicenseState = {
    isEnterpriseEdition,
    xtmOneConfigured: xtmOne === undefined ? undefined : xtmOne.configured === true,
    registration: xtmOne?.registration,
    entitlementRefusal: xtmOne?.entitlementRefusal,
  };
  const message = licenseMessage(state);
  const xtmOneUrl = state.xtmOneConfigured === true ? toHttpUrl(xtmOne?.url) : null;
  const canInstall = canManagePlatform && (message === null || message.kind === 'install-in-xtm-one');
  return {
    state,
    message,
    offersEnterprise: offersEnterpriseEdition(state),
    installUrl: canInstall && xtmOneUrl !== null ? xtmOneLicenseSettingsUrl(xtmOneUrl) : null,
  };
};
