/**
 * OpenAEV's grouping of security tools (its `SECURITY_PLATFORM_TYPE`), turned into the catalogue's
 * controls: a test OpenAEV reports for a platform type is one test of each of its controls, one
 * message per control. A type with no control is valid (vulnerability scanning blocks and detects
 * nothing), as is a control no type implements. An EDR implements no operating system hardening.
 * The literals are OpenAEV's and must not be reworded.
 */
export const OPENAEV_PLATFORM_TYPE_CONTROLS: Readonly<Record<string, ReadonlyArray<string>>> = {
  EDR: ['EDR'],
  XDR: ['EDR', 'NDR', 'SEG'],
  SIEM: ['SIEM'],
  SOAR: ['SOC'],
  NDR: ['NDR', 'IPS'],
  ISPM: ['IDP', 'IGA'],
  LLM_FIREWALL: ['AIGW'],
  AI_GATEWAY: ['AIGW'],
  VULNERABILITY_SCANNER: [],
};

/** The controls of an OpenAEV platform type, none for a type the table does not name. */
export const openaevPlatformTypeControls = (platformType: string): ReadonlyArray<string> =>
  (Object.hasOwn(OPENAEV_PLATFORM_TYPE_CONTROLS, platformType) ? OPENAEV_PLATFORM_TYPE_CONTROLS[platformType] ?? [] : []);
