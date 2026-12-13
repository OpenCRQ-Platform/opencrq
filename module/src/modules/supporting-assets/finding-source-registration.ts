import type { FindingDefinitionKind } from './constants';
import { RESERVED_FINDING_NAMESPACES, XTM_ONE_DEFAULT_NAMESPACE, XTM_ONE_RELAYED_PROVIDERS } from './constants';

export interface RegisteredNamespaces {
  namespaces: ReadonlyArray<string>,
  defaultNamespace: string,
}

/** Written at XTM One's first push. */
export const XTM_ONE_REGISTRATION = {
  source: 'xtm_one',
  namespaces: ['cve', XTM_ONE_DEFAULT_NAMESPACE, ...XTM_ONE_RELAYED_PROVIDERS],
  defaultNamespace: XTM_ONE_DEFAULT_NAMESPACE,
  closesItself: true,
} as const;

/**
 * The namespace a weakness XTM One relays is filed under: its provider's, unless the registration
 * does not declare it or it is one the platform's own sources file under, then the default. Never
 * dropped: the provider already prefixes the weakness's name.
 */
export const pushedWeaknessNamespace = (provider: string, registration: RegisteredNamespaces): string => {
  const namespace = provider.trim().toLowerCase();
  const reserved: ReadonlyArray<string> = RESERVED_FINDING_NAMESPACES;
  return registration.namespaces.includes(namespace) && !reserved.includes(namespace) && namespace !== registration.defaultNamespace
    ? namespace
    : registration.defaultNamespace;
};

/**
 * The namespace a pushed message's definition is stored under, read from its kind and its sub-source:
 * a vulnerability keeps the one its finding's columns give.
 */
export const pushedDefinitionNamespace = (
  message: { kind: FindingDefinitionKind, subSource?: string | null },
  registration: RegisteredNamespaces,
): string | null => (message.kind === 'vulnerability' ? null : pushedWeaknessNamespace(message.subSource ?? '', registration));
