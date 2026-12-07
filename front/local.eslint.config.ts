/* eslint-disable */
import type { ESLint } from 'eslint';
import pluginLingui from 'eslint-plugin-lingui';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import { linguiRules, localeFormattingSelectors, queryInvalidationSelectors, routeSearchSchemaImportSelectors } from 'eslint-rules/src/rules';
import { defineConfig } from 'eslint/config';
import { createNodeResolver } from 'eslint-plugin-import-x';
import { fileURLToPath } from 'node:url';

// A flat-config `rules` object replaces a same-named rule wholesale where two `files` blocks both
// match a file — it does not merge their `no-restricted-syntax` arrays. The `src/routes/**` block
// below needs its own extra selector on top of this one, so both spread from this shared list
// instead of the routes block silently losing everything defined here.
const restrictedSyntaxRules = [
  {
    selector: 'TSQualifiedName[left.name="React"][right.name="ReactNode"]',
    message: 'Prefer `ReactNode` over `React.ReactNode`. Import `ReactNode` directly from "react" if necessary (e.g., `import type { ReactNode } from "react";`).',
  },
  {
    selector: 'CallExpression[callee.name="useMemo"]',
    message: 'Prefer React Compiler automatic memoization instead of useMemo.',
  },
  {
    selector: 'CallExpression[callee.name="useCallback"]',
    message: 'Prefer React Compiler automatic memoization instead of useCallback.',
  },
  {
    selector: 'CallExpression[callee.name="memo"]',
    message: 'Prefer React Compiler automatic memoization instead of memo.',
  },
  {
    selector: 'LogicalExpression[operator="??"] > Literal[value="-"], LogicalExpression[operator="||"] > Literal[value="-"], LogicalExpression[operator="??"] > Literal[value="—"], LogicalExpression[operator="||"] > Literal[value="—"]',
    message: 'Use `EMPTY_VALUE` from utils/empty-value (or `<EmptyValue />` from components/ui/empty-value in JSX) instead of a raw dash fallback.',
  },
  {
    selector: 'ConditionalExpression > Literal[value="-"], ConditionalExpression > Literal[value="—"]',
    message: 'Use `EMPTY_VALUE` (or `<EmptyValue />` in JSX) from components/ui/empty-value instead of a raw dash fallback.',
  },
  {
    selector: 'ReturnStatement > Literal[value="-"], ReturnStatement > Literal[value="—"]',
    message: 'Use `EMPTY_VALUE` (or `<EmptyValue />` in JSX) from components/ui/empty-value instead of a raw dash fallback.',
  },
  {
    selector: 'JSXText[value="-"], JSXText[value="—"]',
    message: 'Use `<EmptyValue />` from components/ui/empty-value instead of a raw dash placeholder.',
  },
  {
    selector: 'JSXElement[openingElement.name.name="Text"] JSXElement[openingElement.name.name="Text"]',
    message: 'A `Text` inside another `Text` inherits its weight and doubles its style: make one of the two a plain element.',
  },
  {
    selector: 'JSXOpeningElement[name.name="SkeletonGroup"]:not(:has(JSXAttribute[name.name="label"]))',
    message: 'Pass ``label={t`Loading`}`` (or a more precise translated label): the FDS default is an untranslated "Loading…".',
  },
  {
    selector: 'MemberExpression[property.name="reload"]:matches([object.name="location"], [object.property.name="location"])',
    message: 'Call `reloadPage()` from lib: the requests a reload aborts fail before the page unloads, and reported, they would log as errors.',
  },
  ...queryInvalidationSelectors,
  ...localeFormattingSelectors,
];

const DRAWER_RESTRICTION = {
  name: '@filigran/design-system',
  importNames: ['Drawer', 'DrawerContent', 'DrawerHeader', 'DrawerTrigger'],
  message: 'Use FormDrawer, DisplayDrawer, or EditEntityDrawer from components/shared instead of the raw Drawer. If you need a new drawer variant, create it in components/shared/.',
};

const LUCIDE_RESTRICTION = {
  name: 'lucide-react',
  message: 'Draw an icon with the design system\'s <Icon name="...">. A glyph it does not ship goes through <GapIcon> from components/ui/gap-icon, the one file allowed to import lucide-react.',
};

const LUCIDE_SUBPATH_RESTRICTION = {
  group: ['lucide-react/*'],
  message: LUCIDE_RESTRICTION.message,
};

// They check the canvas glyphs' path data against lucide's own, which they read through its subpaths.
const LUCIDE_GLYPH_TESTS = [
  'src/features/asset-dependencies/dependency-graph-painter.test.ts',
  'src/features/threats/components/threat-attribution-graph-glyphs.test.ts',
];

const sourceExtensions = ['.ts', '.tsx', '.js'];

const appLayer = ['./routes', './router.ts', './router-context.ts', './routeTree.gen.ts', './app.tsx', './main.tsx'];

// A module imports its own layer or a lower one. A folder in no layer is above all but the app layer,
// so a new one has to be listed here before a lower layer can import it.
const layers = [
  { name: 'components/legacy-ui', paths: ['./components/legacy-ui'] },
  { name: 'utils', paths: ['./utils'] },
  { name: 'lib and stores', paths: ['./lib', './stores'] },
  { name: 'providers', paths: ['./providers'] },
  { name: 'hooks', paths: ['./hooks'] },
  { name: 'components/ui and components/shared', paths: ['./components/ui', './components/shared'] },
  { name: 'features', paths: ['./features'] },
  { name: 'components/layout', paths: ['./components/layout'] },
  { name: 'the app layer', paths: appLayer },
];

const layerZones = layers.slice(0, -1).map((layer, index) => {
  const allowed = layers.slice(0, index + 1);
  return {
    target: layer.paths,
    from: '.',
    except: allowed.flatMap((below) => below.paths),
    message: `${layer.name} may only import ${allowed.map((below) => below.name).join(', ')}: see Target layers in frontend.instructions.md, and list a new folder in \`layers\` of front/local.eslint.config.ts`,
  };
});

export default defineConfig([
  // Its preset names no files, and the React Compiler rules crash on the JSON the root config lints.
  { ...reactHooks.configs.flat['recommended-latest'], files: ['**/*.{js,mjs,cjs,ts,tsx}'] },
  {
    files: ['**/*.{js,ts,tsx}'],
    plugins: { react, lingui: pluginLingui as unknown as ESLint.Plugin },
    rules: {
      ...linguiRules,
      /** Enforce consistent indentation in JSX */
      'react/jsx-indent': ['error', 2],
      /** Enforce the use of double quotes for JSX attributes */
      'jsx-quotes': ['error', 'prefer-double'],
      /** Verify the list of dependencies for Hooks like useEffect */
      'react-hooks/exhaustive-deps': 'error',
      /** Disallow fully qualified React.ReactNode type usage + prefer React Compiler over manual memoization */
      'no-restricted-syntax': ['error', ...restrictedSyntaxRules],
      /** Disallow unnecessary curly braces in JSX props and children */
      'react/jsx-curly-brace-presence': ['error', { props: 'never', children: 'never' }],
      /** When a JSX element spans multiple lines, put first prop on its own line */
      '@stylistic/jsx-first-prop-new-line': ['error', 'multiline-multiprop'],
      /** Allow at most 1 prop per line when the opening tag is multiline */
      '@stylistic/jsx-max-props-per-line': ['error', { maximum: 1, when: 'multiline' }],
    },
  },
  {
    files: ['tailwind.config.ts'],
    rules: {
      /** Allow CommonJS syntax (require/module.exports) for Tailwind configuration */
      'import/no-commonjs': 'off',
    },
  },
  {
    files: ['src/routes/**/*.{ts,tsx}'],
    rules: {
      'check-file/filename-naming-convention': 'off',
      'check-file/folder-naming-convention': 'off',
      'no-restricted-syntax': ['error', ...restrictedSyntaxRules, ...routeSearchSchemaImportSelectors],
    },
  },
  {
    files: ['scripts/**'],
    rules: {
      'lingui/no-unlocalized-strings': 'off',
    },
  },
  {
    files: ['**/*.test.{ts,tsx}', '**/*.spec.{ts,tsx}'],
    rules: {
      'lingui/no-unlocalized-strings': 'off',
    },
  },
  {
    // Quasi-verbatim copy of an archived library: reviewed against upstream, so only style is fixed.
    files: ['src/components/legacy-ui/**/*.{ts,tsx}'],
    rules: {
      /** Upstream's English texts (aria-labels, sr-only, toast variants): translating them would change what is rendered */
      'lingui/no-unlocalized-strings': 'off',
      /** Upstream declares function statements */
      'func-style': 'off',
      /** Upstream's loose typings (generic table, forwardRef helper, column ordering) */
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unsafe-type-assertion': 'off',
      '@typescript-eslint/ban-ts-comment': 'off',
      '@typescript-eslint/no-shadow': 'off',
      /** The folder is excluded from the React Compiler, so its manual memoisation and its React.* types stay */
      'no-restricted-syntax': 'off',
      /** Same exclusion: these hooks rules judge code the compiler never sees, and TanStack calls header/cell as components */
      'react-hooks/exhaustive-deps': 'off',
      'react-hooks/rules-of-hooks': 'off',
      'react-hooks/incompatible-library': 'off',
      /** Upstream fills `columns` and `tableState` in place before handing them to the table hook */
      'react-hooks/immutability': 'off',
      /** Fights the indent autofix on a nested JSX ternary */
      'react/jsx-indent': 'off',
    },
  },
  {
    // The vendored DataTable runs on TanStack Table's v8-compatible entry, deprecated in v9: whoever touches it
    // names its types and row models, so the rule stays off for these files until the table moves to the design system.
    files: [
      'src/components/legacy-ui/**/*.{ts,tsx}',
      'src/components/ui/data-page-layout.tsx',
      'src/features/asset-dependencies/components/support-to-primary-links-card.tsx',
      'src/features/asset-dependencies/components/support-to-support-links-card.tsx',
      'src/features/supporting-assets/components/supporting-asset-ttps.test.tsx',
      'src/utils/table-sorting-utils.ts',
      'src/utils/table-sorting-utils.test.ts',
    ],
    rules: {
      '@typescript-eslint/no-deprecated': 'off',
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: [
      'src/components/shared/form-drawer.tsx',
      'src/components/shared/display-drawer.tsx',
      'src/components/shared/drawer-content.tsx',
      'src/features/members/components/add-members-drawer.tsx',
      'src/components/ui/gap-icon.tsx',
      ...LUCIDE_GLYPH_TESTS,
    ],
    rules: {
      /** Enforce usage of generic drawer wrappers instead of the raw design-system Drawer, and the design system's Icon over lucide-react */
      'no-restricted-imports': ['error', { paths: [DRAWER_RESTRICTION, LUCIDE_RESTRICTION], patterns: [LUCIDE_SUBPATH_RESTRICTION] }],
    },
  },
  {
    files: LUCIDE_GLYPH_TESTS,
    rules: {
      'no-restricted-imports': ['error', { paths: [DRAWER_RESTRICTION, LUCIDE_RESTRICTION] }],
    },
  },
  {
    // The drawer wrappers may import the raw Drawer, not lucide-react.
    files: [
      'src/components/shared/form-drawer.tsx',
      'src/components/shared/display-drawer.tsx',
      'src/components/shared/drawer-content.tsx',
      'src/features/members/components/add-members-drawer.tsx',
    ],
    rules: {
      'no-restricted-imports': ['error', { paths: [LUCIDE_RESTRICTION], patterns: [LUCIDE_SUBPATH_RESTRICTION] }],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    settings: {
      'import-x/extensions': sourceExtensions,
      'import-x/resolver-next': [createNodeResolver({ extensions: sourceExtensions })],
    },
    rules: {
      /** A runtime import cycle leaves a barrel's names undefined in whichever module is evaluated first */
      'import/no-cycle': 'error',
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    // A test is imported by nothing, so it cannot close a cycle.
    ignores: ['src/**/*.test.{ts,tsx}'],
    rules: {
      /** Keep every import pointing down the layers, which is what keeps the import graph acyclic */
      'import/no-restricted-paths': ['error', {
        basePath: fileURLToPath(new URL('./src', import.meta.url)),
        zones: layerZones,
      }],
    },
  },
]);
