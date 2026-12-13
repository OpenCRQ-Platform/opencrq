import type { TSESTree } from '@typescript-eslint/utils';
import type { ScopeContext } from './const-bindings';
import { initializerOf } from './const-bindings';

type RuleContext = ScopeContext & {
  options: ReadonlyArray<{ tables?: ReadonlyArray<string> } | undefined>,
  report: (descriptor: { node: TSESTree.Node, messageId: string, data?: Record<string, string> }) => void,
};

const WRITES = new Set<string>(['insert', 'update', 'delete']);

const snakeCase = (name: string): string => name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

/**
 * The Drizzle export name `node` stands for: an identifier followed through its `const` and its
 * import alias, `schema.<table>`, or `alias(<table>, ...)`.
 */
const tableNameOf = (context: RuleContext, node: TSESTree.Node): string | undefined => {
  const held = initializerOf(context, node);
  if (held.type === 'MemberExpression' && held.property.type === 'Identifier') {
    return held.property.name;
  }
  if (held.type === 'CallExpression' && held.callee.type === 'Identifier' && held.callee.name === 'alias' && held.arguments[0] !== undefined) {
    return tableNameOf(context, held.arguments[0]);
  }
  if (held.type !== 'Identifier') {
    return undefined;
  }
  for (let scope: ReturnType<ScopeContext['sourceCode']['getScope']> | null = context.sourceCode.getScope(held); scope !== null; scope = scope.upper) {
    const definition = scope.set.get(held.name)?.defs[0]?.node;
    if (definition?.type === 'ImportSpecifier' && definition.imported.type === 'Identifier') {
      return definition.imported.name;
    }
    if (definition !== undefined) {
      break;
    }
  }
  return held.name;
};

/**
 * Only the findings writer writes a finding definition, a finding or an observation: every source of
 * findings hands observation messages to the supporting assets service, which validates them, files
 * the definition under its kind and code, and derives the finding's state. A write anywhere else
 * files a finding the message contract never saw.
 *
 * Flags `insert`, `update` and `delete` on a table its `tables` option lists, whatever the handle
 * (`db`, `tx`, `rawDb()`), the table followed through a `const`, an import alias, `schema.<table>`
 * or `alias(...)`, and SQL text that inserts into, updates or deletes from one of them, in a string
 * or a template, a table interpolated into the template included. The writer's own files are left
 * out of the rule's `files`, and a justified exception says why in its `eslint-disable`.
 */
export const noFindingTableWrite = {
  meta: {
    type: 'problem' as const,
    docs: {
      description: 'Disallow a write to a finding table outside the findings writer: sources of findings go through the supporting assets service.',
    },
    messages: {
      write: '`{{table}}` is written by the findings writer alone (`module/src/modules/supporting-assets/repository.ts`, through the supporting assets service). A source of findings builds observation messages and hands them to `supportingAssets.applyObservations`.',
    },
    schema: [{
      type: 'object' as const,
      properties: { tables: { type: 'array' as const, items: { type: 'string' as const } } },
      additionalProperties: false,
    }],
  },
  create(context: RuleContext) {
    const tables = new Set(context.options[0]?.tables ?? []);
    const bySqlName = new Map([...tables].map((table) => [snakeCase(table), table]));
    const sqlWrite = new RegExp(
      String.raw`\b(?:insert\s+into|update|delete\s+from)\s+(?:only\s+)?(?:"?public"?\.)?"?(${[...bySqlName.keys()].join('|')})"?(?!\w)`,
      'i',
    );
    const reportSql = (node: TSESTree.Node, text: string) => {
      const match = tables.size === 0 ? null : sqlWrite.exec(text);
      const table = match?.[1] === undefined ? undefined : bySqlName.get(match[1].toLowerCase());
      if (table !== undefined) {
        context.report({ node, messageId: 'write', data: { table } });
      }
    };

    return {
      'CallExpression[callee.type="MemberExpression"][arguments.length=1]': (node: TSESTree.CallExpression) => {
        if (node.callee.type !== 'MemberExpression' || node.callee.property.type !== 'Identifier' || !WRITES.has(node.callee.property.name)) {
          return;
        }
        const argument = node.arguments[0];
        const table = argument === undefined || argument.type === 'SpreadElement' ? undefined : tableNameOf(context, argument);
        if (table !== undefined && tables.has(table)) {
          context.report({ node, messageId: 'write', data: { table } });
        }
      },
      Literal: (node: TSESTree.Literal) => {
        if (typeof node.value === 'string') {
          reportSql(node, node.value);
        }
      },
      TemplateLiteral: (node: TSESTree.TemplateLiteral) => {
        const text = node.quasis.map((quasi, index) => {
          const expression = node.expressions[index];
          const table = expression === undefined ? undefined : tableNameOf(context, expression);
          const interpolated = expression === undefined ? '' : table !== undefined && tables.has(table) ? snakeCase(table) : '?';
          return `${quasi.value.cooked ?? quasi.value.raw}${interpolated}`;
        }).join('');
        reportSql(node, text);
      },
    };
  },
};
