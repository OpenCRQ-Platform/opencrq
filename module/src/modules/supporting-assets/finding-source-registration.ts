import type { ObservationNamespaces } from './observation-message';
import { RESERVED_FINDING_NAMESPACES, XTM_ONE_DEFAULT_NAMESPACE, XTM_ONE_RELAYED_PROVIDERS } from './constants';

/**
 * XTM One's registration, written at its first push. A connector's is written with the connector by
 * the trigger `integration_settings_register_finding_source`, which holds the defaults per source.
 */
export const XTM_ONE_REGISTRATION = {
  source: 'xtm_one',
  namespaces: ['cve', XTM_ONE_DEFAULT_NAMESPACE, ...XTM_ONE_RELAYED_PROVIDERS],
  defaultNamespace: XTM_ONE_DEFAULT_NAMESPACE,
  closesItself: true,
} as const;

/** A person adds a CVE, or in tests a technique expectation, and registers nowhere. */
export const MANUAL_NAMESPACES: ObservationNamespaces = { namespaces: ['cve', 'openaev'], defaultNamespace: 'cve' };

/**
 * The namespace a weakness XTM One relays is filed under: its provider's, unless the registration
 * does not declare it or it is one the platform's own sources file under, then the default. Never
 * dropped: the provider already prefixes the weakness's name.
 */
export const pushedWeaknessNamespace = (provider: string, registration: ObservationNamespaces): string => {
  const namespace = provider.trim().toLowerCase();
  const reserved: ReadonlyArray<string> = RESERVED_FINDING_NAMESPACES;
  return registration.namespaces.includes(namespace) && !reserved.includes(namespace) && namespace !== registration.defaultNamespace
    ? namespace
    : registration.defaultNamespace;
};
