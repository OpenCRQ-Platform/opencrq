import { TLS_PQC_CHECK_NAMES } from './constants';

/**
 * The evidence OpenCRQ's own adapters write when their source gives none, which a finding's history
 * is worded from. Every such sentence is built here or by `xtmOneReason`, and `OPENCRQ_WORDING` must
 * match each of them, or a screen shows it as the source's own words.
 */
export const REPORTED_BY_OPENAEV = 'Reported by OpenAEV';

export const REPORTED_BY_DEFENDER = 'Reported by Microsoft Defender';

const TEST_VERDICTS = ['Prevented', 'Not prevented', 'Detected', 'Not detected'] as const;

export type TestVerdict = (typeof TEST_VERDICTS)[number];

export const testVerdictWording = (verdict: TestVerdict, platform: string): string => `${verdict} by ${platform}`;

export const checkPassWording = (checkName: string, port: number | null): string => (port === null ? checkName : `${checkName} on port ${port}`);

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const OPENCRQ_WORDING = new RegExp(`^(?:${[
  'Reported(?: fixed)? by .+ through XTM One',
  'Withdrawn by XTM One',
  escaped(REPORTED_BY_OPENAEV),
  escaped(REPORTED_BY_DEFENDER),
  `(?:${TEST_VERDICTS.join('|')}) by .+`,
  `(?:${Object.values(TLS_PQC_CHECK_NAMES).map(escaped).join('|')})(?: on port \\d+)?`,
].join('|')})$`);

/** The evidence as the source worded it, null when OpenCRQ wrote it. */
export const sourceWordsOf = (evidence: string | null): string | null =>
  (evidence === null || evidence.trim() === '' || OPENCRQ_WORDING.test(evidence) ? null : evidence);
