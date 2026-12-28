# Stylesheet architecture

`app/globals.css` declares the cascade once and imports focused stylesheets from `app/styles/`:

| Layer | Responsibility |
| --- | --- |
| `framework` | Tailwind's own theme, reset, and generated utilities, nested beneath application styles |
| `theme` | Tailwind theme registration emitted from the application's top-level `@theme` directives |
| `tokens` | Screen typefaces and page colors (`tokens.css`), the paper palette and typefaces (`paper.css`), and shared schedule variables |
| `base` | Body defaults and font rendering |
| `utilities` | Application typography helpers (`tabular-nums`, `font-display`) |
| `components` | Workspace colors, paper previews, operational tables, document components, inspectors, and calendar layouts |
| `print` | Print media rules and the default page margin |

Normal declarations in later layers win over earlier layers. Application component rules intentionally follow generated Tailwind utilities: before this refactor, the unlayered component rules also won over those utilities. Reversing that relationship would change dense table padding, paper previews, and recipe layouts. Typography helpers precede components so document-specific fonts retain priority.

CSS reverses layer priority for `!important`. Keep new important declarations rare and test competing rules in both media. Route-specific inline styles and `@page` settings remain unlayered; they can still supply document-specific orientation and settings. `@theme` directives remain top-level because they are Tailwind compiler input, while ordinary root variables live in `@layer tokens`.

`smoking/smoking.css` participates in `components`. All `.smoke-*` selectors are scoped under `:where(.smoking)`; the scope adds no specificity. This matters because Next.js may retain route styles after navigation. Existing `.smoking` element selectors already have a workspace boundary. Mobile controls retain their 16px input type and 44px button minimum.

## Screen and paper

The screen and the printed packets have separate looks, and the same class names serve both.

- `tokens.css` names every screen color and type size once: `brand`, `data`, `ink`, `muted`, `surface`, `panel`, `selected`, `control`, `line`, `line-strong`, `field-line`, `danger-*`, `warn-*`, and `text-title`, `text-figure`, `text-section`. The older names (`aubergine`, `canvas`, `zinc-*`, `safety-*`, `watch-*` and so on) are aliases of these on screen.
- `paper.css` pins the older names back to the warm paper palette, Fraunces, Inter and IBM Plex Mono, for print and for the packet previews shown on screen.
- Two variants are for use inside `app/styles/`: `@variant workspace` (working pages on screen, never a packet preview) and `@variant paper-root`. Route stylesheets are compiled on their own, so they use `@media screen` instead.
- When a shared component changes on screen, keep its old size and color for print with `print:` classes, and compare the printed pages before and after.
- `.uppercase` has no effect on working pages, so labels read in sentence case. It still applies on paper.

Use the typed primitives in `components/ui.tsx` for shared surfaces, badges, table scroll regions, and form controls. `TableScroll` requires a region label and is keyboard focusable. `Input`, `Select`, and `Textarea` share their field styling; `StatCard` is one plain figure and `KeyFigures` is a row of them. `Notice`, `TwoPane`, `ValueBars` and `FoodCostBar` (`components/Bars.tsx`), `SegmentedControl` and `WhatIfSlider` are the other shared pieces; build pages from them rather than drawing new ones.

## Validation

Build production CSS first, then run browser suites through the disposable database harness documented in [repository structure](repository-structure.md):

```bash
npm run build
PREP_BROWSER_SMOKE=1 BROWSER_SUITES="style-cascade workspace" npm run test:transactions
PREP_BROWSER_SMOKE=1 BROWSER_SUITES="print-controller" npm run test:transactions
```

Use separate harness invocations: workspace changes a shared recipe's yield, while print-controller expects the original fixture value. The print-controller selection also runs recipe-costing.

`style-cascade` tests the built CSS at desktop and mobile widths, covering workspace and paper palettes, table density, sticky headers, smoking scoping and control sizes, and print resets. The workflow suites cover actual editing and printable documents. Run unit tests, TypeScript, and lint as well. Generated OCR vendor assets under `public/ocr/` are excluded from lint; their source is copied from dependencies by `scripts/prepare-ocr.mjs`.
