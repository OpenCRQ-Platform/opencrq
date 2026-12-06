const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const HOST_NAME_MAX_LENGTH = 253;

/** Punycode for an internationalized name, through the URL parser both the browser and Node carry. */
const toAscii = (host: string): string | null => {
  if (/^[\x21-\x7e]*$/.test(host)) {
    return host;
  }
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return null;
  }
};

/**
 * The host name a typed domain names, lower-cased, without scheme, credentials, port, path or trailing
 * dot, or null when it names none: an IP address, a single label, a wildcard or a malformed label.
 */
export const normalizeThirdPartyDomain = (input: string): string | null => {
  const withoutScheme = input.trim().toLowerCase().replace(SCHEME, '');
  const authority = withoutScheme.split(/[/?#]/, 1)[0] ?? '';
  const host = toAscii(authority.slice(authority.lastIndexOf('@') + 1).replace(/:\d*$/, '').replace(/\.$/, ''));
  if (host === null || host.length === 0 || host.length > HOST_NAME_MAX_LENGTH) {
    return null;
  }
  const labels = host.split('.');
  const topLevel = labels.at(-1) ?? '';
  return labels.length >= 2 && labels.every((label) => LABEL.test(label)) && !/^\d+$/.test(topLevel) ? host : null;
};

/** The normalized domains, duplicates dropped in their first place, and the inputs that name no host. */
export const normalizeThirdPartyDomains = (inputs: ReadonlyArray<string>): { domains: Array<string>, invalid: Array<string> } => {
  const domains = new Set<string>();
  const invalid: Array<string> = [];
  for (const input of inputs) {
    const domain = normalizeThirdPartyDomain(input);
    if (domain === null) {
      invalid.push(input);
    } else {
      domains.add(domain);
    }
  }
  return { domains: [...domains], invalid };
};
