import type { EventOrigin, OpenCtiReaderAccess } from '@app/module';
import { openctiStreamObjects, streamObjectMarkingPolicy } from '@app/module';
import type { SQL } from 'drizzle-orm';
import { asc, eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantWithAdmin } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

const OCTI_EXTENSION = 'extension-definition--ea279b3e-5c71-4632-ac08-831c66a786ba';
const UNRESTRICTED_TYPES = [
  'Organization', 'Sector', 'Location', 'Region', 'Country', 'City', 'Administrative-Area', 'Position',
  'Marking-Definition', 'Label', 'External-Reference', 'Kill-Chain-Phase', 'Vocabulary',
];

const textArray = (values: ReadonlyArray<string>): SQL =>
  (values.length === 0 ? sql`'{}'::text[]` : sql`array[${sql.join(values.map((value) => sql`${value}`), sql`, `)}]::text[]`);
const jsonArray = (value: SQL): SQL => sql`(case when jsonb_typeof(${value}) = 'array' then ${value} else '[]'::jsonb end)`;

/**
 * The OpenCTI access rule as it was spelled inline, with `jsonb_array_elements` subqueries, before its
 * probes moved into SQL functions: kept to pin that rewrite, null included, on every body and reader
 * below. A deliberate change of the rule changes the expected admissions, never this copy, or the
 * comparison stops proving anything.
 */
const inlineAdmittedBody = (access: OpenCtiReaderAccess | null): SQL => {
  const extension = sql`(${openctiStreamObjects.data}->'extensions'->${OCTI_EXTENSION})`;
  const members = jsonArray(sql`${extension}->'authorized_members'`);
  const granted = jsonArray(sql`${extension}->'granted_refs_ids'`);
  const hasMembers = sql`(jsonb_array_length(${members}) > 0)`;
  const unrestricted = sql`(coalesce(${extension}->>'type', '') = any(${textArray(UNRESTRICTED_TYPES)}))`;
  if (access === null) {
    return sql`(not ${hasMembers} and (${unrestricted} or jsonb_array_length(${granted}) = 0))`;
  }
  if (access.bypass) {
    return sql`true`;
  }
  const memberIds = textArray([access.userId, ...access.organizationIds, ...access.groupIds]);
  const isMember = sql`exists(select 1 from jsonb_array_elements(${members}) as member where (member->>'id' = 'ALL' or member->>'id' = any(${memberIds})) and (select coalesce(bool_and(restriction = any(${textArray(access.groupIds)})), true) from jsonb_array_elements_text(${jsonArray(sql`member->'groups_restriction_ids'`)}) as restriction))`;
  const outside = access.platformOrganizationId !== null && !access.organizationIds.includes(access.platformOrganizationId);
  const shared = outside
    ? sql`(${extension}->>'id' = ${access.individualId ?? ''} or exists(select 1 from jsonb_array_elements_text(${granted}) as organization where organization = any(${textArray(access.organizationIds)})))`
    : sql`true`;
  return sql`((not ${hasMembers} or ${isMember}) and (${unrestricted} or ${hasMembers} or ${shared}))`;
};

const extension = (fields: Record<string, unknown>) => ({ extensions: { [OCTI_EXTENSION]: { id: 'internal-id', type: 'Intrusion-Set', ...fields } } });

/** Every shape the rule branches on, and malformed ones OpenCTI never writes. */
const BODIES: Record<string, Record<string, unknown>> = {
  'no extension': {},
  'extension not an object': { extensions: { [OCTI_EXTENSION]: 'Intrusion-Set' } },
  'no members, no grants': extension({}),
  'empty members and grants': extension({ authorized_members: [], granted_refs_ids: [] }),
  'member ALL': extension({ authorized_members: [{ id: 'ALL', access_right: 'view' }] }),
  'member by user id': extension({ authorized_members: [{ id: 'octi-user', access_right: 'view' }] }),
  'member by organization id': extension({ authorized_members: [{ id: 'org-a', access_right: 'view' }] }),
  'member by group id': extension({ authorized_members: [{ id: 'group-1', access_right: 'view' }] }),
  'member someone else': extension({ authorized_members: [{ id: 'octi-other', access_right: 'admin' }] }),
  'second member matches': extension({ authorized_members: [{ id: 'octi-other' }, { id: 'group-1' }] }),
  'restriction satisfied': extension({ authorized_members: [{ id: 'ALL', groups_restriction_ids: ['group-1'] }] }),
  'restriction partly unsatisfied': extension({ authorized_members: [{ id: 'ALL', groups_restriction_ids: ['group-1', 'group-2'] }] }),
  'restriction unsatisfied': extension({ authorized_members: [{ id: 'org-a', groups_restriction_ids: ['group-9'] }] }),
  'restriction empty': extension({ authorized_members: [{ id: 'ALL', groups_restriction_ids: [] }] }),
  'restriction not an array': extension({ authorized_members: [{ id: 'ALL', groups_restriction_ids: 'group-9' }] }),
  'restriction null element': extension({ authorized_members: [{ id: 'ALL', groups_restriction_ids: [null] }] }),
  'restriction null and satisfied': extension({ authorized_members: [{ id: 'ALL', groups_restriction_ids: [null, 'group-1'] }] }),
  'restriction number element': extension({ authorized_members: [{ id: 'ALL', groups_restriction_ids: [5] }] }),
  'restriction nested array': extension({ authorized_members: [{ id: 'ALL', groups_restriction_ids: [['group-1']] }] }),
  'members not an array': extension({ authorized_members: { id: 'ALL' } }),
  'member not an object': extension({ authorized_members: ['ALL'] }),
  'member nested in an array': extension({ authorized_members: [[{ id: 'ALL' }]] }),
  'member id a number': extension({ authorized_members: [{ id: 5 }] }),
  'member id null': extension({ authorized_members: [{ id: null }] }),
  'member id an array': extension({ authorized_members: [{ id: ['ALL'] }] }),
  'member ALL and granted elsewhere': extension({ authorized_members: [{ id: 'ALL' }], granted_refs_ids: ['org-b'] }),
  'granted to the reader': extension({ granted_refs_ids: ['org-a'] }),
  'granted elsewhere': extension({ granted_refs_ids: ['org-b'] }),
  'granted to several': extension({ granted_refs_ids: ['org-b', 'org-a'] }),
  'granted not an array': extension({ granted_refs_ids: 'org-a' }),
  'granted null element': extension({ granted_refs_ids: [null] }),
  'granted number element': extension({ granted_refs_ids: [5] }),
  'granted elsewhere, unrestricted type': extension({ type: 'Sector', granted_refs_ids: ['org-b'] }),
  'no grants, unrestricted type': extension({ type: 'Country' }),
  'granted elsewhere, no type': { extensions: { [OCTI_EXTENSION]: { id: 'internal-id', granted_refs_ids: ['org-b'] } } },
  'granted elsewhere, the reader\'s individual': extension({ id: 'identity--reader', granted_refs_ids: ['org-b'] }),
};

const outsideReader: OpenCtiReaderAccess = {
  userId: 'octi-user', individualId: 'identity--reader', organizationIds: ['org-a'], groupIds: ['group-1'], bypass: false, platformOrganizationId: 'org-platform',
};

const READERS: Record<string, OpenCtiReaderAccess | null> = {
  'unanswered': null,
  'bypass': { ...outsideReader, bypass: true },
  'outside the platform organization': outsideReader,
  'outside, no individual': { ...outsideReader, individualId: null },
  'outside, no organization and no group': { ...outsideReader, organizationIds: [], groupIds: [] },
  'inside the platform organization': { ...outsideReader, organizationIds: ['org-platform', 'org-a'] },
  'no platform organization, two groups': { ...outsideReader, groupIds: ['group-1', 'group-2'], platformOrganizationId: null },
  'ids that read as JSON numbers': { ...outsideReader, organizationIds: ['5'], groupIds: ['5'] },
};

describe('OpenCTI access check of a mirrored body', () => {
  let adminOrigin: Extract<EventOrigin, { type: 'client' }>;
  const stixIdOf = new Map<string, string>();

  /** Each body's three-valued answer, by its name: the policy's (`policy`) and the inline rule's (`inline`). */
  const answers = async (access: OpenCtiReaderAccess | null): Promise<Map<string, { policy: boolean | null, inline: boolean | null }>> => {
    const predicate = streamObjectMarkingPolicy.read?.({ ...adminOrigin, markings: [], openctiAccess: access }, openctiStreamObjects);
    if (!predicate) {
      throw new Error('expected a predicate');
    }
    const rows = await db.select({
      stixId: openctiStreamObjects.stixId,
      policy: sql<boolean | null>`(${predicate})`,
      inline: sql<boolean | null>`(${inlineAdmittedBody(access)})`,
    }).from(openctiStreamObjects).where(eq(openctiStreamObjects.tenantId, adminOrigin.tenantId)).orderBy(asc(openctiStreamObjects.stixId));
    const nameOf = new Map([...stixIdOf].map(([name, stixId]) => [stixId, name]));
    return new Map(rows.map((row) => [nameOf.get(row.stixId)!, { policy: row.policy, inline: row.inline }]));
  };

  const admitted = async (access: OpenCtiReaderAccess | null): Promise<Array<string>> =>
    [...(await answers(access))].filter(([, answer]) => answer.policy === true).map(([name]) => name).sort();

  beforeEach(async () => {
    await truncateAllTables(db);
    adminOrigin = (await createTenantWithAdmin(services)).origin;
    stixIdOf.clear();
    for (const name of Object.keys(BODIES)) {
      stixIdOf.set(name, `intrusion-set--${uuidv7()}`);
    }
    await db.insert(openctiStreamObjects).values(Object.entries(BODIES).map(([name, body]) => ({
      id: uuidv7(),
      tenantId: adminOrigin.tenantId,
      stixId: stixIdOf.get(name)!,
      stixType: 'intrusion-set',
      data: { id: stixIdOf.get(name)!, type: 'intrusion-set', ...body },
    })));
  });

  it.each(Object.keys(READERS))('should answer every body as the inline rule does, for a reader %s', async (reader) => {
    const result = await answers(READERS[reader]);

    expect(result.size).toBe(Object.keys(BODIES).length);
    for (const [name, answer] of result) {
      expect({ name, answer: answer.policy }).toEqual({ name, answer: answer.inline });
    }
  });

  it('should admit a reader outside the platform organization to what names them, shares with them or restricts nothing they lack', async () => {
    expect(await admitted(outsideReader)).toEqual([
      'granted elsewhere, the reader\'s individual',
      'granted elsewhere, unrestricted type',
      'granted to several',
      'granted to the reader',
      'member ALL',
      'member ALL and granted elsewhere',
      'member by group id',
      'member by organization id',
      'member by user id',
      'no grants, unrestricted type',
      'restriction empty',
      'restriction not an array',
      'restriction null and satisfied',
      'restriction null element',
      'restriction satisfied',
      'second member matches',
    ]);
  });

  it('should not restrict on organizations a reader inside the platform organization', async () => {
    const result = await admitted(READERS['inside the platform organization']);

    expect(result).toEqual(expect.arrayContaining(['no members, no grants', 'granted elsewhere', 'granted elsewhere, no type']));
    expect(result).not.toContain('member someone else');
  });

  it('should hold a null group restriction against a reader in no group', async () => {
    const result = await admitted(READERS['outside, no organization and no group']);

    expect(result).toContain('member ALL');
    expect(result).not.toContain('restriction null element');
  });

  it('should meet a restriction to two groups only for a reader in both', async () => {
    expect(await admitted(READERS['no platform organization, two groups'])).toContain('restriction partly unsatisfied');
    expect(await admitted(outsideReader)).not.toContain('restriction partly unsatisfied');
  });

  it('should leave a reader OpenCTI did not answer for only the bodies with no member and no grant, or of an unrestricted type', async () => {
    expect(await admitted(null)).toEqual([
      'empty members and grants',
      'extension not an object',
      'granted elsewhere, unrestricted type',
      'granted not an array',
      'members not an array',
      'no extension',
      'no grants, unrestricted type',
      'no members, no grants',
    ]);
  });

  it('should admit a BYPASS reader to every body', async () => {
    expect(await admitted(READERS['bypass'])).toHaveLength(Object.keys(BODIES).length);
  });
});
