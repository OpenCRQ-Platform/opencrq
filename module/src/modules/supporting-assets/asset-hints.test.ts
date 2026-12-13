import { describe, expect, it } from 'vitest';
import type { AiTargetAssetProperties, AssetObservation, IdentityAssetProperties, MachineAssetProperties } from './types';
import type { ObservationAssetHints } from './observation-message';
import type { NormalizedAssetHints } from './asset-hints';
import { assetHintIdentities, matchAssetHints, normalizeAssetHints } from './asset-hints';

let seq = 0;

const base = (source: string, properties: AssetObservation['properties']): AssetObservation => ({
  id: `obs-${seq++}`,
  connectorId: `connector-${source}`,
  origin: 'connector',
  source,
  sourceAssetId: `src-${seq}`,
  reportedName: null,
  reportedCategoryId: 'host',
  reportedSubcategoryId: null,
  reportedDescription: null,
  reportedExposure: 'unknown',
  reportedCriticality: 'unknown',
  externalReference: null,
  reportedUrl: null,
  reportedLinkedPerson: null,
  firstSeenAt: null,
  lastSeenAt: null,
  sourceLastActivityAt: new Date(0),
  properties,
});

const machine = (props: Partial<Omit<MachineAssetProperties, 'family'>>, source = 'microsoft_graph'): AssetObservation => base(source, {
  family: 'machine',
  hostname: null,
  ipAddresses: [],
  macAddresses: [],
  seenIp: null,
  hardwareUuid: null,
  directoryDeviceId: null,
  cloudVmId: null,
  cloudResourceId: null,
  cloudProvider: null,
  cloudNativeType: null,
  cloudRegion: null,
  platform: null,
  arch: null,
  vendor: null,
  model: null,
  operatingSystem: null,
  osVersion: null,
  isEol: null,
  agentExternalReference: null,
  agentExecutorType: null,
  ...props,
});

const identity = (props: Partial<Omit<IdentityAssetProperties, 'family'>>): AssetObservation => ({
  ...base('microsoft_graph', {
    family: 'identity',
    directoryObjectId: null,
    cloudSid: null,
    onPremSid: null,
    userPrincipalName: null,
    accountDomain: null,
    accountName: null,
    directoryType: null,
    identityProvider: null,
    department: null,
    jobTitle: null,
    isEnabled: null,
    assignedRoles: [],
    privilegedPimRoles: [],
    ...props,
  }),
  reportedCategoryId: 'identity',
});

const aiTarget = (props: Partial<Omit<AiTargetAssetProperties, 'family'>>): AssetObservation => base('xtm_one', {
  family: 'ai_target',
  provider: null,
  endpointUrl: null,
  normalizedEndpointUrl: null,
  model: null,
  modality: null,
  systemPrompt: null,
  ...props,
});

const hints = (raw: ObservationAssetHints): NormalizedAssetHints => {
  const normalized = normalizeAssetHints(raw);
  if (normalized === null) {
    throw new Error('no hint');
  }
  return normalized;
};

describe('normalizeAssetHints', () => {
  it('reads each hint as the identity matcher reads the same value off a connector', () => {
    expect(normalizeAssetHints({
      hostname: ' DMZ-Web-01 ',
      fqdn: 'dmz-web-01.Corp.Example.',
      cloudId: ' i-0abc ',
      macAddresses: ['AA-BB-CC-DD-EE-01'],
      sid: 's-1-5-21-1-2-3-1001',
    })).toMatchObject({
      hostKeys: ['dmz-web-01', 'dmz-web-01.corp.example'],
      cloudIds: ['i-0abc'],
      macAddresses: ['aabbccddee01'],
      sid: 'S-1-5-21-1-2-3-1001',
    });
  });

  it('reads no hint at all, an empty one or an IP literal as a host name as nothing to match on', () => {
    expect(normalizeAssetHints(undefined)).toBeNull();
    expect(normalizeAssetHints({ hostname: '  ', fqdn: null })).toBeNull();
    expect(normalizeAssetHints({ hostname: '10.0.0.4' })).toBeNull();
  });
});

describe('assetHintIdentities', () => {
  it('looks a host name up with and without the root dot it may be stored with, and never a source asset id', () => {
    const identities = assetHintIdentities([hints({ fqdn: 'web.corp.example.' })]);
    expect(identities.sourceAssetIds).toEqual([]);
    expect(identities.machine?.hostnames).toEqual(['web.corp.example', 'web.corp.example.']);
  });

  it('leaves the machine family out when no hint names a machine, so the read does not take every asset', () => {
    expect(assetHintIdentities([hints({ sid: 'S-1-5-21-1-2-3-1001' })]).machine).toBeUndefined();
  });
});

describe('matchAssetHints', () => {
  it('names the one asset a host name, an FQDN or a cloud id matches on its own', () => {
    const candidates = [
      { assetId: 'a', observation: machine({ hostname: 'dmz-web-01.' }) },
      { assetId: 'b', observation: machine({ hostname: 'srv.corp.example', cloudVmId: 'vm-7' }) },
    ];
    expect(matchAssetHints(hints({ hostname: 'DMZ-WEB-01' }), candidates)).toEqual({ assetId: 'a' });
    expect(matchAssetHints(hints({ fqdn: 'SRV.corp.example.' }), candidates)).toEqual({ assetId: 'b' });
    expect(matchAssetHints(hints({ cloudId: 'vm-7' }), candidates)).toEqual({ assetId: 'b' });
  });

  it('never reads a short name as the full one it starts', () => {
    const candidates = [{ assetId: 'a', observation: machine({ hostname: 'web.corp.example' }) }];
    expect(matchAssetHints(hints({ hostname: 'web' }), candidates)).toBeNull();
  });

  it('answers several when the deciding hint names two assets, and nothing when it names none', () => {
    const candidates = [
      { assetId: 'a', observation: machine({ hostname: 'web' }) },
      { assetId: 'b', observation: machine({ hostname: 'web' }, 'crowdstrike') },
    ];
    expect(matchAssetHints(hints({ hostname: 'web' }), candidates)).toEqual({ several: true });
    expect(matchAssetHints(hints({ hostname: 'db' }), candidates)).toBeNull();
  });

  it('lets the strongest hint decide, so a host name shared by two assets does not hide the hardware id naming one', () => {
    const candidates = [
      { assetId: 'a', observation: machine({ hostname: 'web', hardwareUuid: 'hw-1' }) },
      { assetId: 'b', observation: machine({ hostname: 'web', hardwareUuid: 'hw-2' }) },
    ];
    expect(matchAssetHints(hints({ hostname: 'web', hardwareUuid: 'hw-2' }), candidates)).toEqual({ assetId: 'b' });
  });

  it('rules out a host name match whose stronger identifier disagrees', () => {
    const candidates = [{ assetId: 'a', observation: machine({ hostname: 'web', hardwareUuid: 'hw-1' }) }];
    expect(matchAssetHints(hints({ hostname: 'web', hardwareUuid: 'hw-9' }), candidates)).toBeNull();
  });

  it('rules out a MAC match whose host name disagrees, as the matcher does for a shared dock', () => {
    const candidates = [{ assetId: 'a', observation: machine({ hostname: 'laptop-1', macAddresses: ['aabbccddee01'] }) }];
    expect(matchAssetHints(hints({ hostname: 'laptop-2', macAddresses: ['aa:bb:cc:dd:ee:01'] }), candidates)).toBeNull();
    expect(matchAssetHints(hints({ macAddresses: ['aa:bb:cc:dd:ee:01'] }), candidates)).toEqual({ assetId: 'a' });
  });

  it('matches a Defender machine id against a Defender asset id and an MDE agent reference', () => {
    const candidates = [
      { assetId: 'a', observation: { ...machine({}), sourceAssetId: 'mde-1' } },
      { assetId: 'b', observation: machine({ agentExternalReference: 'mde-2', agentExecutorType: 'mde' }, 'openaev') },
    ];
    expect(matchAssetHints(hints({ defenderMachineId: 'mde-1' }), candidates)).toEqual({ assetId: 'a' });
    expect(matchAssetHints(hints({ defenderMachineId: 'mde-2' }), candidates)).toEqual({ assetId: 'b' });
  });

  it('matches an identity by its directory object id or a SID, and an AI target by its endpoint', () => {
    const candidates = [
      { assetId: 'i', observation: identity({ directoryObjectId: 'obj-1', onPremSid: 'S-1-5-21-1-2-3-1001' }) },
      { assetId: 't', observation: aiTarget({ normalizedEndpointUrl: 'https://llm.corp.example/v1' }) },
    ];
    expect(matchAssetHints(hints({ directoryObjectId: 'obj-1' }), candidates)).toEqual({ assetId: 'i' });
    expect(matchAssetHints(hints({ sid: 's-1-5-21-1-2-3-1001' }), candidates)).toEqual({ assetId: 'i' });
    expect(matchAssetHints(hints({ endpointUrl: 'https://LLM.corp.example/v1/' }), candidates)).toEqual({ assetId: 't' });
  });
});
