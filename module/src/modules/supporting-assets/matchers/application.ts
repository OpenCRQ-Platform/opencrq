import type { AssetObservation } from '../types';
import { normalizeEndpointUrl } from '../normalization';

export interface ApplicationIdentityIndex {
  resolve: (observation: AssetObservation) => string | undefined,
  register: (assetId: string, observation: AssetObservation) => void,
  /** The family's veto, offered to the common tier — see `FamilyIdentityIndex`. */
  disagreesWith: (assetId: string, observation: AssetObservation) => boolean,
}

/**
 * The address an application is reached at: scheme dropped (an `http` and an `https` report of one
 * site are one site), host lower-cased, default port, trailing slash, query and fragment dropped.
 * `null` for anything that does not parse as an absolute URL.
 */
export const normalizeApplicationUrl = (url: string | null | undefined): string | null => {
  const normalized = normalizeEndpointUrl(url);
  if (normalized === null) {
    return null;
  }
  const withoutScheme = normalized.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  return withoutScheme.split('?', 1)[0] ?? null;
};

/** A path and the one-word qualifier a source writes after it, one space between: `acme/app/image (container)`. */
const QUALIFIED_PATH = /^([^\s()]+) \([^\s()]+\)$/;

/**
 * A name that is an address or a repository path, never a free label: it carries a dot or a slash
 * and no whitespace (`kibana.acme.io`, `acme/platform: CI`, `github.com/acme/platform`). A label such
 * as `CI` or `Payroll` names nothing two reporters could only agree on by identity, so it never joins.
 *
 * A package of a repository is named by its path and its kind (`acme/app/image (container)`). The kind
 * stays in the key: the container and the npm package of one path are two assets, and a path without
 * a kind is a third.
 *
 * Stored names are looked up in SQL (`findCandidateAssetObservationsForIdentities`) with their inner
 * whitespace untouched: a name whose inner spacing would have to change is refused, never rewritten.
 */
export const normalizeApplicationName = (name: string | null | undefined): string | null => {
  const trimmed = name?.trim().toLowerCase().replace(/\.$/, '');
  if (!trimmed) {
    return null;
  }
  if (QUALIFIED_PATH.exec(trimmed)?.[1]?.includes('/')) {
    return trimmed;
  }
  // `owner/repo: Workflow` is how a source names a pipeline of a repository: its one space is part
  // of the path, any other whitespace makes it a label.
  return /[./]/.test(trimmed) && !/\s/.test(trimmed.replace(/: /g, ':')) ? trimmed : null;
};

/** The host of a normalised application URL: what a name reported as a bare FQDN is compared to. */
const hostOf = (normalizedUrl: string): string => normalizedUrl.split('/', 1)[0]?.replace(/:\d+$/, '') ?? normalizedUrl;

/**
 * The keys an observation is matched on, strongest first, each scoped to the reported category so a
 * repository and a web site never meet: the normalised URL, then the address-like name (and the
 * URL's bare host, so an asset reported by URL by one source and by hostname by another still meet).
 */
const keysOf = (observation: AssetObservation): { url: string | null, names: Array<string> } => {
  const category = observation.reportedCategoryId;
  const url = normalizeApplicationUrl(observation.reportedUrl);
  const names = new Set<string>();
  const name = normalizeApplicationName(observation.reportedName);
  if (name !== null) {
    names.add(`${category}::name::${name}`);
  }
  if (url !== null && category !== 'source_code') {
    names.add(`${category}::name::${hostOf(url)}`);
  }
  return { url: url === null ? null : `${category}::url::${url}`, names: [...names] };
};

/**
 * `application` family: web applications, SaaS applications and source code (opencrq #767). Two
 * tiers, exact match only, inside one reported category: (1) the normalised URL, (2) an address-like
 * name (an FQDN, a repository full name). A name-tier match is vetoed when both sides carry URLs
 * that disagree: two sites can share a display name, never an address.
 */
export const buildApplicationIdentityIndex = (): ApplicationIdentityIndex => {
  const assetIdByKey = new Map<string, string>();
  const urlsByAssetId = new Map<string, Set<string>>();

  const register: ApplicationIdentityIndex['register'] = (assetId, observation) => {
    const { url, names } = keysOf(observation);
    for (const key of [...(url === null ? [] : [url]), ...names]) {
      if (!assetIdByKey.has(key)) {
        assetIdByKey.set(key, assetId);
      }
    }
    if (url !== null) {
      const urls = urlsByAssetId.get(assetId) ?? new Set<string>();
      urls.add(url);
      urlsByAssetId.set(assetId, urls);
    }
  };

  const disagreesWith: ApplicationIdentityIndex['disagreesWith'] = (assetId, observation) => {
    const { url } = keysOf(observation);
    const urls = urlsByAssetId.get(assetId);
    return url !== null && urls !== undefined && urls.size > 0 && !urls.has(url);
  };

  const resolve: ApplicationIdentityIndex['resolve'] = (observation) => {
    const { url, names } = keysOf(observation);
    if (url !== null) {
      const byUrl = assetIdByKey.get(url);
      if (byUrl !== undefined) {
        return byUrl;
      }
    }
    for (const key of names) {
      const byName = assetIdByKey.get(key);
      if (byName !== undefined && !disagreesWith(byName, observation)) {
        return byName;
      }
    }
    return undefined;
  };

  return { resolve, register, disagreesWith };
};
