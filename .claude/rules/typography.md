---
paths:
  - "front/src/**/*.tsx"
  - "front/src/**/*.css"
---

<!-- Generated from .agents/instructions/typography.md by scripts/render-agent-files.mjs. Edit the source, not this file. -->

Typography with the Filigran Design System Text component: variants, tags, weights, the global body style. Never Tailwind text-* size classes, never a hand-written font class. The conventions below apply to the file being read.

# Typography: the FDS `Text` component

All text of `front` is set with the `Text` component of `@filigran/design-system`. Read the variant list
and the contract from the design system, never from memory: `node_modules/@filigran/design-system/skills/consumer/usage-contracts/Text.md`
and `dist/components/text/Text.mjs`, per [Design System routing](.github/instructions/design-system.instructions.md).

The tag and the style are two choices: `as` picks the element, `variant` the Named Style. `variant` is
required. Omit `as` when the variant's default tag is the right element (`content-*` is a `p`,
`content-caption` a `span`, `title-md` an `h4`...), pass it otherwise.

```tsx
<Text variant="content-base">A paragraph.</Text>
<Text as="span" variant="content-compact" className="text-muted-foreground">Supporting text</Text>
<Text as="h1" variant="title-md">Page title</Text>
<Text as="div" variant="content-compact" className="uppercase">Column heading</Text>
```

## Rules

1. **Never Tailwind size or family classes** (`text-sm`, `text-xl`, `font-sans`...) and **never a hand-written
   FDS typography class** (`text-content-compact`, `font-title-md`, `leading-content-base`...): pick a variant.
   Colour (`text-muted-foreground`, `text-default-secondary`), layout, `truncate`, `uppercase`, `tabular-nums`
   and `leading-none` go in `className`.
2. **Weights**: the variant carries it. `content-base`, `content-compact` have `-medium` (500) and `-bold`
   (600) forms; use them rather than `font-medium` / `font-semibold`. `title-*` variants keep a `font-*`
   class when the design needs another weight than the variant's. `content-caption` has no weight form:
   `font-medium` stays.
3. **No `Text` inside a `Text`**: each renders one element, and a `Text` takes the weight of the one around
   it (`font-[number:inherit]`), which a `font-normal` would have to cancel. A wrapper that sets the text of
   its children takes the variant itself and its children stay plain; a wrapper holding several `Text` is a
   plain element. A small component that is meant to sit in a `Text` (a pill, a mark) is a plain element
   that takes the size around it; a component with its own size has a `Text` root and is never put in one.
   An emphasis inside a `Text` is a plain `<span className="font-medium">` or `<strong>`.
   A `no-restricted-syntax` selector rejects a `Text` written inside another in the same file; a component
   rendering one for you is on the reviewer.
4. **A component that carries text**: `Text as={Component}` when it forwards `className` and takes children
   (a local row, a vendored `TableCell`); the component's own `font-*` is dropped by `Text` (it sets
   `font-weight: inherit`), so the weight goes on the `Text` (`content-*-bold`, or a `font-*` class). A router `Link` cannot (its generics are lost): wrap its label in
   `<Text as="span" ...>`. A component without children (`<AssetName />`) is wrapped in a `Text` span.
5. **Whatever has no `Text` inherits the body**: `styles.css` gives `body` the `content-base` tokens (font,
   size, weight, line height, letter spacing), so a bare `p`, `span`, `td` is 14 px IBM Plex Sans. No tag is
   styled globally: a heading is a `Text`, with a `title-*` variant for a title; a small, muted section label
   may stay a heading element on a `content-*` variant, since `Text` decouples the tag from the style.
6. **Where a `Text` cannot go** (an HTML string given to a chart tooltip, the class map of a third-party
   widget such as the date picker), use the Named Style class the design system ships for it
   (`content-compact`, `content-compact-medium`), nowhere else.
7. **SVG text** is `<Text as="text" ...>`; its size can still be set with a `style` when the drawing scales
   with its `viewBox`.

## Variants in use

| Role | Variant | Notes |
|---|---|---|
| Secondary, supporting text, labels, table-like rows | `content-compact` (12 px) | `-medium` / `-bold` for a stressed label |
| Body text, cell text | `content-base` (14 px) | `-medium` / `-bold` |
| Badge text, micro labels | `content-caption` (10 px) | a `span` |
| Column or panel heading in capitals | `content-compact` + `uppercase` | the plain table's `TableHead` is `content-compact-bold` |
| Page title, figures of a hero | `title-md` (20 px) | `h1` is the page title |
| Section title | `title-sm` (16 px, 700) | `h2` |
| Category label, group header | `title-xs` (14 px, 600) | |
| Landing figure | `title-jumbo` (42 px) | |

## Porting code written for the former `txt-*` scale

A branch that still carries a utility class of the removed theme maps it as follows; the test in
`front/src/styles/typography.test.ts` fails on any `txt-` left under `front/src`.

| Former class | `Text variant` | Delta |
|---|---|---|
| `txt-sub-content` | `content-compact` | none |
| `txt-body2` | `content-compact` | -0.8 px |
| `txt-mini` | `content-caption` | +1 px |
| `txt-container-title` | `content-compact` + `uppercase` | none |
| `txt-title` | `title-md` | -2 px, weight 500 |
| `txt-default`, `txt-table` | `content-base` | -0.4 px, +1 px |
| `txt-category`, `txt-h3` | `title-xs` | none, +1 px and bolder |
| `txt-subtitle`, `txt-subtitle2`, `txt-h5` | `title-sm` | bolder, Geologica, -2 px |
| `txt-h4` | `content-compact-medium` | none |
| `txt-jumbo` | `title-jumbo` | +2 px |

## Code review checklist

- [ ] A `text-sm` / `text-xs` / `text-base` / `text-lg` / `text-2xl` on any element
- [ ] A hand-written `font-content-*`, `text-content-*`, `font-title-*`, `leading-content-*` class
- [ ] A `Text` without a variant that suits its role, or a heading that is not a `Text`
- [ ] A component whose root is a `Text`, used inside a `Text`
- [ ] A `Text` nested in a `Text`
- [ ] A `font-*` weight class on a `content-*` variant that has a weight form
- [ ] A `<div>` or `<span>` used as a text container where a `Text` should be
