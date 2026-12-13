import { RuleTester } from 'eslint';
import type { Rule } from 'eslint';
import typescriptEslint from 'typescript-eslint';
import { describe, it } from 'vitest';
import { findingTables } from './finding-tables';
import { noFindingTableWrite } from './no-finding-table-write';

const ruleTester = new RuleTester({
  languageOptions: { parser: typescriptEslint.parser },
});

// RuleTester types `create` against ESLint's ESTree nodes, while this rule's structural context
// takes the TSESTree ones its parser produces.
// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
const rule = noFindingTableWrite as unknown as Rule.RuleModule;
const options = [{ tables: findingTables }];

describe('noFindingTableWrite', () => {
  it('flags a write to a finding table through the query builder, whatever the handle', () => {
    ruleTester.run('no-finding-table-write', rule, {
      valid: [
        { code: 'const read = ({ db }) => db.select().from(assetEvidence);', options },
        { code: 'const write = ({ db }) => db.insert(assetEvidenceHistory).values(rows);', options },
        { code: 'const write = ({ db }) => db.update(assetEvidenceVerdicts).set({ isExposed: false });', options },
        { code: 'const forget = (held) => held.delete(assetEvidence.id);', options },
        { code: 'const write = ({ db }) => db.insert(assetEvidence).values(rows);' },
      ],
      invalid: [
        { code: 'const write = ({ db }) => db.insert(assetEvidence).values(rows);', options, errors: [{ messageId: 'write', data: { table: 'assetEvidence' } }] },
        { code: 'const write = (tx) => tx.update(assetEvidenceSources).set({ status: "open" });', options, errors: [{ messageId: 'write', data: { table: 'assetEvidenceSources' } }] },
        { code: 'const write = ({ rawDb }) => rawDb().delete(findingDefinitions);', options, errors: [{ messageId: 'write', data: { table: 'findingDefinitions' } }] },
        { code: 'const write = ({ db }) => db.insert(schema.findingDefinitions).values(rows);', options, errors: [{ messageId: 'write' }] },
        // Moving the table into a constant, renaming it on import or aliasing it writes the same rows.
        { code: 'const table = assetEvidence;\nconst write = ({ db }) => db.update(table).set({ updatedAt: new Date() });', options, errors: [{ messageId: 'write' }] },
        { code: 'import { assetEvidence as findings } from "./schema";\nconst write = ({ db }) => db.delete(findings);', options, errors: [{ messageId: 'write', data: { table: 'assetEvidence' } }] },
        { code: 'const write = ({ db }) => db.update(alias(assetEvidence, "e")).set({ updatedAt: new Date() });', options, errors: [{ messageId: 'write' }] },
      ],
    });
  });

  it('flags SQL text that writes a finding table', () => {
    ruleTester.run('no-finding-table-write', rule, {
      valid: [
        { code: 'const read = () => sql`select id from asset_evidence where tenant_id = ${tenantId}`;', options },
        { code: 'const write = () => sql`update asset_evidence_history set reason = null`;', options },
        { code: 'const write = () => sql`insert into ${assetEvidenceHistory} (id) values (${id})`;', options },
        { code: 'const label = "the finding update arrives later";', options },
      ],
      invalid: [
        { code: 'const write = () => sql`update asset_evidence e set supporting_asset_id = ${id}`;', options, errors: [{ messageId: 'write', data: { table: 'assetEvidence' } }] },
        { code: 'const write = () => sql`DELETE FROM "finding_definitions" WHERE id = ${id}`;', options, errors: [{ messageId: 'write', data: { table: 'findingDefinitions' } }] },
        { code: 'const write = () => sql`insert into public.asset_evidence_sources (id) values (${id})`;', options, errors: [{ messageId: 'write', data: { table: 'assetEvidenceSources' } }] },
        { code: 'const write = () => sql`update ${assetEvidence} set updated_at = now()`;', options, errors: [{ messageId: 'write', data: { table: 'assetEvidence' } }] },
        { code: 'const write = () => sql.raw("delete from asset_evidence where id = $1");', options, errors: [{ messageId: 'write' }] },
      ],
    });
  });
});
