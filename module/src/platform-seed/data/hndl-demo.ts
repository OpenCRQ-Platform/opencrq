import type { SupportToPrimaryLinkRole } from '../../modules/asset-dependencies/link-roles';
import type { CheckVerdict, CheckVerdictSource } from '../../modules/openaev-connector/schema';
import type { AssetCategory, AssetCriticality, AssetSubcategory, MisconfigurationKind } from '../../modules/supporting-assets/constants';
import type { SupportingAssetExposure } from '../../modules/supporting-assets/schema';
import { deriveSeedId } from '../../seed-ids';

/**
 * The harvest now, decrypt later demonstration estate of the Acme tenant: the assets carrying two
 * primary assets' data, what OpenAEV's post-quantum TLS check said of them over two waves, a third party
 * the threat intelligence names as a victim, and the actors that intelligence describes.
 */

export type HndlPrimaryAsset = 'customer' | 'research';

/** Two runs of the same OpenAEV simulation, a few weeks apart: an asset checked by both has a lifeline. */
/** OpenAEV's default tenant, where an OpenAEV with a single tenant keeps everything. */
export const HNDL_OPENAEV_TENANT_ID = '2cffad3a-0001-4078-b0e2-ef74274022c3';

/** The OpenAEV scenario both waves' simulations were launched from, a weekly recurrence of the `tls-pqc` check. */
export const HNDL_OPENAEV_SCENARIO = {
  id: '6b2e9d4f-1c7a-4f3e-8d5b-2a9c0e7f1b33',
  name: 'Weekly post-quantum TLS check',
  tags: ['post-quantum'],
  // OpenAEV's cron, seconds first: Mondays at 06:00.
  recurrence: '0 0 6 * * 1',
} as const;

export const HNDL_CHECK_WAVES = [
  { daysAgo: 41, injectId: '3f6c1a2e-7b4d-4e8a-9c1f-5a2b7d9e0c41', simulationId: '8a1d4c7e-2f5b-4a9c-b3e6-0d7f1a2c4e91' },
  { daysAgo: 9, injectId: '3f6c1a2e-7b4d-4e8a-9c1f-5a2b7d9e0c09', simulationId: '8a1d4c7e-2f5b-4a9c-b3e6-0d7f1a2c4e92' },
] as const;

export interface HndlDefect {
  kind: MisconfigurationKind,
  port: number | null,
  /** The injector's own sentence, the endpoint first. */
  line: string,
}

interface HndlCheck {
  wave: 0 | 1,
  verdict: CheckVerdict,
  source: CheckVerdictSource,
  defects: Array<HndlDefect>,
}

export interface HndlAssetSpec {
  name: string,
  description: string,
  hostname: string,
  categoryId: AssetCategory,
  subcategoryId: AssetSubcategory,
  exposure: SupportingAssetExposure,
  criticality: AssetCriticality,
  links: Array<{ primaryAsset: HndlPrimaryAsset, roles: Array<SupportToPrimaryLinkRole> }>,
  /** Oldest first. An asset no check reached is untested. */
  checks: Array<HndlCheck>,
  thirdPartyEndpoint?: true,
}

const noHybrid = (hostname: string, port: number): HndlDefect => ({
  kind: 'no_hybrid_key_exchange',
  port,
  line: `${hostname}:${port}: key exchange negotiated X25519 only, X25519MLKEM768 not offered`,
});
const legacyProtocol = (hostname: string, port: number): HndlDefect => ({
  kind: 'legacy_protocol',
  port,
  line: `${hostname}:${port}: TLS 1.0 and TLS 1.1 still accepted`,
});
const noTls13 = (hostname: string, port: number): HndlDefect => ({
  kind: 'no_tls13',
  port,
  line: `${hostname}:${port}: highest protocol offered is TLS 1.2`,
});
const shortKey = (hostname: string, port: number): HndlDefect => ({
  kind: 'key_below_transition_floor',
  port,
  line: `${hostname}:${port}: host key RSA 2048 bits, below the 3072-bit transition floor`,
});

type HndlLink = HndlAssetSpec['links'][number];

const transmitsCustomer: HndlLink = { primaryAsset: 'customer', roles: ['transmits'] };
const storesCustomer: HndlLink = { primaryAsset: 'customer', roles: ['stores'] };

export const HNDL_ASSET_SPECS: ReadonlyArray<HndlAssetSpec> = [
  {
    name: 'Customer API Gateway',
    description: 'Public REST gateway in front of the account and payment APIs used by partner fintechs and the open banking channel.',
    hostname: 'api.acme-bank.example',
    categoryId: 'web_application',
    subcategoryId: 'web_api',
    exposure: 'internet_facing',
    criticality: 'very_high',
    links: [{ primaryAsset: 'customer', roles: ['transmits', 'processes'] }],
    checks: [
      {
        wave: 0,
        verdict: 'failed',
        source: 'trace',
        defects: [noHybrid('api.acme-bank.example', 443), legacyProtocol('api.acme-bank.example', 443)],
      },
      { wave: 1, verdict: 'failed', source: 'trace', defects: [noHybrid('api.acme-bank.example', 443)] },
    ],
  },
  {
    name: 'Mobile Banking Backend API',
    description: 'Backend for the iOS and Android banking apps: login, balances, transfers and card controls.',
    hostname: 'mobile-api.acme-bank.example',
    categoryId: 'web_application',
    subcategoryId: 'web_api',
    exposure: 'internet_facing',
    criticality: 'high',
    links: [transmitsCustomer],
    checks: [
      { wave: 0, verdict: 'passed', source: 'trace', defects: [] },
      {
        wave: 1,
        verdict: 'failed',
        source: 'trace',
        defects: [noHybrid('mobile-api.acme-bank.example', 443), noTls13('mobile-api.acme-bank.example', 443)],
      },
    ],
  },
  {
    name: 'Customer Data Lake Storage',
    description: 'Object storage holding the nightly extracts of customer accounts and transactions for analytics.',
    hostname: 'datalake.internal.acme-bank.example',
    categoryId: 'cloud_resource',
    subcategoryId: 'storage',
    exposure: 'internal',
    criticality: 'high',
    links: [storesCustomer],
    checks: [{ wave: 1, verdict: 'passed', source: 'trace', defects: [] }],
  },
  {
    name: 'Statement Archive SFTP',
    description: 'SFTP server where monthly customer statements are archived and picked up by the print and mail provider.',
    hostname: 'sftp.acme-bank.example',
    categoryId: 'host',
    subcategoryId: 'server',
    exposure: 'internet_facing',
    criticality: 'high',
    links: [{ primaryAsset: 'customer', roles: ['stores', 'transmits'] }],
    checks: [{ wave: 1, verdict: 'failed', source: 'deduction', defects: [noHybrid('sftp.acme-bank.example', 22), shortKey('sftp.acme-bank.example', 22)] }],
  },
  {
    name: 'Branch VPN Concentrator',
    description: 'IPsec and TLS VPN concentrator connecting the branch network to the core banking data center.',
    hostname: 'vpn.acme-bank.example',
    categoryId: 'network_device',
    subcategoryId: 'vpn_gateway',
    exposure: 'internet_facing',
    criticality: 'high',
    links: [transmitsCustomer],
    checks: [{ wave: 1, verdict: 'skipped', source: 'trace', defects: [] }],
  },
  {
    name: 'Payments Message Bus',
    description: 'Message broker carrying customer payment instructions between the channels and the core banking system.',
    hostname: 'mq-payments.internal.acme-bank.example',
    categoryId: 'host',
    subcategoryId: 'server',
    exposure: 'internal',
    criticality: 'very_high',
    links: [transmitsCustomer],
    checks: [],
  },
  {
    name: 'Quant Research Workbench',
    description: 'Compute cluster where the quantitative research team trains and back-tests its credit and pricing models.',
    hostname: 'quant-wb.internal.acme-bank.example',
    categoryId: 'host',
    subcategoryId: 'server',
    exposure: 'internal',
    criticality: 'high',
    links: [{ primaryAsset: 'research', roles: ['stores', 'processes'] }],
    checks: [],
  },
  {
    name: 'Model Repository',
    description: 'Git service hosting the model source code, notebooks and validation reports of the quantitative research team.',
    hostname: 'models.acme-bank.example',
    categoryId: 'web_application',
    subcategoryId: 'website',
    exposure: 'internet_facing',
    criticality: 'high',
    links: [{ primaryAsset: 'research', roles: ['stores'] }],
    checks: [
      { wave: 0, verdict: 'passed', source: 'trace', defects: [] },
      { wave: 1, verdict: 'passed', source: 'trace', defects: [] },
    ],
  },
  {
    name: 'Ledgerline Ingestion API',
    description: 'Ledgerline Analytics endpoint receiving the daily model inputs and anonymised customer cohorts for benchmarking.',
    hostname: 'ingest.ledgerline-analytics.example',
    categoryId: 'web_application',
    subcategoryId: 'web_api',
    exposure: 'internet_facing',
    criticality: 'high',
    links: [{ primaryAsset: 'research', roles: ['transmits'] }, transmitsCustomer],
    checks: [{
      wave: 1,
      verdict: 'failed',
      source: 'trace',
      defects: [noHybrid('ingest.ledgerline-analytics.example', 443), legacyProtocol('ingest.ledgerline-analytics.example', 443)],
    }],
    thirdPartyEndpoint: true,
  },
  {
    name: 'Ledgerline Secure File Drop',
    description: 'Ledgerline Analytics file transfer service where back-test results are returned to the research team.',
    hostname: 'files.ledgerline-analytics.example',
    categoryId: 'web_application',
    subcategoryId: 'web_service',
    exposure: 'internet_facing',
    criticality: 'medium',
    links: [{ primaryAsset: 'research', roles: ['transmits'] }],
    checks: [{ wave: 1, verdict: 'passed', source: 'trace', defects: [] }],
    thirdPartyEndpoint: true,
  },
  {
    name: 'Corporate Website',
    description: 'Public marketing website of Acme Bank, hosted by the web agency.',
    hostname: 'www.acme-bank.example',
    categoryId: 'web_application',
    subcategoryId: 'website',
    exposure: 'internet_facing',
    criticality: 'low',
    links: [],
    checks: [{ wave: 1, verdict: 'passed', source: 'trace', defects: [] }],
  },
  {
    name: 'Legacy Partner Portal',
    description: 'Older portal still used by a few correspondent banks to exchange reconciliation files.',
    hostname: 'partners.acme-bank.example',
    categoryId: 'web_application',
    subcategoryId: 'website',
    exposure: 'internet_facing',
    criticality: 'medium',
    links: [],
    checks: [{
      wave: 1,
      verdict: 'failed',
      source: 'trace',
      defects: [noHybrid('partners.acme-bank.example', 443), legacyProtocol('partners.acme-bank.example', 443), noTls13('partners.acme-bank.example', 443)],
    }],
  },
];

/** The OpenAEV asset id the check reports an asset under: its source's own id. */
export const hndlOpenaevAssetId = (specIndex: number): string => `5c0e2b7a-91d3-4f68-a2c4-${String(specIndex + 1).padStart(12, '0')}`;

export const HNDL_PRIMARY_ASSET_LIFETIME_YEARS = { customer: 25, research: 8 } as const;

/**
 * TLS and its post-quantum key exchange layer as Acme declares them: TLS on every flow, the hybrid
 * exchange offered on about 70 % of them. A layer counts at most at its control's coverage, so the
 * layer's declaration holds only with TLS declared at least as wide.
 */
export const HNDL_TLS_ASSESSMENTS = [
  { externalId: 'TLS-PQC', strength: 'L1', coverage: 'L2', declaredDaysAgo: 60 },
  { externalId: 'TLS', strength: 'L2', coverage: 'L3', declaredDaysAgo: 120 },
] as const;

/** The captures a year the analyst sets on the scenario taking the access to the traffic as given. */
export const HNDL_ACCESS_ASSUMED_TEF = { min: 0.2, likely: 0.5, max: 1.5 } as const;

type StixObject = Record<string, unknown> & { id: string, type: string };

const SPEC_VERSION = '2.1';

export const LEDGERLINE_ORGANIZATION_STIX_ID = 'identity--7e3b1c9a-4d2f-4b8e-a6c1-2f9d0e5b8a31';
const PRODUCER_STIX_ID = 'identity--2a9f4e1c-6b3d-4c7a-8e5f-1d0c9b8a7e62';
const FINANCE_SECTOR_STIX_ID = 'identity--c4e8a2f1-9d3b-4a6c-b7e0-5f1a2d3c4b73';
const USA_STIX_ID = 'location--b1d7e3a9-5c2f-4e8b-9a6d-0c3f2e1b4a84';

const GLASS_LANTERN_STIX_ID = 'intrusion-set--4f8a2c6e-1b9d-4e3a-8c7f-0a5b2d9e6c15';
const COBALT_MERIDIAN_STIX_ID = 'intrusion-set--9c3e7a1f-5d2b-4f8e-a0c6-3b1d8e4f2a26';
const BRASS_FERRET_STIX_ID = 'intrusion-set--1e6b9d3a-7c4f-4a2e-b8d1-6f0a3c5e9b37';

const TECHNIQUE_NAMES: Record<string, string> = {
  'T1005': 'Data from Local System',
  'T1018': 'Remote System Discovery',
  'T1020': 'Automated Exfiltration',
  'T1021': 'Remote Services',
  'T1040': 'Network Sniffing',
  'T1041': 'Exfiltration Over C2 Channel',
  'T1056': 'Input Capture',
  'T1059': 'Command and Scripting Interpreter',
  'T1068': 'Exploitation for Privilege Escalation',
  'T1071': 'Application Layer Protocol',
  'T1078': 'Valid Accounts',
  'T1082': 'System Information Discovery',
  'T1105': 'Ingress Tool Transfer',
  'T1114': 'Email Collection',
  'T1133': 'External Remote Services',
  'T1190': 'Exploit Public-Facing Application',
  'T1213': 'Data from Information Repositories',
  'T1539': 'Steal Web Session Cookie',
  'T1547': 'Boot or Logon Autostart Execution',
  'T1557': 'Adversary-in-the-Middle',
  'T1560': 'Archive Collected Data',
  'T1562': 'Impair Defenses',
  'T1566': 'Phishing',
  'T1570': 'Lateral Tool Transfer',
  'T1602': 'Data from Configuration Repository',
  'T1657': 'Financial Theft',
};

/** Routine tradecraft every actor holds, so the attack walk has a move before each objective. */
const WALK_BACKBONE = ['T1566', 'T1190', 'T1059', 'T1547', 'T1068', 'T1562', 'T1018', 'T1082', 'T1021', 'T1570', 'T1071', 'T1105'];

interface MirrorActorSpec {
  stixId: string,
  slug: string,
  name: string,
  aliases: Array<string>,
  description: string,
  labels: Array<string>,
  primaryMotivation: string,
  secondaryMotivations: Array<string>,
  resourceLevel: string | null,
  /** Sector names besides Finance, which every actor targets. */
  otherSectors: Array<string>,
  firstSeenDaysAgo: number,
  techniques: Array<{ ext: string, days: number, confidence: number }>,
  /** Whether the actor names the third party's organization among its victims. */
  targetsThirdParty: boolean,
}

const MIRROR_ACTORS: ReadonlyArray<MirrorActorSpec> = [
  {
    stixId: GLASS_LANTERN_STIX_ID,
    slug: 'glass-lantern',
    name: 'Glass Lantern',
    aliases: ['TEMP.Lumen'],
    description: 'Collects encrypted VPN and TLS traffic at internet exchange points and cloud interconnects of financial institutions and their service providers, retaining it at scale rather than decrypting it.',
    labels: ['harvest-now-decrypt-later'],
    primaryMotivation: 'organizational-gain',
    secondaryMotivations: [],
    resourceLevel: null,
    otherSectors: [],
    firstSeenDaysAgo: 900,
    techniques: [
      { ext: 'T1040', days: 12, confidence: 80 },
      { ext: 'T1557', days: 20, confidence: 75 },
      { ext: 'T1133', days: 35, confidence: 70 },
      { ext: 'T1078', days: 48, confidence: 70 },
    ],
    targetsThirdParty: true,
  },
  {
    stixId: COBALT_MERIDIAN_STIX_ID,
    slug: 'cobalt-meridian',
    name: 'Cobalt Meridian',
    aliases: ['Meridian Panda'],
    description: 'State-sponsored cyber espionage group stealing intellectual property, negotiation positions and confidential communications from banks and financial regulators, with long-dwell access to network infrastructure.',
    labels: [],
    primaryMotivation: 'dominance',
    secondaryMotivations: ['espionage'],
    resourceLevel: 'government',
    otherSectors: ['Government and administrations'],
    firstSeenDaysAgo: 2200,
    techniques: [
      { ext: 'T1040', days: 15, confidence: 85 },
      { ext: 'T1114', days: 22, confidence: 80 },
      { ext: 'T1213', days: 30, confidence: 75 },
      { ext: 'T1005', days: 41, confidence: 75 },
      { ext: 'T1560', days: 55, confidence: 70 },
      { ext: 'T1041', days: 63, confidence: 70 },
    ],
    targetsThirdParty: true,
  },
  {
    stixId: BRASS_FERRET_STIX_ID,
    slug: 'brass-ferret',
    name: 'Brass Ferret',
    aliases: [],
    description: 'Financially motivated crew running card fraud and account takeover against retail banking customers, reselling stolen credentials on criminal forums.',
    labels: ['quantum-vulnerable-certificate', 'cybercrime'],
    primaryMotivation: 'personal-gain',
    secondaryMotivations: [],
    resourceLevel: 'organization',
    otherSectors: [],
    firstSeenDaysAgo: 700,
    techniques: [
      { ext: 'T1539', days: 8, confidence: 80 },
      { ext: 'T1056', days: 19, confidence: 75 },
      { ext: 'T1657', days: 27, confidence: 80 },
      { ext: 'T1078', days: 44, confidence: 70 },
    ],
    targetsThirdParty: false,
  },
];

const daysAgo = (now: Date, days: number): Date => new Date(now.getTime() - days * 86_400_000);
const iso = (date: Date): string => date.toISOString();

/**
 * The STIX objects the threat intelligence mirror holds for the demonstration, as OpenCTI's live
 * stream delivers them: the actors, what they use and target, and the third party's organization.
 */
export const buildHndlMirrorObjects = (now: Date): Array<StixObject> => {
  const stamped = iso(daysAgo(now, 60));
  const objects: Array<StixObject> = [
    { id: PRODUCER_STIX_ID, type: 'identity', spec_version: SPEC_VERSION, identity_class: 'organization', name: 'Northbridge Threat Research', created: stamped, modified: stamped },
    { id: LEDGERLINE_ORGANIZATION_STIX_ID, type: 'identity', spec_version: SPEC_VERSION, identity_class: 'organization', name: 'Ledgerline Analytics', description: 'Financial data analytics provider serving retail and investment banks.', created: stamped, modified: stamped },
    { id: FINANCE_SECTOR_STIX_ID, type: 'identity', spec_version: SPEC_VERSION, identity_class: 'class', name: 'Finance', created: stamped, modified: stamped },
    { id: USA_STIX_ID, type: 'location', spec_version: SPEC_VERSION, name: 'United States of America', country: 'United States of America', created: stamped, modified: stamped },
  ];
  const techniques = new Set<string>();
  const relationship = (actor: MirrorActorSpec, kind: string, relationshipType: 'uses' | 'targets', targetRef: string, days: number, confidence: number): StixObject => ({
    // A UUID, as OpenCTI's own: the screens link a relationship to OpenCTI only by a resolvable STIX id.
    id: `relationship--${deriveSeedId(`${actor.slug}-${kind}`, actor.stixId.slice('intrusion-set--'.length))}`,
    type: 'relationship',
    spec_version: SPEC_VERSION,
    relationship_type: relationshipType,
    source_ref: actor.stixId,
    target_ref: targetRef,
    created: iso(daysAgo(now, days)),
    modified: iso(daysAgo(now, days)),
    start_time: iso(daysAgo(now, days)),
    confidence,
    created_by_ref: PRODUCER_STIX_ID,
  });

  for (const actor of MIRROR_ACTORS) {
    const firstSeen = daysAgo(now, actor.firstSeenDaysAgo);
    objects.push({
      id: actor.stixId,
      type: 'intrusion-set',
      spec_version: SPEC_VERSION,
      name: actor.name,
      description: actor.description,
      aliases: actor.aliases,
      labels: actor.labels,
      confidence: 75,
      created: iso(firstSeen),
      modified: iso(daysAgo(now, 5)),
      first_seen: iso(firstSeen),
      last_seen: iso(daysAgo(now, 5)),
      primary_motivation: actor.primaryMotivation,
      secondary_motivations: actor.secondaryMotivations,
      ...(actor.resourceLevel === null ? {} : { resource_level: actor.resourceLevel }),
      created_by_ref: PRODUCER_STIX_ID,
    });
    objects.push(relationship(actor, 'sector', 'targets', FINANCE_SECTOR_STIX_ID, 14, 80));
    actor.otherSectors.forEach((name, index) => {
      const sectorStixId = `identity--hndl-demo-sector-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      if (!objects.some((object) => object.id === sectorStixId)) {
        objects.push({ id: sectorStixId, type: 'identity', spec_version: SPEC_VERSION, identity_class: 'class', name, created: stamped, modified: stamped });
      }
      objects.push(relationship(actor, `sector-${index + 1}`, 'targets', sectorStixId, 18, 80));
    });
    objects.push(relationship(actor, 'country', 'targets', USA_STIX_ID, 21, 75));
    if (actor.targetsThirdParty) {
      objects.push(relationship(actor, 'victim', 'targets', LEDGERLINE_ORGANIZATION_STIX_ID, actor.techniques[0].days + 3, 70));
    }
    const held = new Set(actor.techniques.map((technique) => technique.ext));
    const all = [
      ...actor.techniques,
      ...WALK_BACKBONE.filter((ext) => !held.has(ext)).map((ext) => ({ ext, days: 30, confidence: 55 })),
    ];
    all.forEach((technique, index) => {
      techniques.add(technique.ext);
      objects.push(relationship(actor, `technique-${index}`, 'uses', `attack-pattern--hndl-demo-${technique.ext.toLowerCase()}`, technique.days, technique.confidence));
    });
  }

  for (const ext of [...techniques].sort()) {
    objects.push({
      id: `attack-pattern--hndl-demo-${ext.toLowerCase()}`,
      type: 'attack-pattern',
      spec_version: SPEC_VERSION,
      name: TECHNIQUE_NAMES[ext] ?? ext,
      created: stamped,
      modified: stamped,
      external_references: [{ source_name: 'mitre-attack', external_id: ext, url: `https://attack.mitre.org/techniques/${ext}` }],
    });
  }
  return objects;
};
