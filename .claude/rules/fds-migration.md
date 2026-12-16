---
paths:
  - "front/src/components/layout/main-layout/fds-navbar/**"
  - "front/src/components/legacy-ui/**"
  - "front/src/styles/**"
  - "front/src/styles.css"
  - "front/src/providers/theme-provider.tsx"
  - "package.json"
---

<!-- Generated from .agents/instructions/fds-migration.md by scripts/render-agent-files.mjs. Edit the source, not this file. -->

How the front loads the design system (FDS) into its own Tailwind build, and how the vendored legacy library shrinks. The conventions below apply to the file being read.

# The FDS host setup


How front loads `@filigran/design-system` (FDS), and the legacy library vendored from `@filigran/ui`
into `front/src/components/legacy-ui/` (see [The vendored legacy library](#the-vendored-legacy-library))
that still renders a few components. The upstream reference is the "CSS Import Strategy" section of
the package's `dist/llms-full.txt`; this document covers only what is specific to OpenCRQ.

## One Tailwind build, the design system's tokens in it

`src/styles.css` follows FDS's Strategy B, for a host that runs Tailwind 4:

1. **Tokens and utilities**: `@import '@filigran/design-system/tokens/theme.css'` after `tailwindcss`.
   Its `@theme` block declares every FDS token and opens with `--color-*: initial`, which removes
   Tailwind's default colour palette: `bg-red-500` or `text-white` compile to nothing, silently. Its
   `@utility` blocks (`text-default-secondary`, `bg-elevation-hover`, `border-elevation-subtle`,
   `ring-focus`…) take no opacity modifier; the `@theme` colours (`filigran-*`, `feedback-*`,
   `entities-*`) do (`bg-filigran-brand-primary/10`).
2. **Sidecars**: `styles/gradient-helpers.css` (gradient borders and icons) and `styles/motion.css`
   (the drawer, snackbar and skeleton keyframes). The upstream strategy lists the first only, but
   the components need both.
3. **Component classes**: `@source` on `dist/**/*.mjs`. `dist/index.mjs` only re-exports
   `dist/components/*/index.mjs`, so scanning it alone, as the upstream strategy writes, misses
   every class the components carry.
4. **Theme classes**: the two `@custom-variant`s, `dark` and `light`, on `.dark` and `.light`, which
   `theme-provider.tsx` toggles on `document.documentElement`. The FDS `:root` is the **dark**
   palette; light needs `.light`.
5. **Fonts**: FDS ships no `@font-face`. `styles.css` points `--font-sans-geologica`,
   `--font-sans-plex` and `--font-mono-plex` at the Fontsource families the app loads; without it,
   FDS text falls back to the system font.
6. **Stacking**: `--fds-z-overlay: 50` on `:root` (app header `z-20`). With `--fds-header-height`,
   it is one of the two host hooks FDS names with that prefix; every other token is unprefixed.

`src/styles/colours.test.ts` fails on a colour class whose colour neither the design system's
`tokens/theme.css` nor `src/styles.css` declares (a name of the former theme, of Tailwind's palette, or a
typo), and on an `hsl(var(...))` or `--fds-` name left under `src`: each would render nothing.

### Tokens FDS main ships that the installed version does not

When a design authored against main names a token the installed release has not shipped yet, give
it a dedicated stylesheet imported right after the FDS tokens, one entry per token, each the upstream
formula written against a token the release already carries. Never a copied value or a local
approximation, and never inlined at a call site: the next bump has to be able to delete the file
whole without hunting. Design specs authored against FDS main carry their own "version gap"
section naming what is missing, so an implementer maps it consciously.

## Radix must resolve to exactly one copy

FDS and the vendored legacy components both depend on Radix, and Radix pins its own internals to exact versions, so a plain
install gives each library its own physical copy of packages the two are meant to share. That is
fine for rendering and fatal for `@radix-ui/react-dismissable-layer`, whose layer stack and saved
`document.body` pointer-events are module-level state: two copies keep two independent stacks, each
believing it owns the body. An FDS drawer that opens a legacy popover or dropdown then restores
the body on its own close, and the legacy layer, which captured `none`, writes `none` back when it
closes, leaving the whole page unclickable.

The root `resolutions` entries for `@radix-ui/react-dismissable-layer` and
`@radix-ui/react-focus-scope` force one copy whatever the two sides pin, since nothing else fails
when they drift: Renovate bumps `@radix-ui/*` on its own, and Radix pins its internals exactly. Keep
them while the legacy folder holds a Radix component, and raise them when FDS moves. The vendored
components also pin each `@radix-ui/*` package to the version FDS resolves, so the rest of Radix
installs once too: after a bump, `yarn.lock` holds no Radix package twice. Any package holding a
cross-component stack, focus scope or body state has the same requirement.

## The vendored legacy library

`@filigran/ui` and `@filigran/icon` were archived upstream at 1.6.13 and 0.24.3 and are no longer
dependencies. The part the front used lives in `front/src/components/legacy-ui/`, copied from the
published sources. It is the existing legacy library moved in-tree, not a local version of an FDS
component, and it only shrinks.

- **What it holds**: the three components FDS does not ship yet, behind the folder's `index.ts`
  (deliberately not re-exported from `components/index.ts`): `DataTable`, `Popover` and
  the plain `Table`, with the pieces they are made of (`button`, `checkbox`, `dropdown-menu`,
  `skeleton` and the glyphs in `icons.tsx`, which no app code imports), painted with FDS tokens. Each
  file opens with a header naming its upstream path. The drawer, the toasts, `Skeleton`, `Separator` and `Avatar` are the FDS
  ones: the toast store is `src/lib/toast.ts`, its renderer `src/components/shared/toaster.tsx`.
- **No new consumer**: `legacy-ui-ratchet.test.ts` lists the files importing the folder, and that
  list only shrinks. A component FDS ships is used instead. One FDS lacks is reported upstream through
  its *Component gap* issue (label `consumer:gap`), and its `fds-migration/LIBRARY-FEEDBACK.md`
  entry, the ledger of the stopgaps the code carries, cites that issue as
  `XTM-Foundation/filigran-design-system#N` (a reference, not a URL: that repository is not public).
  Each code site of a stopgap carries an `FDS-WORKAROUND #N` comment, N being its ledger entry's
  number, which is what RULE-GAPS-07's check greps for.
- **Kept as upstream wrote it**: the folder keeps its own `cn`, is excluded from the React Compiler through its
  `sources` option in `front/vite.config.ts` (the package ran uncompiled), and lint relaxes the rules
  of its override block in `front/local.eslint.config.ts`. Fix a bug in place when one must be fixed;
  never refactor a file there, replace it.
- **Removing a component**: switch its consumers to the FDS component, take them out of the ratchet,
  delete the file and its export, drop the dependencies only it used (`@radix-ui/*`, `@dnd-kit/*`),
  its `LIBRARY-FEEDBACK.md` entry and the `FDS-WORKAROUND` comments naming it. Entries keep their
  number: a closed one is deleted, never renumbered.

### Verifying after a version bump

Probe `dist/assets/*.css` from `yarn build:prod`: an FDS utility the app uses (`text-default-secondary`),
a class only an FDS component carries (its `fds-drawer-enter` animation), a `@theme` colour with a
modifier (`bg-filigran-brand-primary/10`) and a `dark:` variant must all be there.

The two colour traps a call site actually meets are under "Colours" in the `design-system`
conventions, which load on every front file. Installing, adopting or bumping an FDS component is the `adopt-fds-component`
skill.
