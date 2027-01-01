# Design system library feedback

The ledger of the stopgaps OpenCRQ carries for what the Filigran Design System
(`@filigran/design-system`) does not offer yet. It is not where a gap is reported: that is a
*Component gap* issue on the design-system repository (label `consumer:gap`), and a new entry cites
its issue as `XTM-Foundation/filigran-design-system#N`, a reference rather than a URL, since that
repository is not public (*Links in public metadata* in `AGENTS.md`). Each entry names the stopgap
OpenCRQ carries until the library ships it, so the stopgap is removed in one place. Each code site
of a stopgap carries an `FDS-WORKAROUND #N` comment, N being its entry's number here, so
`grep -rn "FDS-WORKAROUND #"` lists them all; an entry with no stopgap in the code (Chip) has no
marker. A stopgap taken from the archived `@filigran/ui` lives in the vendored legacy library,
`front/src/components/legacy-ui/`, which only shrinks.

## 1. DataTable (`@filigran/design-system@1.14.0`, `planned`)

1.14.0 ships `DataTable` on the `@filigran/design-system/data-table` entry as `planned`: not ready for
products until FDS Pagination and Popover exist, so it does not ship yet in the sense of the usage
policy. OpenCRQ renders the vendored legacy `DataTable` (`front/src/components/legacy-ui/data-table.tsx`,
on the v8-compatible entry `@tanstack/react-table/legacy` of TanStack Table 9, deprecated upstream) through its single adapter,
`front/src/components/ui/data-page-layout.tsx` (`DataPageLayout`): the switch to the FDS table is a
renderer swap in that file, once the FDS one reaches `beta`. What a records list needs from the library table, stated here so this file
stands alone: the table fits the viewport and its body is the page's only vertical scroller, under a
pinned header; each filter is a typed pill reading "Label" unset and "Label: value" set, cut with its
full text in a tooltip, with an active-filter count and one Clear all; a search or filter that matched
nothing shows a no-results state that offers to clear them, distinct from the empty state. In detail:

- **One scroller, fit to viewport.** `DataTable` takes `sticky` (its wrapper gets `h-full`, its header
  cells `sticky top-0`), but its own outer `.twp` block is not a flex child, so a parent must force the
  flex chain from outside with descendant selectors. Stopgap: `DataPageLayout fillHeight`. Ask: a
  `fillHeight` (or `layout="fill"`) prop that makes the table a `min-h-0 flex-1` column with the body as
  the only vertical scroller.
- **Typed filter pills.** No filter pill, active-filter count or Clear all exists. Stopgap:
  `front/src/components/ui/filter-pill.tsx` (`FilterPill`, `FilterClearAll`) on the FDS `Menu`. Ask: a
  `FilterPill` family (enum, date, number, boolean, owner) and a toolbar slot that lays them out.
- **No-results state.** No component for "a search or filter matched nothing". Stopgap:
  `front/src/components/ui/list-no-results.tsx` (`ListNoResults`, with Clear filters). Ask: an empty
  and a no-results state built into the table, the toolbar kept above it.
- **Embedded grids.** A small read-only grid inside a card or a drawer (a few rows, no toolbar, search
  or pagination) renders with the same table: its compact density, and grouped rows with a subtotal
  per group where the grid groups by category (the loss estimates of a scenario, the loss drivers
  catalog). 1.14.0 declares both (`density="compact"`, `groupBy` with `groupTotals`). Stopgap: the
  vendored plain `Table`, see the Table entry below.

## 2. Icons (`@filigran/design-system@1.9.0`)

Every icon goes through the FDS `<Icon>`, never `lucide-react`.

- **50 Lucide glyphs missing from `ICON_NAMES`** (1.14.0): `app-window`, `banknote`, `cable`, `calculator`,
  `circle-dot`, `coins`, `cpu`, `crosshair`, `crown`, `diamond`, `dollar-sign`, `droplets`, `factory`,
  `file-check`, `file-json`, `file-x-corner`, `gauge`, `git-branch`, `git-merge`, `globe`, `heart-pulse`, `hotel`,
  `lock-open`, `maximize`, `merge`, `move-right`, `pause`, `pen-line`, `pickaxe`, `plane`, `radio-tower`, `rss`,
  `ruler`, `scan`, `scroll-text`, `search-x`, `server-off`, `shapes`, `shield-alert`, `shield-x`, `shopping-cart`,
  `smartphone`, `trending-down`, `trending-up`, `truck`, `undo-2`, `user-round`, `wheat`, `zoom-in`, `zoom-out`.
  Used by the sector icons, the dependency graph, the score and asset histories, the empty and error states, the
  onboarding tiles, the Integrations ribbon, the settings rails and an asset's technique reading. Stopgap:
  `GapIcon` / `AnyIcon` in `front/src/components/ui/gap-icon.tsx`, the only file importing `lucide-react`, with
  `Icon`'s API. Ask: add them to the generated registry. Reported upstream as a *Component gap*.
- **Sizes above 24 and `strokeWidth`.** Empty and error states drew a 48px glyph (`h-12`) and a few marks a
  heavier stroke (2.25, 3). `<Icon>` allows 16, 20 and 24 and no stroke: they are 24 and the default stroke.
  Ask: a larger size for illustration-scale glyphs, if the design wants one.
- **Two `lucide-react` versions.** `<Icon>` draws the glyphs of the `lucide-react` it bundles (1.23.0), while
  `GapIcon` and the front's own dependency are 1.84.0. Of the glyphs the front draws through `<Icon>`, five have
  different path data between the two: `calendar`, `circle-check`, `circle-question-mark`, `satellite-dish` and
  `zap`. Ask: follow `lucide-react` releases, so the two sources stop drifting. Reported upstream.

What the settings rails needed that the vocabulary and the sizes do not offer yet:

- **18px size.** The OpenAEV scope switch draws its icons at 18px; `<Icon>` allows 16, 20 and 24 only.
  Stopgap: 20px in `front/src/components/layout/settings-layout/scope-switcher.tsx`. Ask: an 18px size, or
  a stated FDS size for the scope switch tile.

## 3. Popover (`@filigran/design-system@1.9.0`)

The FDS has no Popover: a hint that must stay up on a press, or that holds a link, can only be a
`Tooltip`, which closes on every press of its trigger. The cross-product emblems (OpenCTI, OpenAEV) need
both: a greyed `aria-disabled` emblem whose hint is the only answer a press gets, and a not-connected
teaser that carries a "Connect" link. Stopgap: `keepOpenOnPress` on `TooltipHint`
(`front/src/components/shared/tooltip-hint.tsx`), used by `front/src/features/xtm/xtm-counterparts.tsx`.
Ask: a `Popover` (trigger, content, open on hover, focus and press, dismiss on Escape and outside press)
so the stopgap goes.

The vendored legacy `Popover` (`front/src/components/legacy-ui/popover.tsx`) is the other stopgap, for
the panels a tooltip cannot hold: the notification list (`front/src/features/notifications/components/notification-bell.tsx`),
the date picker (`front/src/components/shared/date-form-input.tsx`), the metric explanation
(`front/src/components/shared/metric-info.tsx`) and `front/src/features/xtm/xtm-counterparts.tsx`. Both
go once the FDS `Popover`, reported upstream as a *Component gap*, ships.

## 4. Table

The embedded grids wait for the FDS `DataTable` (its "Embedded grids" need, above), like every other
table: the plain-table ask was withdrawn upstream. Stopgap until it reaches `beta`: the vendored legacy `Table*`
(`front/src/components/legacy-ui/table.tsx`), used by
`front/src/features/service-accounts/components/service-account-tokens.tsx`,
`front/src/features/risk-scenarios/components/scenario-loss-estimates-page.tsx`,
`front/src/features/risk-scenarios/components/crq-technique-breakdown.tsx` and
`front/src/features/loss-drivers/components/loss-drivers-data-table.tsx`.

## 5. Chip (`@filigran/design-system@1.12.1`)

- **Usage contract out of date.** `usage-contracts/Chip.md` at 1.12.0 still says data colours are
  filled and do not change under pastel, which contradicts the 1.12.0 CHANGELOG (standard colours:
  inset edge and text in the label colour; pastel: the wash, default text, no edge). Ask: align the
  contract with the CHANGELOG.
- **Ink measured against the base surface only (fixed in 1.12.1).** In 1.12.0 `dataColorInk` picked
  the label ink against the base elevation surface only, so a black label chip on a raised dark card
  (Asset overview > Tags card) read 4.35:1, under the 4.5:1 text floor (#87, UX blocker B1 of #86).
  Fixed upstream by XTM-Foundation/filigran-design-system#430 in 1.12.1 (5.06:1 on the same card),
  consumed by #92. No product-side override.
- **No visible shape for a white label in light theme with Softer tones (open).** Light theme, Softer
  tones on: a white label's fill `rgba(255, 255, 255, 0.21)` on a white card gives the chip no visible
  edge or shape (advisory A1 of #87). Ask: give the pastel chip a visible edge when its fill cannot
  separate it from the surface it sits on.

## 6. Snackbar (`@filigran/design-system@1.14.0`)

- **A message raised while a modal drawer is open is hidden from assistive technology.** The
  `SnackbarViewport` is portalled to `document.body` before the drawer is, so the drawer's Radix
  `hideOthers` marks the viewport's wrapper `aria-hidden="true"` for as long as the drawer is open,
  and an error toast raised by a failed save is neither announced nor reachable by role. The toast
  is painted and clickable: OpenCRQ puts the viewport one level above the drawer overlay
  (`front/src/components/shared/toaster.tsx`), which is not a fix for assistive technology. Ask: keep
  the viewport out of the set a modal layer hides (a live region that survives `hideOthers`), reported
  upstream as a bug.
- **Stacking is the host's to repair.** The viewport and the `Drawer` panel share the
  `--fds-z-overlay` level and the later portal wins, so a toast raised under an open drawer paints
  below it. Ask: a level for transient messages above the overlay, reported upstream as a bug.

## 7. Notice (`@filigran/design-system@1.14.0`)

- **`Alert` does not fit a quiet in-page notice.** The five notices that tell a reader something
  before the figures below (a scope with no asset, a plausibility doubt, the missing data, a pending
  recompute and a pending threat weighing) want a neutral card surface with a thin severity rule, a
  coloured title and a body of any block content. `Alert` is a tinted surface with a 4 px rule, a
  default-ink `title-xs` and a `<p>` description, with no collapse and no busy glyph. Stopgap:
  `front/src/components/shared/notice.tsx`, whose collapse is the FDS `Accordion`. Ask: a
  quiet variant of `Alert`, or a separate component, with a neutral surface, a thin severity rule, a
  coloured title, block content, an optional collapse and a busy leading slot, reported upstream as a
  *Component gap*.

## 8. Host setup (`@filigran/design-system@1.14.0`)

- **Strategy B misses two lines.** The "CSS Import Strategy" of `llms-full.txt` has a Tailwind 4 host
  import `tokens/theme.css` and `styles/gradient-helpers.css`, and `@source` `dist/index.mjs`. But
  `index.mjs` only re-exports `dist/components/*/index.mjs`, so that `@source` finds none of the
  components' classes, and `styles/motion.css`, which holds the drawer, snackbar and skeleton
  keyframes, is not listed. Stopgap: `front/src/styles.css` scans `dist/**/*.mjs` and imports
  `motion.css`. Ask: list both in the strategy.

## 9. Data-visualisation palette (`@filigran/design-system@1.14.0`)

- **No categorical palette.** A chart that tells series or categories apart by hue, with no state to
  convey, has no token: the second ApexCharts series, the slick dashboard's technique and leverage
  bars, the asset type colours of the dependency graph, the attack outcome colours of the top risks
  flow and the NIST CSF function colours. Stopgap: named constants beside each chart
  (`components/shared/chart-utils.ts`, `features/dashboard/widgets/slick-*-widget.tsx`,
  `features/asset-dependencies/dependency-graph-utils.ts`, `features/dashboard/top-risks-flow-utils.ts`,
  `features/budget-reviews/budget-review-csf-utils.ts`). Ask: an ordered categorical palette, light and
  dark, as `@theme` colours.

## 10. Dialog (`@filigran/design-system@2.0.0`)

- **The close icon's accessible name is English only.** `DialogContent` hard-codes `aria-label="Close"`
  on its close icon and takes no prop for it, so a French dialog announces "Close" (advisory A2 of the
  UX review of #1090). No stopgap in the code. Ask: a prop for the translated name. Not reported
  upstream yet.

## 11. Combobox (`@filigran/design-system@2.0.0`)

- **The accessible name of a chip's remove button is English only.** In multiple mode, the × of a chosen
  value is named "Remove" followed by its label: `Chip` takes a `deleteLabel`, but the combobox offers no
  prop to set it, so a French form announces "Remove Aws" (advisory A2 of the UX review of #1115, on the
  scanners of the synchronization rules drawer). No stopgap in the code. Ask: a prop for the translated
  name. Not reported upstream yet.
