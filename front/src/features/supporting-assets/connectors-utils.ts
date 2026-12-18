/**
 * A source row survives its connector's deletion with `connectorId` nulled (the FK is
 * `onDelete: 'set null'`), so counting sources alone would offer to hand a finding back to
 * automation no connector can actually refresh. Only a source with a live connector counts.
 */
export const hasLiveConnectorSource = (sources: ReadonlyArray<{ connectorId: string | null }>): boolean =>
  sources.some((s) => s.connectorId !== null);

export const ownSourceNames = (sources: ReadonlyArray<{ source: string | null }>): Array<string> =>
  [...new Set(sources.flatMap((s) => (s.source === null ? [] : [s.source])))];

/** Resync hands hand-set fields back to automation: it needs both a field to hand back and a live connector to take it. */
export const canResyncWithConnectors = (manualFieldCount: number, sources: ReadonlyArray<{ connectorId: string | null }>): boolean =>
  manualFieldCount > 0 && hasLiveConnectorSource(sources);

// OpenCTI only resolves ids it could have generated: `<type>--<uuid>`. Fabricated ids such as the
// platform seed's `intrusion-set--seed-salt-typhoon` are rejected here rather than at each caller.
const RESOLVABLE_STIX_ID = /^[a-z][a-z0-9-]*--[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * Deep link to a STIX object on the tenant's OpenCTI platform, through the universal id route.
 *
 * Returns null when the platform is not configured or the id is not one OpenCTI can resolve, which
 * is what the callers render on: no link rather than a dead one.
 */
export const buildOpenCtiObjectLink = (baseUrl: string | null | undefined, stixId: string | null): string | null => {
  const trimmed = baseUrl?.trim();
  if (!trimmed || !stixId || !RESOLVABLE_STIX_ID.test(stixId)) {
    return null;
  }
  try {
    const platform = new URL(trimmed);
    // Appended to the platform's own path, never resolved from the root: an OpenCTI served under a
    // base path (`app:base_path`) would otherwise lose that prefix and the link would 404.
    platform.pathname = `${platform.pathname.replace(/\/$/, '')}/dashboard/id/${stixId}`;
    return platform.toString();
  } catch {
    return null;
  }
};
