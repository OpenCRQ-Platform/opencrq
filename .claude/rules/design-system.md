---
paths:
  - "front/src/**/*.tsx"
  - "front/src/**/*.css"
---

<!-- Generated from .agents/instructions/design-system.md by scripts/render-agent-files.mjs. Edit the source, not this file. -->

Design system routing: where to read Filigran Design System (FDS) tokens and component contracts. Never state a design value from memory. The conventions below apply to the file being read.

# Filigran Design System (FDS) Routing

The visual reference for all new UI and design work is `@filigran/design-system` (FDS),
the design system shared across Filigran products (OpenCTI, OpenAEV, OpenCRQ, XTM One,
XTM Hub). The legacy library, vendored from the archived `@filigran/ui` into
`front/src/components/legacy-ui/`, still powers the popover, the plain table and the data table, but it is on its way out.

This document intentionally contains **no design values**. Colors, typography, radii,
spacing, component variants: every value lives in the design system's own generated
artifacts and is read from there at the moment it is needed. Never state a design value
from memory, and never invent one. A value copied into a local document is stale the day
the design system moves.

## Where to read the design system

Two read modes, chosen by purpose.

### Release-accurate: what the app actually renders

The product depends on a published FDS version from the public npm registry
(`front/package.json`, key `@filigran/design-system`). After `yarn install`, read from the
repo-root `node_modules/@filigran/design-system/`:

- `skills/consumer/fds-code/SKILL.md`: the design system's own skill for code, named in the
  Filigran Design System block of `AGENTS.md`. It routes to the usage contracts
  (`skills/consumer/usage-contracts/<Name>.md`) and the cross-cutting rules
  (`skills/consumer/rules/`). Start there. The files below are what those contracts and rules
  point to.
- `dist/tokens/theme.css`: every design token (color, typography, radius, spacing) at that
  version.
- `dist/meta.mjs` (types in `dist/meta.d.ts`): per-component machine contracts, importable
  as `@filigran/design-system/meta`: variants, sizes, accessibility contrast pairs, Figma
  node links.
- `dist/components/<name>/<Name>.mjs`: the component's own implementation, shipped unminified
  one module per component. It is the only place that states what a component actually paints
  per state, and the reference for any class string copied into product code.

Use this mode when implementing or reviewing product code.

### Fresh: the design system's current main

The source repo is `XTM-Foundation/filigran-design-system` (private, read it with `gh`):

- `llms.txt`: generated component and token index, the entry point
  (`gh api repos/XTM-Foundation/filigran-design-system/contents/llms.txt --jq .content | base64 -d`).
- `llms-full.txt`: full standalone context.
- `packages/filigran-design-system/src/components/<Name>/<Name>.meta.ts`: the full
  per-component contract.
- `packages/filigran-design-system/src/tokens/theme.css`: token source of truth.
- `process/PRODUCT-IMPLEMENTATION-PLAYBOOK.md`: adopting a library component in a product.
- `process/TOKEN-MIGRATION-GUIDE.md`: legacy token to FDS token mapping.

Use this mode for design research, UX specifications and mockups.

Figma (`Design_System_2026`) is the designers' source. Agents work from the repo
artifacts, which are generated from the same contracts and carry per-component Figma node
links in their `meta.ts`.

## Design research targets main, code targets the installed version

Design work (UX specs, DESIGN.md spines, HTML mockups and planches) is authored against
the design system's **main**, so it always reflects the current system. Implementation is
authored against the **installed version**, which trails main: a release is cut from a commit,
and main keeps moving after it.

Every design deliverable therefore ends with a **Version gap** section: the components and
tokens it references that the installed release does not ship. That list is the bump and
adoption work item for implementation, not a surprise discovered mid-story.

## Non-negotiable rules

- **A component FDS ships** (`beta` or `stable` in its `llms.txt`) is the one to use, even
  where the legacy folder has its own.
- **Missing component or pattern**: report the gap as
  `node_modules/@filigran/design-system/skills/consumer/rules/Gaps.md` says (a *Component gap*
  issue, label `consumer:gap`). Meanwhile, the fallback is a **local stopgap**: the smallest
  component the screen needs, composed of FDS components and tokens only, with its
  `fds-migration/LIBRARY-FEEDBACK.md` entry and an `FDS-WORKAROUND #N` comment, and removed once
  the library ships the component (`front/src/components/shared/notice.tsx` is one). This is how
  RULE-GAPS-02 applies here: the existing library it names is the vendored legacy library, which
  takes no new consumer (see the FDS migration conventions). On any other point of `Gaps.md`, the
  skill wins. Never fork or approximate a component FDS ships, and never build a stopgap with another UI
  library or raw colors.
- **No access to the design-system repository** (an outside contributor): commit the report in
  `FDS-GAPS.md` at the root, as RULE-GAPS-06 says. A reviewer with access opens the issue, and the
  file leaves the pull request before it merges.
- **Dark is the default theme.** No theme class means dark; `.light` must be set
  explicitly. Mockups default to dark and should show both themes when theming is at stake.
- **Fonts**: FDS ships no font files. Geologica and IBM Plex Sans are host-loaded; a
  mockup that does not load them silently demonstrates the wrong typography.
- **Tokens by name**: specs and mockups reference FDS tokens by their CSS custom-property
  name, with the resolved value read from `theme.css` at authoring time, so every choice
  stays traceable to the system.
- **No Tailwind defaults for color or type size**: FDS remaps Tailwind utilities onto its
  own tokens; the stock palette and `text-*` size scale are never a fallback.

## Typography boundary

- All text uses the FDS `Text` component, per [Typography](.github/instructions/typography.instructions.md);
  read the current variant list from the `Text` contract, never from memory.
- Tailwind's native size classes (`text-sm`, `text-base`, ...) are forbidden for typography.

## Implementation bridge

How the stylesheet loads FDS, the vendored legacy library, install and version-bump mechanics,
adapter patterns: [FDS Migration](.github/instructions/fds-migration.instructions.md).

## Colours

Every colour is an FDS token, by its role: `text-default-primary` / `-secondary` / `-disabled` for ink,
`bg-elevation-*` and `border-elevation-*` for surfaces and edges, `text-filigran-brand-primary` for the
brand, `*-feedback-{error,warning,alert,success,info,neutral}-*` for states, `ring-focus` for focus.
Two traps, both silent:

- **Tailwind's palette is gone.** The FDS theme opens with `--color-*: initial`, so `bg-red-500`,
  `text-white` and their kin compile to nothing. `src/styles/colours.test.ts` fails on any colour
  class whose colour no theme declares.
- **The semantic utilities take no opacity modifier.** `text-default-secondary`, `bg-elevation-*`,
  `border-elevation-*` and `ring-focus` are `@utility` blocks: `/50` on them compiles to nothing. The
  `@theme` colours (`filigran-*`, `feedback-*`, `entities-*`) take one (`bg-filigran-brand-primary/10`).

A token with a class is written as that class (`border-elevation-subtle`, `bg-feedback-error-primary`);
`[var(--…)]` is for the ones with none (`--bg-elevation-default-layer-*`, `--text-5`), and the colour test
fails on the other form.

A data colour with no role (a categorical chart series, an asset type) has no token: it stays a named
constant beside the chart that draws it.

## Icons

Every icon is drawn by the FDS `<Icon name="...">`, never by `lucide-react`: `ICON_NAMES` holds Lucide's
glyphs under their kebab-case names, so the drawing is the same. Read the vocabulary from `ICON_NAMES`
(`dist/components/icon/icon-registry.generated.mjs`), never from memory.

- **Always pass `size`**, one of 16, 20 or 24: the component defaults to 24, which is rarely what a
  chip, a button or a table row wants. There is no other size, no `strokeWidth` and no `style`: the colour
  comes from the text colour (`className`), and an icon whose colour is computed sits in a wrapper that
  carries the `style`.
- **Decorative by default**: `aria-hidden` is set for you. A standalone icon that carries meaning takes
  an `aria-label`; one beside a word takes nothing.
- **A glyph `ICON_NAMES` lacks** goes through `GapIcon` from `components/ui/gap-icon`, the one file allowed to
  import `lucide-react` (ESLint `no-restricted-imports` forbids it everywhere else). `GapIcon` has `Icon`'s
  API (`name: GapIconName`, `size`, `className`, `aria-label`). When a release ships the glyph, delete its entry
  from `GAP_ICONS`: every `<GapIcon name="...">` of it stops compiling and moves to `<Icon>`, and
  `gap-icon.test.tsx` fails while a name is in both. The missing glyphs are reported upstream, see the Icons
  entry of `fds-migration/LIBRARY-FEEDBACK.md`; never approximate one with another glyph.
- **An icon passed around as data** (a map, a prop, a utility's return value) is an icon **name**, never a
  component: `IconName` when the design system ships every glyph, `AnyIconName` when the map mixes both kinds,
  rendered with `Icon` or `AnyIcon` (which renders `Icon` for a design system name and `GapIcon` otherwise).
  A pure `*-utils.ts` returns the name, so it stays free of React.
