import { RANSOMWARE_CONSTANTS } from './constants';

interface RansomwareSource {
  readonly authors: string,
  readonly title: string,
  readonly year: number,
  readonly url?: string,
  readonly terms: 'open' | 'public-domain',
  readonly licence?: string,
}

/** The only publications the engine cites: under an open licence or in the public domain, so the public repository may name them. */
export const RANSOMWARE_SOURCES = {
  'meyer-2023-mfa': {
    authors: 'Meyer et al.',
    title: 'How effective is multifactor authentication at deterring cyberattacks?',
    year: 2023,
    url: 'https://arxiv.org/abs/2305.00945',
    terms: 'open',
    licence: 'CC BY 4.0',
  },
  'cisa-2022-phishing-resistant-mfa': {
    authors: 'CISA',
    title: 'Implementing Phishing-Resistant MFA',
    year: 2022,
    url: 'https://www.cisa.gov/sites/default/files/publications/fact-sheet-implementing-phishing-resistant-mfa-508c.pdf',
    terms: 'public-domain',
  },
  'nist-800-63b-4': {
    authors: 'NIST',
    title: 'SP 800-63B-4, Digital Identity Guidelines: Authentication and Authenticator Management',
    year: 2025,
    url: 'https://doi.org/10.6028/NIST.SP.800-63B-4',
    terms: 'public-domain',
  },
  'nsa-2019-tls-inspection': {
    authors: 'NSA',
    title: 'Managing Risk from Transport Layer Security Inspection',
    year: 2019,
    url: 'https://media.defense.gov/2019/Dec/16/2002225460/-1/-1/0/INFO%20SHEET%20%20MANAGING%20RISK%20FROM%20TRANSPORT%20LAYER%20SECURITY%20INSPECTION.PDF',
    terms: 'public-domain',
  },
  'montaruli-2023-waf': {
    authors: 'Montaruli et al.',
    title: 'ModSec-AdvLearn: Countering Adversarial SQL Injections with Robust Machine Learning',
    year: 2023,
    url: 'https://arxiv.org/abs/2308.04964',
    terms: 'open',
    licence: 'CC BY-SA 4.0',
  },
  'cisa-msisac-2023-stopransomware': {
    authors: 'CISA and MS-ISAC',
    title: '#StopRansomware Guide',
    year: 2023,
    url: 'https://www.cisa.gov/stopransomware/ransomware-guide',
    terms: 'public-domain',
  },
  'ncsc-offline-backups': {
    authors: 'UK NCSC',
    title: 'Offline backups in an online world',
    year: 2019,
    url: 'https://www.ncsc.gov.uk/blog-post/offline-backups-in-an-online-world',
    terms: 'open',
    licence: 'OGL v3.0',
  },
  'asd-2023-essential-eight': {
    authors: 'Australian Signals Directorate',
    title: 'Essential Eight Maturity Model',
    year: 2023,
    url: 'https://www.cyber.gov.au/business-government/asds-cyber-security-frameworks/essential-eight/essential-eight-maturity-model',
    terms: 'open',
    licence: 'CC BY 4.0',
  },
  'dsit-2025-breaches-survey': {
    authors: 'UK DSIT',
    title: 'Cyber Security Breaches Survey 2025',
    year: 2025,
    url: 'https://www.gov.uk/government/statistics/cyber-security-breaches-survey-2025',
    terms: 'open',
    licence: 'OGL v3.0',
  },
} as const satisfies Readonly<Record<string, RansomwareSource>>;

export type RansomwareSourceId = keyof typeof RANSOMWARE_SOURCES;

/** The sources a cell of the grids names, from its `sourceKey`; none for a key no cell holds. */
export const sourcesOfKey = (sourceKey: string): ReadonlyArray<RansomwareSourceId> => {
  const [controlId, key, rung] = sourceKey.split('/');
  const { entryStrength, backupRestoredShare, unrestoredDowntimeRatio } = RANSOMWARE_CONSTANTS;
  if (controlId === 'BKP') {
    const cell = key === 'recovery' && rung !== undefined
      ? (backupRestoredShare.value as Readonly<Record<string, { readonly sources?: ReadonlyArray<RansomwareSourceId> }>>)[rung]
      : key === 'unrestored-downtime-ratio' ? unrestoredDowntimeRatio.value : undefined;
    return cell?.sources ?? [];
  }
  const cell = (entryStrength.value as Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, { readonly sources?: ReadonlyArray<RansomwareSourceId> }>>> | undefined>>>)[controlId ?? '']?.[key ?? '']?.[rung ?? ''];
  return cell?.sources ?? [];
};
