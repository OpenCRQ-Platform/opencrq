import type { EventOrigin } from '@app/module';
import { markingStixId, storedFiles } from '@app/module';
import { eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTenantUser, createTenantWithAdmin, createUser } from '../../helpers/factories';
import { db } from '../../setup/db';
import { createTestServices, truncateAllTables } from '../../setup/test-context';

const services = createTestServices(db);

/**
 * An uploaded STIX bundle is read, listed and downloaded only by a person cleared for the threats it
 * created, whose markings the analysis records on the file. Ranked clearance applies: TLP:AMBER reads
 * a TLP:GREEN bundle and not a TLP:RED one.
 */
describe('Stored files follow the markings of the threats they created', () => {
  let adminOrigin: EventOrigin;
  let tenantId: string;
  let uncleared: EventOrigin;
  let amber: EventOrigin;
  let red: EventOrigin;
  let files: { open: string, green: string, red: string };

  const analysis = (): EventOrigin => ({ type: 'job', tenantId, jobKind: 'threat-bundle-analysis', interactive: false });

  const clearedFor = async (definition: string): Promise<EventOrigin> => {
    const { userId, origin } = await createTenantUser(services, db, adminOrigin);
    const scoped = services.withOrigin(adminOrigin);
    const marking = (await scoped.markingDefinitions.listMarkingDefinitions()).find((row) => row.definition === definition)!;
    const groupId = uuidv7();
    await scoped.groups.createGroup({ id: groupId, name: `Cleared for ${definition}` });
    await scoped.markingDefinitions.addMarkingToGroup(groupId, marking.id);
    await scoped.groups.addUserToGroup(groupId, userId);
    return origin;
  };

  const stixOf = async (definition: string): Promise<string> =>
    (await services.withOrigin(adminOrigin).markingDefinitions.listMarkingDefinitions()).find((row) => row.definition === definition)!.stixId;

  const store = async (name: string, definition?: string): Promise<string> => {
    const scoped = services.withOrigin(adminOrigin);
    const file = await scoped.fileStorage.registerFile(tenantId, { storageKey: uuidv7(), originalName: name, mimeType: 'application/json', sizeBytes: 1 });
    if (definition !== undefined) {
      const stixId = (await scoped.markingDefinitions.listMarkingDefinitions()).find((row) => row.definition === definition)!.stixId;
      await services.withOrigin(analysis()).fileStorage.setFileMarkings(file.id, [stixId]);
    }
    return file.id;
  };

  const readable = async (origin: EventOrigin) => {
    const scoped = services.withOrigin(origin).fileStorage;
    const listed = new Set((await scoped.list()).map((file) => file.id));
    const named = new Set((await scoped.getNamesByIds(Object.values(files))).map((file) => file.id));
    const fetched = new Set((await Promise.all(Object.values(files).map((id) => scoped.getFile(id)))).flatMap((file) => (file ? [file.id] : [])));
    expect(named).toEqual(listed);
    expect(fetched).toEqual(listed);
    return Object.entries(files).filter(([, id]) => listed.has(id)).map(([name]) => name);
  };

  beforeEach(async () => {
    await truncateAllTables(db);
    const setup = await createTenantWithAdmin(services);
    adminOrigin = setup.origin;
    tenantId = setup.tenantId;
    uncleared = (await createTenantUser(services, db, adminOrigin)).origin;
    amber = await clearedFor('TLP:AMBER');
    red = await clearedFor('TLP:RED');
    files = { open: await store('open.json'), green: await store('green.json', 'TLP:GREEN'), red: await store('red.json', 'TLP:RED') };
  });

  it('should serve every file to a reader cleared for all of them', async () => {
    expect(await readable(red)).toEqual(['open', 'green', 'red']);
  });

  it('should leave a TLP:RED bundle out for a member cleared for TLP:AMBER, which ranks above TLP:GREEN', async () => {
    expect(await readable(amber)).toEqual(['open', 'green']);
  });

  it('should serve only an unmarked bundle to a member with no clearance', async () => {
    expect(await readable(uncleared)).toEqual(['open']);
  });

  it('should leave a background job reading every file', async () => {
    expect(await readable(analysis())).toEqual(['open', 'green', 'red']);
  });

  it('should let the analysis record the markings on a file its uploader then cannot read', async () => {
    const { origin } = await createTenantUser(services, db, adminOrigin);
    const uploaded = await services.withOrigin(origin).fileStorage.registerFile(tenantId, { storageKey: uuidv7(), originalName: 'mine.json', mimeType: 'application/json', sizeBytes: 1 });
    const stixId = (await services.withOrigin(adminOrigin).markingDefinitions.listMarkingDefinitions()).find((row) => row.definition === 'TLP:RED')!.stixId;

    await services.withOrigin(analysis()).fileStorage.setFileMarkings(uploaded.id, [stixId]);

    expect(await services.withOrigin(origin).fileStorage.getFile(uploaded.id)).toBeUndefined();
  });

  it('should not let a member change or delete a file they cannot read', async () => {
    await services.withOrigin(uncleared).fileStorage.setFileMarkings(files.red, []);
    await services.withOrigin(uncleared).fileStorage.deleteFile(files.red);

    const [kept] = await db.select().from(storedFiles).where(eq(storedFiles.id, files.red));
    expect(kept.markingRefs).toEqual([await stixOf('TLP:RED')]);
  });

  it('should let the uploader of an unmarked file remove it, as a duplicate upload is', async () => {
    await services.withOrigin(uncleared).fileStorage.deleteFile(files.open);

    expect(await db.select().from(storedFiles).where(eq(storedFiles.id, files.open))).toEqual([]);
  });

  describe('a marking the tenant defines after the upload, or deletes', () => {
    const CUSTOM = { definitionType: 'CUSTOM', definition: 'CUSTOM:SECRET' };

    const markedBeforeItIsDefined = async (): Promise<string> => {
      const file = await store('custom.json');
      await services.withOrigin(analysis()).fileStorage.setFileMarkings(file, [markingStixId(CUSTOM.definitionType, CUSTOM.definition)]);
      return file;
    };

    const canRead = async (origin: EventOrigin, id: string) => (await services.withOrigin(origin).fileStorage.getFile(id)) !== undefined;

    it('should not hide a file for a marking nobody can hold yet, then hide it from the next read once the tenant defines it', async () => {
      const file = await markedBeforeItIsDefined();
      expect(await canRead(uncleared, file)).toBe(true);

      await services.withOrigin(adminOrigin).markingDefinitions.createMarkingDefinition(CUSTOM);

      expect(await canRead(uncleared, file)).toBe(false);
    });

    it('should serve the file again to a member with no clearance once the marking is deleted', async () => {
      const file = await markedBeforeItIsDefined();
      const created = await services.withOrigin(adminOrigin).markingDefinitions.createMarkingDefinition(CUSTOM);
      expect(await canRead(uncleared, file)).toBe(false);
      const superAdminId = (await createUser(db)).userId;
      await db.execute(sql`UPDATE users SET is_super_admin = true WHERE id = ${superAdminId}`);

      await services.withOrigin({ type: 'client', userId: superAdminId, tenantId }).markingDefinitions.deleteMarkingDefinition(created.id);

      expect(await canRead(uncleared, file)).toBe(true);
    });
  });
});
