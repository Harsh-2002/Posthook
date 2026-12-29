---
name: PostHook
description: "Signal Ledger: a daybook-by-light, instrument-rack-by-dark operator console for receiving, inspecting, and delivering webhooks."
colors:
  light-canvas: "#F1F0EA"
  light-surface: "#FAF9F5"
  light-raised: "#FFFFFF"
  light-sunken: "#E8E7E0"
  light-ink: "#14191C"
  light-ink-soft: "#4B565B"
  light-hairline: "#D9D8D0"
  light-border-control: "#6E7A7E"
  light-accent: "#BC3A12"
  light-accent-hover: "#9C2E0C"
  light-accent-soft: "#F7E4D8"
  light-accent-contrast: "#FFFDF8"
  light-success: "#166A48"
  light-warning: "#7F4E00"
  light-danger: "#A6203A"
  light-info: "#1C5D96"
  light-focus: "#14191C"
  dark-canvas: "#0C1012"
  dark-surface: "#12181B"
  dark-raised: "#1A2226"
  dark-sunken: "#080B0D"
  dark-ink: "#E9EEEF"
  dark-ink-soft: "#A3B1B6"
  dark-hairline: "#263135"
  dark-border-control: "#7B8E94"
  dark-accent: "#FF9862"
  dark-accent-hover: "#FFB085"
  dark-accent-soft: "#3A2017"
  dark-accent-contrast: "#23110A"
  dark-success: "#6FD3A5"
  dark-warning: "#F0B65A"
  dark-danger: "#FF8C9C"
  dark-info: "#8FC4F2"
  dark-focus: "#E9EEEF"
typography:
  ui:
    fontFamily: "Barlow, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontWeight: "400 / 500 / 600"
  mono:
    fontFamily: "'IBM Plex Mono', ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace"
    fontWeight: "400 / 500"
rounded:
  xs: "2px"
  small: "4px"
  control: "6px"
  surface: "8px"
  pill: "999px"
spacing:
  "0": "0"
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "24px"
  "6": "32px"
  "7": "48px"
  "8": "64px"
components:
  button-primary:
    backgroundColor: "{colors.light-accent}"
    textColor: "{colors.light-accent-contrast}"
    rounded: "{rounded.control}"
    height: "40px"
  button-secondary:
    backgroundColor: "{colors.light-surface}"
    textColor: "{colors.light-ink}"
    rounded: "{rounded.control}"
    height: "40px"
  input:
    backgroundColor: "{colors.light-surface}"
    textColor: "{colors.light-ink}"
    rounded: "{rounded.control}"
    height: "40px"
  status-chip:
    backgroundColor: "{colors.light-success-soft}"
    textColor: "{colors.light-success}"
    rounded: "{rounded.small}"
    height: "22px"
---

# Design System: PostHook — "Signal Ledger"

## 1. Overview

**Mode:** Operate (operator console / monitoring, with a secrets-and-security modifier). Every screen exists to receive, read, route, or recover events.

**Identity in one line:** a well-kept dispatch logbook wired to a patchbay — *Daybook* paper by light, *Night rack* instrument panel by dark, with a single **Postmark** vermilion accent and exact mono data.

**Thesis (3–6 lines):**

1. **Job:** let a developer or agent builder see what arrived, prove it is authentic, and get it delivered — without guessing.
2. **Idea:** the interface is a signal ledger. Time runs down a quiet column; every event is a receipt, every delivery is a line item with attempts, and every status is stated in words, icons, and color.
3. **World:** day is cool paper (`#F1F0EA` canvas, `#FAF9F5` panels, blue-black ink) with a vermilion cancellation-stamp accent; night is a blue-black rack (`#0C1012`, `#12181B`) where the accent warms to apricot. Hairlines and whitespace build structure; 2–8 px radii keep it instrument-like; only floating layers cast shadows.
4. **Type:** Barlow (signage-derived grotesk) for the interface, IBM Plex Mono for identifiers, payloads, timestamps, URLs, and counts. Three UI weights, two mono weights, bundled locally.
5. **Hierarchy:** page title and one primary action → the live stream or list → the selected record (inspector/attempt) → metadata and secondary tools.
6. **Rejects:** card dashboards, hero-metric tiles, fake health scores, gradients, glass blur, neon "hacker" terminal skins, pill-everything, emoji chrome, nested cards, bounce animation, hover-only actions, raw stack traces, and colored status without text.

**What makes it PostHook, not a reskin:** the time-rail rows, the method-chip + mono path pairing, the "receipt stack" inspector, the status vocabulary (Queued → Attempting → Retrying → Delivered / Dead), the Postmark mark (one inbound port fanning out to two outbound ports), and the dispatch-log voice. It borrows no palette, type, shell, or motif from Reader, Buzz, Speak, Orva, Cairn, or firstfinger.

---

## 2. Identity

### 2.1 Name, tone, voice

- **Product name:** PostHook (one word, capital P and H). **Wordmark:** `PostHook`.
- **Voice:** calm, exact, dry, operator-to-operator. Short sentences. Sentence case. Real numbers with units. "You" is the operator; the product is "PostHook".
- **Never:** exclamation marks, "Oops", "Uh oh", "Something went wrong", "magic", "supercharge", "seamless", anthropomorphic errors, jokes in destructive flows.

### 2.2 Mark — "The Fork"

One inbound port at the top fans out through a junction into two outbound ports: one request in, many deliveries out. In color, only the inbound port uses the accent; the stem, junction, branches, and outbound ports use `currentColor`.

```svg
<svg viewBox="0 0 24 24" width="24" height="24" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="PostHook">
  <!-- stem and branches -->
  <path d="M12 6V12" stroke="currentColor" stroke-width="2.25" stroke-linecap="round"/>
  <path d="M12 12C12 15.75 4.5 15.25 4.5 19.5" stroke="currentColor" stroke-width="2.25" stroke-linecap="round"/>
  <path d="M12 12C12 15.75 19.5 15.25 19.5 19.5" stroke="currentColor" stroke-width="2.25" stroke-linecap="round"/>
  <!-- inbound port (accent) -->
  <rect x="8.5" y="2" width="7" height="4" rx="1" fill="var(--color-accent)"/>
  <!-- outbound ports -->
  <rect x="2.25" y="19.5" width="4.5" height="2.5" rx="1" fill="currentColor"/>
  <rect x="17.25" y="19.5" width="4.5" height="2.5" rx="1" fill="currentColor"/>
</svg>
```

- **Geometry:** 24×24 grid, 2.25 px strokes, no junction blob; a straight stem meets two symmetric cubic branches that land on 4.5×2.5 outbound ports; inbound port 7×4. Keep ≥2 px safe padding on all sides.
- **Monochrome variant:** every fill/stroke `currentColor` (forced colors, print, one-color contexts).
- **Lockup:** mark + 8 px gap + `PostHook` in Barlow 600, tracking `-0.02em`; wordmark size = 0.8 × mark height (24 px mark → 19 px wordmark; 32 px mark → 26 px wordmark). No tagline in app chrome. Auth pages may add one plain line: "Sign in to your PostHook instance."
- **Clear space:** at least half the mark height on all sides (12 px for a 24 px mark).
- **Minimum sizes:** mark 16 px (favicon); UI uses 20 px (mobile top bar/rail) or 24 px (sidebar/auth). Do not stretch, rotate, or recolor outside tokens.
- **App icon / favicon:** ink `#14191C` rounded-square field; fork in paper `#FAF9F5`; inbound port in dark-theme accent `#FF9862`. Favicon: SVG + 32 px PNG. Apple touch 180 px. PWA 192/512 `any` + 512 `maskable` (mark scaled to 56% of canvas, centered inside the 80% safe zone). No text in icons.
- **Stroke icons:** 24 px grid, 1.75 px stroke, round caps and joins, `currentColor`, 16/20/24 px display sizes, inline updatable sprite (~30 icons), never an icon font. Decorative icons `aria-hidden="true"`; icon-only buttons need accessible names.

### 2.3 Taglines and labels

- Onboarding title: **"Receive your first event."** (not a marketing hero — it is step 1 of the product).
- No slogan in the sidebar, top bar, or manifest description beyond: "Inspect and deliver webhooks from your own server."

---

## 3. Colors

Three layers live in `src/lib/styles/tokens.css` (Appendix A): raw primitives (`--raw-*`), semantic roles (`--color-*`, `--syntax-*`, `--chart-*`), and thin component aliases when needed. **Components consume only semantic tokens.** Both themes define the same 48 semantic keys (parity tested).

### 3.1 Light — "Daybook"

| Semantic token | Value | Role |
| --- | --- | --- |
| `--color-canvas` | `#F1F0EA` | Page background (cool paper). |
| `--color-surface` | `#FAF9F5` | Panels, tables, inputs, sidebar. |
| `--color-raised` | `#FFFFFF` | Dialogs, sheets, menus, popovers, toasts. |
| `--color-sunken` | `#E8E7E0` | Code wells, table headers, method chips, segmented tracks. |
| `--color-hover` | `#EFEEE8` | Row/ghost hover on surface. |
| `--color-ink` | `#14191C` | Primary text, icons, focus ring. |
| `--color-ink-soft` | `#4B565B` | Secondary text, hints, metadata. |
| `--color-placeholder` | `#5E696E` | Placeholders, disabled-adjacent text (never alpha-faded). |
| `--color-hairline` | `#D9D8D0` | Decorative separators, row rules, table grid. |
| `--color-hairline-strong` | `#B8B7AC` | Stronger decorative rules, resizer grip. |
| `--color-border-control` | `#6E7A7E` | Inputs, checkboxes, secondary buttons, segmented outlines (≥3:1). |
| `--color-accent` | `#BC3A12` | Postmark: primary buttons, links, live marker, focus-adjacent marks. |
| `--color-accent-hover` | `#9C2E0C` | Hover/pressed text links, primary hover. |
| `--color-accent-active` | `#82250A` | Primary pressed. |
| `--color-accent-contrast` | `#FFFDF8` | Text/icon on accent fills. |
| `--color-accent-soft` | `#F7E4D8` | Selected rows, active nav, accent tint. |
| `--color-accent-soft-ink` | `#9C2E0C` | Text/icons on accent-soft. |
| `--color-focus` | `#14191C` | 2 px focus ring (+2 px offset). |
| `--color-caret` / `--color-selection` | `#14191C` / `#F3D2BF` | Caret; text selection (text stays ink). |
| `--color-success` / `-soft` | `#166A48` / `#DEEFE6` | Delivered, Verified, Active, saved, success. |
| `--color-warning` / `-soft` | `#7F4E00` / `#F6E8CE` | Retrying, Queued warnings, paused, unsigned warning. |
| `--color-danger` / `-soft` | `#A6203A` / `#F9E2E7` | Dead, invalid signature, destructive text/alerts. |
| `--color-danger-fill` / `-hover` / `--color-on-danger` | `#A6203A` / `#8A1A30` / `#FFFFFF` | Solid destructive confirm buttons. |
| `--color-info` / `-soft` | `#1C5D96` / `#E0ECF6` | Neutral info, queued, links inside docs/help. |
| `--color-disabled-bg` / `-ink` | `#E8E7E0` / `#5E696E` | Disabled fields/buttons (still readable). |
| `--color-scrim` | `rgb(12 16 18 / 0.45)` | Modal backdrop. |

### 3.2 Dark — "Night rack"

| Semantic token | Value | Role |
| --- | --- | --- |
| `--color-canvas` | `#0C1012` | Page background. |
| `--color-surface` | `#12181B` | Panels, tables, sidebar. |
| `--color-raised` | `#1A2226` | Dialogs, sheets, menus, popovers, toasts. |
| `--color-sunken` | `#080B0D` | Code wells, table headers, inset wells. |
| `--color-hover` | `#182024` | Row/ghost hover. |
| `--color-ink` | `#E9EEEF` | Primary text, icons, focus ring. |
| `--color-ink-soft` | `#A3B1B6` | Secondary text, hints. |
| `--color-placeholder` | `#8E9DA2` | Placeholders. |
| `--color-hairline` | `#263135` | Decorative separators. |
| `--color-hairline-strong` | `#3A484D` | Stronger decorative rules. |
| `--color-border-control` | `#7B8E94` | Control boundaries (≥3:1). |
| `--color-accent` | `#FF9862` | Postmark accent. |
| `--color-accent-hover` | `#FFB085` | Hover / soft-ink. |
| `--color-accent-active` | `#FFC29E` | Pressed. |
| `--color-accent-contrast` | `#23110A` | Text/icon on accent fills. |
| `--color-accent-soft` | `#3A2017` | Selected rows, active nav, tint. |
| `--color-accent-soft-ink` | `#FFB085` | Text/icons on accent-soft. |
| `--color-focus` | `#E9EEEF` | Focus ring. |
| `--color-caret` / `--color-selection` | `#E9EEEF` / `#5A3222` | Caret; selection. |
| `--color-success` / `-soft` | `#6FD3A5` / `#133024` | Delivered, Verified, Active. |
| `--color-warning` / `-soft` | `#F0B65A` / `#372812` | Retrying, paused, warnings. |
| `--color-danger` / `-soft` | `#FF8C9C` / `#3A1A22` | Dead, invalid signature, danger text. |
| `--color-danger-fill` / `-hover` / `--color-on-danger` | `#E2687C` / `#F08395` / `#1F080D` | Solid destructive confirm buttons. |
| `--color-info` / `-soft` | `#8FC4F2` / `#142B3E` | Queued/info. |
| `--color-disabled-bg` / `-ink` | `#1A2226` / `#8E9DA2` | Disabled fields. |
| `--color-scrim` | `rgb(0 0 0 / 0.62)` | Modal backdrop. |

### 3.3 Measured contrast (WCAG 2.x, computed from Appendix A tokens)

Floors: **text ≥ 4.5:1**, **non-text controls, focus rings, chart marks ≥ 3:1**. Values below were computed by script; both themes carry the same roles.

| Pair | Light | Dark | Floor |
| --- | --- | --- | --- |
| ink on canvas / surface / raised | 15.51 / 16.81 / 17.71 | 16.33 / 15.31 / 13.79 | 4.5 |
| ink on sunken / hover / accent-soft | 14.29 / 15.24 / 14.38 | 16.86 / 14.12 / 12.83 | 4.5 |
| ink-soft on canvas / surface / sunken | 6.61 / 7.17 / 6.09 | 8.67 / 8.12 / 8.95 | 4.5 |
| placeholder on surface / canvas | 5.36 / 4.94 | 6.39 / 6.82 | 4.5 |
| border-control on surface / canvas / raised | 4.20 / 3.87 / 4.42 | 5.24 / 5.59 / 4.72 | 3.0 |
| accent on surface / canvas / raised | 5.31 / 4.90 / 5.60 | 8.46 / 9.03 / 7.63 | 4.5 |
| accent-hover on surface | 7.09 | 10.07 | 4.5 |
| accent-contrast on accent / hover / active | 5.51 / 7.35 / 9.31 | 8.58 / 10.21 / 11.65 | 4.5 |
| accent-soft-ink on accent-soft | 6.07 | 8.44 | 4.5 |
| success on surface / success-soft | 6.25 / 5.52 | 9.84 / 7.82 | 4.5 |
| warning on surface / warning-soft | 6.66 / 5.80 | 9.85 / 7.83 | 4.5 |
| danger on surface / danger-soft | 6.90 / 5.91 | 8.09 / 7.02 | 4.5 |
| on-danger on danger-fill / hover | 7.27 / 9.25 | 5.92 / 7.63 | 4.5 |
| info on surface / info-soft | 6.52 / 5.73 | 9.68 / 7.85 | 4.5 |
| focus on surface / canvas / accent-soft | 16.81 / 15.51 / 14.38 | 15.31 / 16.33 / 12.83 | 3.0 |
| disabled-ink on disabled-bg | 4.55 | 5.76 | 4.5 |
| syntax key/string/number/keyword/punct on sunken | 5.54 / 6.10 / 6.03 / 7.18 / 6.09 | 10.66 / 10.84 / 11.09 / 9.83 / 8.95 | 4.5 |
| chart-label on surface / chart-axis on surface | 7.17 / 4.20 | 8.12 / 5.24 | 4.5 / 3.0 |

**Focus rule:** `outline: 2px solid var(--color-focus); outline-offset: 2px;`. The ring always sits on the surrounding surface or accent-soft (never directly on accent fill), where contrast is ≥12.8:1. On accent fills the 2 px offset gap shows the canvas/surface behind it. Focus is never removed without an equivalent ring.

**Hairlines are decorative.** Surface-vs-canvas contrast is low by design (1.08 light / 1.07 dark); structure comes from 1 px hairlines plus spacing, and every interactive boundary uses `--color-border-control` (≥3.5:1). Never use `--color-hairline` as the only boundary of an input, checkbox, button, or focus indicator.

### 3.4 Color rules

- One accent role (Postmark vermilion) for primary actions, links, active nav, selection tint, live marker, and `--chart-received`. Status hues are reserved for status: success (pine), warning (amber), danger (claret), info (steel blue). Purple appears only as a JSON keyword syntax color.
- Status is **never color-only**: chip = icon + word + tinted background; charts = legend + summary + table alternative; invalid fields = danger text + icon + `aria-invalid`.
- Method badges (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`) are neutral mono chips on sunken with a hairline — no rainbow method palette. The text carries the meaning.
- No decorative gradients, glass blur, colored stripes, glows, or alpha-faded text tokens. Scrim is the only alpha surface.
- Selection text stays `--color-ink` on `--color-selection`. Browser `accent-color` is `--color-accent`.
- **Theme-color meta:** `#F1F0EA` (light) / `#0C1012` (dark), swapped by `/theme.js` and the theme store. Manifest static colors: `theme_color: #12181B`, `background_color: #0C1012`.

### 3.5 Data visualization

| Token | Light | Dark | Meaning |
| --- | --- | --- | --- |
| `--chart-delivered` | `#166A48` | `#6FD3A5` | Delivered attempts/deliveries. |
| `--chart-retrying` | `#7F4E00` | `#F0B65A` | Retrying + queued. |
| `--chart-dead` | `#A6203A` | `#FF8C9C` | Dead. |
| `--chart-queued` | `#1C5D96` | `#8FC4F2` | Queued/in progress (single-series contexts). |
| `--chart-received` | `#BC3A12` | `#FF9862` | Events received per hour. |
| `--chart-grid` / `--chart-axis` / `--chart-label` / `--chart-band` | `#D9D8D0` / `#6E7A7E` / `#4B565B` / `#E8E7E0` | `#263135` / `#7B8E94` / `#A3B1B6` / `#080B0D` | Grid, axis, labels, alternating hour band. |

- Stack order in outcome bars is fixed (delivered → retrying → dead); queued/attempting shown in the live queue, not stacked by hour. Bars start at zero, 24 hourly buckets, ticks every 3 hours plus first/last, labels 12 px mono.
- Every chart has an accessible name, a one-sentence summary, a `<table>` alternative toggled by a visible "Show as table" button, and keyboard-focusable bars or a data table. Charts use pure SVG/CSS — no chart library.
- Colorblind/grayscale: legend + direct labels + table carry meaning; in `forced-colors` and print, series fall back to `CanvasText` with 45° hatch patterns for dead and retrying. Never rely on the red/green distinction alone.

---

## 4. Typography

### 4.1 Families and loading

| Role | Family | Weights | Source / fallback |
| --- | --- | --- | --- |
| UI, headings, wordmark | **Barlow** | 400, 500, 600 | `@fontsource/barlow` (local WOFF2 bundled by Vite; latin subset) → `system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif` |
| Identifiers, payloads, code, timestamps, counts, URLs | **IBM Plex Mono** | 400, 500 | `@fontsource/ibm-plex-mono` (local WOFF2; latin subset) → `ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace` |

- Import only `latin-400/500/600.css` for Barlow and `latin-400/500.css` for IBM Plex Mono (add subsets only when localization requires them). `font-display: swap`; preload only Barlow 400 and 500 woff2 files. Never fetch fonts from a CDN. Total font payload target ≤ 120 KB.
- Three UI weights, two mono weights. No faux bold, no italics except forced fallback (avoid italics in UI).

### 4.2 Fixed type scale (root 16 px, no `clamp()`)

| Token | Size / line-height | Weight | Use |
| --- | --- | --- | --- |
| `--text-2xl` | 34 px / 1.12 (`--leading-2xl`) | 600, tracking `-0.015em` | Auth and onboarding single-purpose titles only. |
| `--text-xl` | 28 px / 1.2 (`--leading-xl`) | 600, tracking `-0.01em` | Page H1 (one per route). |
| `--text-lg` | 22 px / 1.3 (`--leading-lg`) | 600 | Dialog/sheet title, major section heading, empty-state page heading. |
| `--text-md` | 18 px / 1.4 (`--leading-md`) | 600 | Panel headings, subsection titles, onboarding step titles. |
| `--text-base` | 16 px / 1.55 (`--leading-base`) | 400 | Body copy, descriptions, form controls (desktop and mobile), auth copy. |
| `--text-sm` | 14 px / 1.45 (`--leading-sm`) | 400 / 500 | Default UI text: nav items, table cells, buttons, hints, labels, alerts. |
| `--text-xs` | 12 px / 1.35 (`--leading-xs`) | 500 | Chips, badges, table micro-labels, counts, `<kbd>`, chart ticks. Never long body text. |
| `--text-mono-sm` | 13 px / 1.5 (`--leading-mono-sm`) | 400 / 500 | IDs, slugs, ingress URLs, table code cells, inputs with mono content, timestamps in dense rows. |
| `--text-mono-xs` | 12 px / 1.4 (`--leading-mono-xs`) | 500 | Method chips, status counts, key prefixes, `<kbd>`, badges. |
| `--text-code` | 14 px / 1.6 (`--leading-code`) | 400 | Payload viewer, JSON, curl/code blocks, attempt request/response bodies. |

**Rules**

- Labels sit above inputs at 14 px/500; hints 14 px/400 ink-soft; errors 14 px/500 danger with icon. Helper text never below 12 px; core UI text never below 14 px except badges/micro-labels.
- Uppercase only for short micro-labels (sidebar section label "Configure", 12 px/500, `letter-spacing: 0.06em`); never uppercase sentences or button labels. Method chips and HTTP verbs are uppercase by convention (mono).
- **Tabular numerals** (`font-variant-numeric: tabular-nums`) on all counts, rates, durations, sizes, timestamps, byte values, ports, and chart axes. Barlow supports `tnum`; IBM Plex Mono is inherently fixed-width.
- Prose measure 65ch (`--layout-measure`); form and settings columns max 640 px. Headings `text-wrap: balance`; long paths/URLs/keys wrap with `overflow-wrap: anywhere` inside their own containers or scroll horizontally inside a labelled code/table scroller — never truncate a required identifier without a copy/full-value path.
- Identifiers (`evt_…`, `dlv_…`, `phk_…`), HTTP methods, paths, headers, query parameters, URLs, counts, durations and byte sizes are always mono; prose, names, labels and buttons are UI sans.
- Inputs are 16 px computed on coarse pointers (`@media (pointer: coarse) { input, select, textarea { font-size: 1rem; } }`) even when desktop styling uses 14 px mono where appropriate; never rely on nominal rem against a scaled root (root stays 16 px).
- 200% zoom and text-spacing overrides (line-height 1.5×, paragraph 2×, letter 0.12em, word 0.16em) must reflow without clipping; no fixed-height text containers.

---

## 5. Scales and tokens

All values are tokens in Appendix A; component styles use `var(--…)` only.

### 5.1 Spacing

`--space-0: 0` · `--space-half: 2px` · `--space-1: 4px` · `--space-2: 8px` · `--space-3: 12px` · `--space-4: 16px` · `--space-5: 24px` · `--space-6: 32px` · `--space-7: 48px` · `--space-8: 64px`.

- Rhythm 4/8/12/16/24/32/48. Page inset (`--layout-inset`): 16 px compact, 24 px ≥768, 32 px ≥1024. Panel padding 16 px (compact) / 16–24 px (desktop). Section gap 24–32 px; gap after heading ≤ gap before next section.
- Table cell padding: 12 px vertical / 16 px horizontal desktop (aligned with 16 px panel padding); 12 px / 16 px cards. Form field stack gap 4 px; field group gap 16–20 px; form section gap 32 px.

### 5.2 Sizing, density, targets

| Token | Value | Use |
| --- | --- | --- |
| `--control-sm` | 32 px | Dense table icon buttons, filter controls (fine pointer). |
| `--control-md` | 40 px | Default buttons, inputs, selects. |
| `--control-lg` | 48 px | Primary mobile actions, auth inputs at comfortable density. |
| `--target-coarse` | 44×44 px effective | Minimum hit area on `(pointer: coarse)` for every interactive control, including 32 px visual controls (bounded `::after` expansion ≤6 px, no neighbor overlap) and real 44–48 px stacked rows/buttons. |
| `--badge-height` | 22 px | Status chips, method chips (24 px on coarse with expanded hit area when interactive). |
| `--row-height` | 40 px (48 px coarse) | Table/list row minimum height. |
| `--icon-sm/md/lg/xl` | 16 / 20 / 24 / 32 px | Inline / buttons+nav / standalone / empty-state marks. |

- **Density:** one deliberate operator density on desktop (40 px rows, 32/40 px controls, 14 px UI text), automatically becoming comfortable on coarse pointers (≥44–48 px targets, 16 px inputs, stacked cards for tables). There is no user density switch in the MVP.
- Minimum target: WCAG 2.2 AA 24×24 CSS px with spacing exception at minimum; house floor 44×44 effective on coarse pointers. Checkboxes/radios are 20×20 px inputs inside a ≥44 px wrapping label on coarse, with ≥8 px spacing between adjacent targets.
- Touch targets separated by ≥8 px. Set `touch-action: manipulation` on buttons/links.

### 5.3 Radius

`--radius-xs: 2px` (kbd, inline marks) · `--radius-sm: 4px` (chips, badges, table wells) · `--radius-control: 6px` (buttons, inputs, selects, nav items, tabs) · `--radius-surface: 8px` (panels, dialogs, sheets, menus, code wells) · `--radius-pill: 999px` (live dot container, switch track, avatar if ever needed). Nothing larger; no pill buttons.

### 5.4 Elevation

Borders first. Base surfaces, panels, tables, rows, buttons and inputs are **flat** (no shadow). Shadow is reserved for floating layers, paired with `--color-raised` and a hairline:

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--shadow-popover` | `0 1px 2px rgb(20 25 28 / .08), 0 8px 24px rgb(20 25 28 / .14)` | `0 1px 2px rgb(0 0 0 / .5), 0 10px 28px rgb(0 0 0 / .55)` | Menus, popovers, autocomplete listboxes, toasts. |
| `--shadow-dialog` | `0 2px 6px rgb(20 25 28 / .10), 0 24px 64px rgb(20 25 28 / .20)` | `0 2px 6px rgb(0 0 0 / .55), 0 28px 80px rgb(0 0 0 / .65)` | Dialogs, sheets, command palette. |

### 5.5 Z-index bands

`--z-base: 0` (content) · `--z-sticky: 10` (sticky table headers, filter bars, bulk bar on desktop) · `--z-popover: 20` (menus, popovers, tooltips) · `--z-nav: 30` (empty for native dialog top layer; reserved for non-dialog nav overlays) · `--z-scrim: 40` · `--z-dialog: 50` (native `<dialog>` is in the top layer; tokens still describe intent for custom layers) · `--z-toast: 60` · `--z-banner: 70` (offline/connection banner, update notice). Never use raw numbers like `9999`; sticky headers never overlap open dialogs (top layer) or focused controls (`scroll-padding`).

### 5.6 Motion

| Token | Value | Use |
| --- | --- | --- |
| `--dur-1` | 100 ms | Press/hover color/opacity feedback. |
| `--dur-2` | 160 ms | Menus, popovers, tooltips, row highlight, disclosure. |
| `--dur-3` | 220 ms | Dialogs/sheets enter/exit (opacity + 4–8 px translate), mobile sheet slide. |
| `--ease-out` | `cubic-bezier(0.2, 0, 0, 1)` | Enter/state change. |
| `--ease-in` | `cubic-bezier(0.4, 0, 1, 1)` | Exit. |
| `--ease-linear` | `linear` | Determinate progress bars only. |

- Animate only opacity/transform/color/border-color; never width, height, padding, top/left on content. No bounce, spring, parallax, or decorative loops. No auto-playing motion > 5 s; the **Live** marker is a static dot + text, not a blinking animation.
- New live rows get a one-shot 1.2 s fade from `--color-accent-soft` to transparent using an overlay pseudo-element (no layout shift); under reduced motion rows simply appear.
- `prefers-reduced-motion: reduce` sets animation/transition durations to 1 ms, `scroll-behavior: auto`, and disables skeleton shimmer (static sunken rows instead). Covered in `base.css` globally and tested.
- Loading waits under ~300 ms show nothing (avoid flicker); skeletons appear after that and match final row geometry; refresh never blanks existing content.

### 5.7 Breakpoints and layout widths

| Token | Width | Shell | Notes |
| --- | --- | --- | --- |
| compact | `< 768px` | Top app bar 56 px + bottom tab bar 56 px + safe areas | Single column, stacked cards, bottom sheets, More sheet. |
| medium | `768–1023px` | Left rail 88 px (labelled icons) | Two-column forms and two-column cards; list tables appear at ≥1200 px. |
| expanded | `1024–1439px` | Left sidebar 240 px | Full nav visible; settings secondary nav; cards until 1199 px. |
| large | `≥ 1440px` | Sidebar + content frame max 1440 px centered | Endpoint split-pane (list + inspector) available at `≥ 1200px` (`--bp-split`). |

Content max width `--layout-content-max: 1440px`; prose measure 65ch; forms `--layout-form-max: 760px`; dialogs sm 400 / md 560 / lg 720 px (`max-width: calc(100vw - 32px)`); split inspector min 420 px, list min 480 px. No horizontal page overflow at 320 px; wide content scrolls in its own labelled region.

---

## 6. Layout, navigation, shell

### 6.1 Information architecture

```
Overview (/)                         real signals + live events
Endpoints (/endpoints)               inboxes
  Endpoint detail (/endpoints/:id)   tabs: Events · Routes · Settings
    Route editor (/endpoints/:id/routes/new, /routes/:routeId)
    Endpoint settings (/endpoints/:id/settings)
  Event inspector (/events/:eventId)
Deliveries (/deliveries)             every delivery + attempts
  Delivery detail (/deliveries/:deliveryId)
Dead letters (/dead-letters)         dead deliveries: retry / delete
Destinations (/destinations, /new, /:id)
API keys (/api-keys)
Audit log (/audit)                    filterable operator action log
Settings (/settings#instance|retention|delivery|signing|appearance|about)
Auth: /setup, /login · PWA: /offline.html
```

- **Desktop sidebar (≥1024 px, 232 px):** brand row (mark + wordmark, links to `/`); "Jump to… ⌘K" palette button (search-like, 36 px); primary nav: Overview, Endpoints, Deliveries (live queue count when > 0), Dead letters (danger count when > 0); section label **Configure**: Destinations, API keys, Audit log; spacer; footer: Settings, account popover (username, Appearance radio System/Light/Dark, Keyboard shortcuts, Sign out). Active destination: `aria-current="page"`, accent-soft background, accent-soft-ink text, 2 px inset start marker, weight 500.
- **Tablet rail (768–1023 px, 76 px):** mark at top; palette icon button; labelled items (20 px icon + 12 px label): Overview, Endpoints, Deliveries, Dead letters, Destinations, API keys; bottom: Settings and account (opens popover/sheet). `aria-current` and visible active background as above.
- **Phone (<768 px):** top app bar 56 px (mark link to `/`, Search icon button opening the palette, aria-label "Search and commands") with `padding-top: env(safe-area-inset-top)`; bottom tab bar 56 px + `env(safe-area-inset-bottom)` with four items: Overview, Endpoints, Deliveries, More (icon + 12 px label; active pill behind icon + 600 label + `aria-current="page"`). **More** opens a bottom sheet (native `<dialog>`) listing Dead letters (count), Destinations, API keys, Audit log, Settings, Keyboard shortcuts, Appearance (System / Light / Dark radios), Sign out — each 48 px row. The More tab shows the active state when the current route belongs to its group. One primary page action lives in the page header (never a floating action button); it stays thumb-reachable via full-width buttons at the top of empty states and forms.
- **PageHeader:** breadcrumbs (detail routes, 14 px, chevrons; collapsed middle on mobile with full path in the back label), H1 (28 px; 22 px on compact if needed for 320 px fit), optional one-line description (64ch max, ink-soft), action cluster (one primary + secondary/ghost/menu) that wraps beneath the title on compact. One H1 per route; `document.title = "{Page} · PostHook"`.
- **Endpoint detail tabs** are links with `aria-current="page"` (Events, Routes with count, Settings) — never ARIA tabs for URL navigation. In-panel tabs (event inspector, settings appearance radio groups) follow ARIA patterns.

### 6.2 Scrolling, scrollbars, safe areas

- Compact/medium: document scrolls; sticky elements limited to top bar, page header actions? (no), sticky tab strip under top bar with `scroll-padding-top`, bottom tab bar fixed with safe-area padding. Use `min-height: 100dvh` (fallback `100svh`), never raw `100vh`.
- Expanded endpoint split view (`≥1200px` with a selected event): workspace fills `100dvh` under the page header (which is fixed height) with two independent scroll panes (list + inspector). List toolbar/filters sticky at pane top; inspector header sticky at pane top; both panes `.scroll-hidden`. Below 1200 px, selection navigates to `/events/:eventId` with normal document scroll.
- **Hidden scrollbar chrome, preserved scrolling:** every app scroll container (sidebar, main panes, tables, code/JSON viewers, horizontal scrollers, tab strips, menus, listboxes, dialogs, sheets) uses `scrollbar-width: none; -ms-overflow-style: none;` plus `::-webkit-scrollbar { display: none; width: 0; height: 0; }`. Never use `overflow: hidden` to fake it. Scrollability stays discoverable: partial next row, sticky header, edge hairline, pan hint ("Scroll for more columns" or gradient fade? no gradients — use a 1 px hairline + last column clipping), labelled focusable `tabindex="0"` region for horizontal scrollers.
- Dialogs/sheets lock background scroll while preserving scroll position, use `overscroll-behavior: contain`, `max-height: min(85dvh, …)`, sticky footer actions with safe-area padding, and never place critical actions under the software keyboard (`scroll-padding-bottom` + `visualViewport`-aware focus).
- Skip link: "Skip to content" as the first focusable element, hidden until `:focus-visible`, target `<main id="main" tabindex="-1">`, `--z-banner` band.
- On full-route changes: move focus once to the H1 or `<main>` (not both), update title, restore/preserve scroll on back (filters/query in URL). No focus moves on in-view filter/tab changes; don't double-announce route names in a live region.

### 6.3 Command palette and keyboard

- **Global:** `Cmd/Ctrl+K` opens the command palette (discoverable button in sidebar/rail and Search icon on mobile). All global navigation uses modified keys, so WCAG 2.1.4 is satisfied without global single-key shortcuts.
- **Palette behavior (not used in console):** native `<dialog>` + labelled combobox/listbox (APG): `role="combobox"`, `aria-expanded`, `aria-controls`, `aria-activedescendant`; ↑/↓ move, Enter runs, Escape closes and restores focus to the opener; click outside closes; results grouped **Go to**, **Actions**, **Endpoints**, **Destinations**, **Events** (matches IDs/slugs/paths/deliveries). Actions: New endpoint, New destination, Create API key, Replay last event? (only when an event context exists — omit globally), Toggle theme (Light/Dark/System), Copy base URL, Keyboard shortcuts, Sign out. Empty query shows: Go to pages + recent endpoints/destinations (from session memory, non-sensitive) + actions. No results: "No matches for “xyz”. Try an endpoint name, event ID, or page." Recent items only in memory, never persisted.
- **Scoped list shortcuts** (toggle in Appearance, default on; active only while focus is inside the list region — never global):
  - `j` / `k` — next / previous row (moves focus, not selection).
  - `Enter` — open focused row.
  - `x` — toggle row selection (events list, dead letters).
  - `r` — replay selected/focused event (events list) or retry focused delivery (dead letters; opens the same dialogs as the buttons).
  - `Escape` — clear selection or leave the bulk bar.
  - Shortcuts are listed in the shortcuts dialog with the scope note ("Active while focus is inside a list; turn off in Settings → Appearance") and disabled when the toggle is off. Inputs/textarea/select/contenteditable suppress list shortcuts except Escape.
- **Shortcuts dialog** (`?` is not a global shortcut): opened from palette, account popover, More sheet, or Settings; shows global, list, dialog, and viewer keys in a `<dl>`/table.
- **Viewer keys:** within a focused code/JSON viewer, native text selection and Ctrl/Cmd+F work; no custom hijacking of browser shortcuts (Cmd+W/T/L/R etc.).

---

## 7. Components and states

Every component defines purpose, variants, states, keyboard/ARIA, responsive behavior, and content extremes. Component styles use semantic tokens only. All interactive elements show `:focus-visible`. **Hover styles only under `@media (hover: hover) and (pointer: fine)`.** Coarse pointer targets ≥44 px effective.

### 7.1 Inventory

| Component | Variants / sizes | Required states | Behavior / notes |
| --- | --- | --- | --- |
| **Button** | primary, secondary, ghost, quiet-danger (text danger), danger (solid, confirm dialogs only); sm 32 / md 40 / lg 48 | default, hover, focus-visible, active, busy (`aria-disabled="true"` + guard + label progress), disabled (with nearby reason) | One primary per view/section. Busy keeps focus on the button and swaps/extends label ("Saving…"). Native `disabled` only when a visible reason exists nearby. 44 px min-height on coarse. |
| **IconButton** | 32/40 visual; 20 px icon | default, hover, focus, active, busy, disabled | Always `aria-label`; tooltip as supplement only. Copy, close, clear search, overflow menu. |
| **Link** | inline (underlined), standalone, nav | hover, focus, visited (inline stays ink-soft), active | Accent color; inline links underlined always so they are not color-only. External links show an icon and `target="_blank" rel="noopener noreferrer"` only for `http(s)` destination URLs. |
| **PageHeader / Breadcrumbs** | default; detail; settings | loading (skeleton title), loaded | See §6.1. Actions wrap; none hidden behind hover. |
| **Field** (label + hint + error) | input/textarea/select/group | default, focus, invalid, disabled, readonly, busy | Persistent visible `<label for>`, hint via `aria-describedby`, error text + icon + `aria-invalid="true"`, first invalid field focused on submit, values preserved on failure. Required/optional said in text only when ambiguous. |
| **TextInput / Textarea** | sm/md; mono or sans; prefix/suffix | above | Native inputs; 16 px min on coarse; `autocomplete`, `inputmode`, `spellcheck="false"` for slugs/headers/paths; textarea resizes vertically; character counts near limits only. |
| **PasswordInput** | — | hidden, shown, caps-lock hint (optional) | Show/hide button `aria-pressed` + label "Show password"/"Hide password"; paste and password managers allowed; `autocomplete="current-password"` / `"new-password"`. |
| **Select** | native `<select>`; sm/md | default, focus, invalid, disabled | Native picker is the one picker model for short option sets (filters, presets, expiry, theme in forms). Styled with border-control and chevron. Custom listbox only for command palette and multi-select pickers. |
| **Checkbox / Radio** | native inputs; 20 px box; group with `fieldset`/`legend` | default, hover, checked, indeterminate (select-all), focus, invalid, disabled | Wrapping label gives ≥44 px coarse target; ≥8 px between choices. |
| **Switch** | not used for forms | — | Forms use checkboxes labelled as state ("Reject invalid requests"); immediate toggles use buttons with `aria-pressed`. No decorative switches. |
| **CopyButton / CopyableValue** | icon-only (aria-label "Copy ingress URL"); inline value + button | idle, copied (check + "Copied", 2 s, polite status), failed ("Press Ctrl/Cmd+C", selects text) | `navigator.clipboard.writeText` on user gesture; fallback selects the value; inline confirmation, not toast. Never truncates without copy; full value wraps or scrolls. |
| **SecretField** | inbound/outbound; one-time reveal panel | no secret; secret set (`whsec_••••••••1f9a`); generating/rotating; error | Never prefilled or returned again. Actions: Generate / Rotate / Remove (confirmed). One-time panel shows value with show/hide + copy + warning "Copy this signing secret now. It won't be shown again." Closing clears it from state. |
| **StatusChip / Badge** | tone: success, warning, danger, info, neutral; method badge | static; optional live dot (static, not blinking) | 22 px (24 coarse), radius 4, 12 px/500, icon 14 px + text. Never color-only. No clickable chips (filters are selects/buttons, removable filter chips include a 24 px remove button with accessible name). |
| **Alert (inline)** | info, success, warning, danger, offline | static; dismissible optional | Icon + title (optional) + text + action. `role="status"` for confirmations/offline; `role="alert"` only for urgent form/server failure. Errors always inline, never toast-only. |
| **EmptyState** | section-level; page-level (404/offline); first-use; no-results | static | 32 px icon, 18 px title, one or two sentences, primary + secondary action or hint. First-use vs no-results always distinguished (no-results includes the query and "Clear filters"). |
| **Skeleton** | rows, panel, chart, inspector | loading | Geometry matches loaded content; `aria-hidden="true"`; region carries `aria-busy="true"` + visually hidden "Loading…". Appears only after ~300 ms; disappears without layout shift. |
| **Spinner** | 16/20 px | busy | Only inside buttons without geometry (or inline status) where skeleton does not fit; reduced motion turns it static with text. |
| **Dialog** | sm 400 / md 560 / lg 720; `role="dialog"`/`alertdialog` | opening, open, busy, error, closed | Native `<dialog>.showModal()`; labelled by title, described by optional text; initial focus on heading/first field (destructive confirms: Cancel); focus trapped by native modal + JS fallback; Escape closes; backdrop click cancels only when not busy; focus restored to opener. On compact becomes bottom sheet/full-height sheet. z-top-layer. |
| **ConfirmDialog / TypedConfirm** | standard; typed (destructive actions) | idle, mismatch, busy, error | Names exact target + consequence; explicit verb button ("Delete endpoint", not "OK"). Typed gate enables only on exact target match, resets on open/target change. Busy: block backdrop dismissal, keep Escape path (request aborts after 15 s or on close; page shows continuing status/error), never an unbounded trap. |
| **Sheet** | mobile bottom sheet; scrollable body + sticky footer | same as Dialog | `max-height: 88dvh`, safe-area padding, labelled, focus-managed, Escape/close, drag handle decorative. Used for More nav, mobile create/replay/filter sheets. |
| **Menu / Popover / Tooltip** | overflow menu; account menu; menu inside popover | closed, open, focus | `aria-haspopup`/`aria-expanded`, APG menu keys (↑/↓/Home/End/Escape/Enter, optional typeahead), focus returns to trigger; viewport-aware; tooltips hover+focus, 400 ms delay, Escape dismisses, never sole info path. |
| **PageTabs (links)** | endpoint tabs, settings sub-nav | current page | `<nav>` with links + `aria-current="page"`; horizontal scroll strip on mobile keeping active tab scrolled into view. |
| **TabList (in-panel)** | inspector tabs (Body, Headers, Query, Fan-out); "Show as table" toggle | selected, focus | APG tabs: `tablist`/`tab`/`tabpanel`, ←/→/Home/End, `aria-controls`/`aria-labelledby`; only active panel in DOM (or hidden). |
| **DataTable** | deliveries, dead letters, events (split), routes, API keys, destinations; selectable variant | loading, loaded, empty, no-results, error, partial-refresh, selected rows | Real `<table>` ≥768 px in `.scroll-hidden` scroller with sticky header; `<caption class="sr-only">`; `scope="col"`; selection checkboxes with row-specific labels (`Select event evt_… POST /stripe`); header checkbox supports indeterminate. Sortable only where implemented (`aria-sort`); MVP tables are explicitly ordered (newest first / name). Below 768 px, render semantic card list (`<ul>` of `<li>` with primary link + separate actions, labels in DOM). |
| **FilterBar / SearchField** | inline desktop; mobile "Filters (n)" sheet | idle, loading (pending refresh keeps rows), active filters | Labelled search input (`type="search"`, clear button), native selects; active count; "Clear filters"; URL-synced; debounce 250 ms; result range in polite status ("Showing 1–50 of 1,284 events"), never per-row chatter. Mobile: search always visible; filters in a bottom sheet with Apply/Clear. |
| **BulkActionBar** | events replay; dead letters retry/delete | hidden, visible, busy | Appears inline beneath toolbar (desktop) or fixed above the tab bar with safe-area (compact): "3 selected", actions, "Clear". Selection count announced politely; clears on filter/route change with announcement. |
| **LiveControl** | Removed | reconnecting, offline | No live/pause button, no "updated" clock, no polling. The console tails SSE continuously; new rows flash without shifting the viewport. Only a warning chip appears while reconnecting or offline. |
| **PayloadViewer** | pretty JSON, raw text, hex preview; compact (attempt) / full (inspector) | idle, empty, invalid JSON, binary, truncated, copied | Toolbar: view segmented control (Pretty/Raw/Hex as applicable), Wrap toggle, Copy, Download. Scrollable well (sunken, radius 8, mono 13 px, max-height 60dvh or pane fill), labelled focusable region. Never renders HTML. See §7.3. |
| **KeyValueTable** | headers, query, response headers | idle, many duplicates, long values, empty | Semantic `<table>`/`<dl>` with mono name/value; duplicate keys preserved in order; values wrap `anywhere`; per-row and "Copy all". Empty: "No query parameters." |
| **JsonCode** | pretty JSON tokens | idle, truncated, invalid | Renders token spans as Svelte text nodes from a tokenizer; never HTML strings; 2-space indent; no eval. |
| **CodeBlock** | curl snippet, signing example | idle, copied | Mono 13 px, sunny well, wrap toggle; copy button. |
| **Timeline (attempts)** | delivery detail | scheduled future, selected, completed, error | Ordered list `<ol>`; items are buttons (desktop) or accordion triggers (compact); future attempt is a non-interactive list item or informational card; selected attempt reflected in detail panel. |
| **Charts** | ReceivedBars (single series); OutcomeBars (stacked: delivered, retrying, dead) | loading skeleton geometry, empty ("No events in the last 24 hours."), error, stale, table alternative | See §3.5. Pure SVG/CSS; summary sentence; "Show as table" toggles real `<table>`; bars have accessible names/values; no hover-only data. |
| **Toast** | info/success (never errors) | enter, visible, paused (hover/focus), dismissed | Bottom-end desktop; stacked above tab bar on mobile; max 3; polite `role="status"`; 4 s auto-dismiss paused on hover/focus; supplementary only. Copy buttons use inline "Copied" rather than toasts. |
| **CommandPalette** | dialog combobox/listbox | closed, open-empty, query, loading, no-results | See §6.3. Mobile top-bar button and a labelled "Jump to…" row in More sheet. |
| **ConnectionBanner / OfflineBanner** | offline; update waiting; session expired | hidden, visible | Full-width slim strip (36 px) at the top of the shell content (offline/insecure) or sidebar footer/Settings (update). Copy + action ("Retry", "Reload"). `role="status"`; reserve no private data in cached form. |
| **ThemeControl** | radio group System/Light/Dark | selected | In account popover, More sheet, Settings → Appearance. Applies immediately, persists `posthook:theme`, swaps `<meta name="theme-color">`. |
| **Kbd** | single key, combo | static | 20 px, radius 2, border hairline-strong, sunken bg, mono 12 px; hidden on coarse pointers where irrelevant. |
| **InlineStatus** | text + icon; busy | idle, busy, success, error | Lives next to the action it reports ("Saved." beside Save; "Attempt 3 started." beside Retry now). |

### 7.2 Destructive and secret flows

| Flow | Trigger | Confirmation | Copy requirements |
| --- | --- | --- | --- |
| Delete endpoint | Endpoint header → Delete | Confirm dialog (`alertdialog`) | Names endpoint, route count, event count, delivery count; deleting also removes routes, events, deliveries and attempts; ingress URL stops working immediately. |
| Delete route | Route editor / routes list | Standard confirm | Names route; existing deliveries/logs stay. |
| Delete destination | Destination edit danger zone | Standard confirm | Names destination and affected routes; routes left with no destination are disabled. |
| Rotate inbound secret | Endpoint → Settings → Request verification | Standard confirm + one-time reveal | Previous secret valid for grace window (or "immediately invalid" if grace 0); show new secret once. |
| Remove signing secret | Endpoint settings / destination form | Standard confirm | Inbound: invalid requests become Invalid signature (or accepted if rejecting is off). Outbound: deliveries become unsigned. |
| Stop retries | Delivery detail | Standard confirm | Moves to dead letters; in-flight attempt can't be recalled. |
| Delete dead letters | Dead letters bulk bar / row | Standard confirm (count) | Payloads and attempt logs removed permanently. |
| Revoke API key | API keys row | Standard confirm | Requests with the key fail immediately; the key is removed from the list (no revoked-keys list in MVP). Expired keys stay listed with an "Expired" chip until revoked. |
| Send again (delivered) | Delivery detail | Standard confirm | Destination may process the payload twice. |

All confirms: explicit verb button (danger solid), Cancel focused initially for destructive dialogs, Escape closes, focus returns to opener, no `window.confirm`/`alert`.

### 7.3 Payload and JSON viewing (security-critical)

- **Detection:** `Content-Type` + byte sniffing: JSON (`application/json`, `+json`, valid UTF-8 starting with `{`/`[`), text (UTF-8 text/* or valid text), binary (otherwise). Empty body shows "No body (0 bytes)." with Copy disabled and Download available? (0 bytes: download disabled).
- **JSON pretty:** `JSON.parse` the raw text (never eval); render `JSON.stringify(value, null, 2)` as a token stream (key, string, number, boolean/null, punctuation) in escaped text nodes. Invalid JSON falls back to **Raw** with the inline note "Body isn't valid JSON — showing raw text." and Pretty disabled.
- **Raw:** exact UTF-8 text, invalid bytes replaced with `U+FFFD`; line breaks preserved; control characters shown as visible escapes (`\r`, `\n`, `\t`, `\u0000` style glyphs) inside header values; never rendered as HTML.
- **Hex:** 16 bytes per row with offset column, for binary bodies (first 4 KiB) + note "Binary body (128 KiB) — showing the first 4 KiB as hex." + Download.
- **Limits:** Pretty and Raw render at most 256 KiB; larger bodies show the first 256 KiB with a notice "Payload is 1.2 MiB — showing the first 256 KiB. Download the event for the full body." The Copy button copies the full original body from a lazy fetch if beyond the loaded preview; Download always returns the full stored body.
- **Wrapping:** Wrap toggle default on (prevents horizontal panning at 320 px); off switches to a horizontal scroller inside the well. Body well `tabindex="0"` with `aria-label="Request body"` when scrollable.
- **Untrusted content:** no HTML preview, no rendered SVG/XML, no iframe, no syntax "live" links, no linkified URLs inside payloads. Copy/download only from explicit user actions with sanitized filenames (`event-evt_9f2k7m1q4x.json`, `body-evt_9f2k7m1q4x.txt`).

### 7.4 Loading, empty, error, offline, unauthorized

| State | Pattern | Example |
| --- | --- | --- |
| First load | Shell + geometry-matched skeletons (table rows 40 px, panel blocks, chart bars); `aria-busy` on region + visually hidden "Loading…"; appears after ~300 ms. | Events list skeleton: 8 rows with columns time / method / path / signature / routes. |
| Refresh / live | Keep existing rows; subtle top hairline progress only if > 1 s; never blank content; reconnect refetches active query and dedupes by ID. | SSE prepends and flashes new rows; no polling or manual pause. |
| Empty (first use) | Explain the object + primary action (+ secondary docs/snippet). Inline in the section, not a giant card. | "No events yet. Send a request to this endpoint and it will appear here." [Send test event] [Copy URL] |
| Empty (no results) | Name the active query/filters + "Clear filters". | "No events match these filters." |
| Error (section) | Inline Alert above the table, existing rows stay if any; Retry button; safe message + request ID copyable? show request ID small mono for support ("Request ID req_…" copy). | "Couldn't load events. The server didn't respond. Try again." |
| Error (page) | Centered inline EmptyState/ErrorState inside shell; never raw exceptions. | "The server couldn't load this. Try again. If it keeps failing, check the PostHook server logs." |
| Offline | Banner at top of shell; controls that need the network are disabled with reason "Connect to make changes" (visible, not tooltip-only); SSE shows "Reconnecting…"; Retry action; on reconnect banner clears, status announced once, data refreshes. | "You're offline. Events won't update and changes can't be saved." |
| Not found | Entity vs route 404 with path forward. | "Endpoint not found. It may have been deleted." [Back to endpoints] |
| Unauthorized / expired | API 401 → redirect `/login?next=<relative>&expired=1`; login shows inline info alert "Your session ended. Sign in again to continue." Client preserves no unsaved secret; dirty forms warn before redirect when expiry is detected early. | |
| Permission denied (403) | Inline alert, no retry button. | "You don't have access to that." |
| Success | Inline status near action (check + text), 4 s polite; no celebratory modals. | "Saved." · "Attempt 3 started." · "Replay queued: 5 new deliveries." |
| Destructive | Confirm dialog per §7.2; busy state; on failure inline error inside dialog with Retry; on success dialog closes, list updates, focus returns to logical next element (e.g., list heading if row removed). | |

---

## 8. Screen contracts

| Route | Job | Layout (compact → expanded) | Primary action | Key states |
| --- | --- | --- | --- | --- |
| `/setup` | Create the single owner account. | Centered column 400–440 px, mark above, single form. | Create account | Setup closed (→ login), short password, rate limited, busy. |
| `/login` | Sign in; recover from expired session. | Centered column; mark + "Sign in to your PostHook instance."; theme control in footer. | Sign in | Invalid credentials, rate limited, expired notice, offline, redirect to safe `next`. |
| `/` Overview | Answer "what's happening now and what needs attention?" without fake metrics. | Compact stack: signal strip → attention → live events → received chart → outcomes chart → next retries → busiest endpoints. Expanded: signal strip full-width, 7/5 split (live events left; charts/retries/top endpoints right). | New endpoint (or contextual) | Zero endpoints → onboarding; zero events; slow pending; SSE reconnecting; partial aggregate errors stay in their panel. |
| `/` Onboarding | First-run: create first endpoint and see the first event arrive. | Single column 640 px: "Receive your first event." → 3 numbered steps revealed in place. | Create endpoint → Copy URL / Send test event | Sending, waiting, received, error; skip link to endpoint. |
| `/endpoints` | Find and manage endpoints. | Stacked rows (not cards): name, slug, status chip, ingress host, 24h events, last event, overflow menu. Search when > 8. | New endpoint (opens dialog → one-time URL/secret panel) | Empty, filtered empty, loading, error, paused rows. |
| `/endpoints/:id` | Watch and inspect events for one endpoint. | Compact: header + tabs + filters (search, event type, method, signature, time range) + event list, URL-synced; selecting event → `/events/:eventId`. Expanded ≥1200: split list/inspector with `?event=`. | Replay (in inspector); New route when no routes; Send test event in empty state. | Reconnecting, filters, selection/bulk bar, split pane, paused endpoint alert, no routes hint, rotate-URL confirm, unsaved-route discard guard. |
| `/events/:eventId` | Read one request completely and act on it. | Single column max 1100 px; header + summary strip + tabs (Body/Headers/Query/Fan-out). | Replay | Loading, not found/expired, invalid JSON, binary, truncated, no routes to replay, replay dialog/status. |
| `/endpoints/:id/routes` | See and manage the endpoint's routes. | Stacked rows with name, filter summary, destination chips, status, last delivery; overflow menu. | New route | Empty (teaching), error, disabled routes. |
| `/endpoints/:id/routes/new` & `/:routeId` | Define filter, transform, destination fan-out. | Single column form 640–720 px with sticky footer actions on mobile. | Save route | Dirty guard, validation, live match preview (count/examples), no destinations, delete confirm, destination picker inline create link. |
| `/endpoints/:id` | Watch/inspect/edit endpoint events and routes. | Header actions: Send test event, Edit, Pause, Delete; tabs: Events, Routes; edit dialog covers name, verification, replay tolerance. | New route / Edit / Delete | Dirty, secret states, rotation confirm + one-time reveal, paused, delete confirm. |
| `/destinations` / `new` / `:id` | Manage reusable outbound targets. | List rows: name, URL, signed chip, routes count, 24h health; form page 640 px. | Save destination / Add destination | Empty, URL validation, secret states, http disabled warning, extra headers repeatable rows, test request inline result, delete confirm. |
| `/deliveries` | See every delivery and the live queue. | Desktop table; compact cards; filter bar; result count; load more. | Row → detail | Empty, filtered empty, live updates, status chips, retrying countdown, error. |
| `/deliveries/:id` | Diagnose one delivery's attempts and recover it. | Summary `<dl>` + actions; ≥1024 two-pane (timeline left, attempt detail right); compact accordion. | Retry now / Send again | Attempting, retrying, dead, delivered, event expired, destination deleted, stop/retry/send-again confirms, retry busy/error. |
| `/dead-letters` | Retry or remove permanently failed deliveries. | Same table/cards as deliveries locked to `dead`, with checkboxes, bulk bar, retention note. | Retry selected | Empty, bulk retry confirm/result/partial error, delete confirm, retention copy. |
| `/api-keys` | Issue and revoke machine credentials. | Table/cards: name, key prefix, scopes, created, last used, expires, menu. | Create API key | Empty, create dialog, one-time reveal, revoke confirm, expired key display. |
| `/audit` | Review operator actions recorded by the server. | Filter bar (action, actor, time range) + newest-first table/cards with resource links and cursor load-more. | (read-only) | Empty, filtered empty, loading, error, refresh on config SSE, metadata details. |
| `/settings` | Configure the instance. | Secondary nav (desktop) / horizontal anchor chips (mobile); sections: Instance, Retention & limits, Delivery & retries, Signing, Appearance, About. | Save per section | Dirty per section, validation, inline saved, leave guard, update ready, install guidance. |
| `*` / `+error` | Recover from missing routes or render/load failures. | Centered in shell (or bare for auth). | Go to Overview | 404, 403, 500, offline. |

### 8.1 Overview signals — definitions

- **Signal strip** (`<dl>`, hairline-divided cells, not tiles): `Received · 24h` (count), `Delivered · 24h` (rate = delivered ÷ (delivered + dead) with raw counts beneath), `Dead · 24h` (count, danger text only when > 0), `Queue now` (count + oldest queued age). Definitions available via a "How these are counted" disclosure in the panel footer, not tooltips.
- **Needs attention** (only when non-empty; each row has icon + text + link): dead letters count; destinations with ≥3 consecutive failed deliveries; paused endpoints; queue delay over 60 s. Hidden when all clear, with a single line in the signal strip region: "No dead letters or failing destinations."
- **Live events** (left): last 12 events across endpoints reusing the event row pattern; live control; "View all endpoints" link; event row opens `/events/:id`.
- **Charts** (right): "Events received · last 24 h" (hourly bars, accent) and "Delivery outcomes · last 24 h" (stacked delivered/retrying/dead). Each has summary sentence + "Show as table". Empty range: "No events in the last 24 hours." Partial error stays in its panel with Retry.
- **Next retries**: up to 5 retrying deliveries ordered by next attempt time (destination name, event method/path link, absolute time + relative). Empty: "No retries scheduled."
- **Busiest endpoints · 24 h**: up to 5 by received count (name link, events, dead, last event). Empty hidden.
- Aggregates refresh on SSE terminal delivery events (debounced) and every 30 s while visible; preserve values during refresh.

### 8.2 Event inspector — summary strip and tabs

- Header: method badge + path (mono, wraps) → H1? The route H1 is the path line ("POST /stripe/webhook") or "Event evt_…"? Use H1 "Event" visually hidden? Better: H1 = `POST /stripe/webhook` styled 22 px with method badge inline; meta row: event ID (copy), received time with zone, endpoint link, body size, content type. In split pane, H1 is the endpoint page title and the inspector uses an H2 with the same content. Prev/next buttons ("Newer event" / "Older event") in header when context exists.
- Summary strip: signature chip (Verified / Invalid signature / Unverified) with scheme name; fan-out summary ("3 routes · 4 deliveries: 3 delivered, 1 dead") linking to Fan-out tab; body size.
- **Body** (default tab): viewer toolbar (Pretty / Raw [/ Hex], Wrap, Copy, Download) + note line for fallback/truncation. Empty/invalid states per §7.3.
- **Headers**: count badge; key/value table; Copy all; empty "No headers captured." (there are always some, so rarely empty).
- **Query**: key/value table preserving duplicates; empty "No query parameters."
- **Fan-out**: for the event's deliveries at receive time: route name, destination name + host, status chip, attempts, duration of last attempt, link "Open delivery". If no routes matched: "No routes matched this event when it arrived." plus "Replay uses current routes — add one on the Routes tab." (link). Footer note: "Replay sends this event again using the routes enabled now."
- **Replay dialog:** enabled-route preview for the event: "2 routes · 3 destinations" with destination names; confirm "Replay event" / "Replay 3 events" (bulk); busy; success inline status "Replay queued: 3 new deliveries."; zero matches variant explains and links to Routes. Errors stay inline in the dialog.

### 8.3 Route editor

Sections: **Name** (input, 60 chars) · **Which events?** (Match all/any radio + condition rows [Field select: Method, Path, Header, Query parameter, JSON body field] [Key input when needed] [Operator select: equals, does not equal, contains, starts with, exists, does not exist] [Value input] [Remove icon button]; "Add condition"; helper: "With no conditions, every event matches."; Test filter panel: "Matches 143 of the last 1,000 events." + up to 3 matching method/path/time examples; debounced 400 ms; states: none, error) · **What to send?** (radio cards: "Original body" — forwards raw body and Content-Type; "JSON envelope" — includes id, endpoint, received_at, method, path, and body; checkboxes to include headers and query; note: "Deliveries are always POST and carry X-Posthook-* headers.") · **Where to send it?** (checkbox list of destinations with name + host + signed/unsigned chip; "New destination" inline link opens destination sheet returning with it selected; validation if empty while enabled) · Enabled checkbox ("Route is enabled") · Footer: Cancel / Save route (sticky on mobile). Delete route in overflow on edit (confirm). Unsaved-changes guard on navigation/close.

### 8.4 Delivery detail

- Header: breadcrumbs; H1 `{destination name}` + status chip; sub "Event `POST /path` · {event short id}"; actions: Retry now / Send again / Stop retries (per status rules) + overflow (Copy delivery ID, Open event, Open route, Open destination).
- Summary `<dl>`: Delivery ID, Status detail ("Retrying — attempt 2 of 5 failed"), Endpoint link, Route link, Destination link + URL (text), Created, Next retry (or "—"), Last response (`503` or "Timed out after 10s").
- Attempt timeline: Attempt 1…n (oldest→newest) with status code/error, start time, duration; future scheduled item "Attempt 3 scheduled · at 14:33:08 (in 42s)". Selected item is `aria-current="true"`. Auto-select latest completed attempt (or scheduled item when waiting); manual selection sticks until another arrives.
- Attempt detail: Request (method + URL, headers incl. signing headers, body viewer compact with note "As sent after transform") and Response (status line, duration, headers, body viewer compact up to 64 KiB + note, or transport error card with reason, e.g. "Connection refused", "DNS lookup failed", "TLS handshake failed", "Timed out after 10 s", "Redirect not followed (301 → …)"). Copy request/response body; download attempt JSON.
- Expired event: retry/send-again disabled with inline hint "The event payload was deleted by retention on {date}. Attempt logs are still shown." Destination deleted: retry disabled with "This destination was deleted." Route disabled: retry still allowed? Manual retry of an existing delivery is allowed regardless of route state; replay depends on enabled routes.

---

## 9. UX copy

**Tone:** sentence case; concrete verbs; numbers with units; calm in errors; explicit in destructive flows. Every error names what happened and the next step. No "Something went wrong", no exclamation marks, no blame, no dead ends.

### 9.1 Vocabulary table

| Use | Not |
| --- | --- |
| Endpoint, ingress URL | inbox, source, hook, webhook URL (in UI) |
| Event, request | hit, payload (when meaning the event), call |
| Route, destination | forwarder, target, sink, rule (as a noun for the whole route) |
| Delivery, attempt | job, task, try (as a noun) |
| Dead letter, Retrying, Delivered | failed permanently, errored, success (as a state name) |
| Replay, Retry now, Send again, Stop retries | resend (ambiguous), re-run |
| Signing secret, request verification, delivery signing | token (for signing secrets), HMAC key |
| API key, Revoke | token (for API keys), delete key |
| Pause / Resume (endpoint); Enabled (route) | disable/enable interchangeably |

### 9.2 Key microcopy

**Auth**

- `/setup` title: "Create your account"; errors: "Passwords need at least 12 characters." · "Usernames use 3–32 lowercase letters, numbers, dots, dashes, or underscores." · "Setup is already complete. Sign in instead."
- `/login`: title "Sign in to your PostHook instance."; button "Sign in"; errors: "That username and password don't match." · "Too many sign-in attempts. Try again in 60 seconds." · expired alert "Your session ended. Sign in again to continue."; footer: "Forgot password? Run `posthook reset-password` on the server."

**Onboarding**

- H1 "Receive your first event."; intro "Create an endpoint, then send it a request. It will show up here."
- Steps: "1 Create an endpoint" → "2 Send a request" → "3 See it arrive".
- After creation: "Your endpoint is live." · URL label "Ingress URL" · test button "Send test event" (busy "Sending…"; success "Test event sent."; error "Couldn't send the test event. Check that the server is running and try again.") · waiting "Waiting for the first request…" · arrival "First event received." [Open event] [Add a route] · skip "Continue to endpoint".

**Empty states**

- Endpoints: "No endpoints yet" / "An endpoint gives you a URL that accepts any HTTP request." [Create endpoint]
- Events: "No events yet" / "Send a request to this endpoint and it will appear here." [Send test event] [Copy URL]; paused variant "This endpoint is paused. Requests get a 503 and aren't stored." [Resume endpoint]; filtered "No events match these filters." [Clear filters]
- Routes: "No routes yet" / "Routes send matching events to destinations. Events are still stored without one." [Create route]
- Destinations: "No destinations yet" / "A destination is an HTTPS URL where PostHook sends matching events." [Add destination]
- Deliveries: "No deliveries yet" / "Deliveries appear once an event matches an enabled route."; filtered "No deliveries match these filters." [Clear filters]
- Dead letters: "No dead letters" / "Deliveries that fail permanently or run out of retries end up here so you can inspect and retry them."
- API keys: "No API keys yet" / "API keys let scripts and agents use the management API. Ingress URLs don't need a key." [Create API key]
- Overview (events exist, none in 24h): "No events in the last 24 hours."

**Actions and confirmations**

- Create endpoint dialog: title "New endpoint"; fields Name, Ingress URL (hint "Anyone with this URL can send events unless request verification rejects them."; button "New URL"); select "Request verification" (None / PostHook (HMAC-SHA256) / GitHub / Stripe; hint "A signing secret is generated and shown once after creation." for non-None). Success panel: "Endpoint created" / "Copy this signing secret now. It won't be shown again." [Copy URL] [Copy secret] [Done].
- Endpoint delete (`alertdialog`): title "Delete endpoint “Stripe production”?" body "This deletes the endpoint, its 2 routes, 12,480 events, and 9,301 deliveries. The ingress URL stops working immediately. This can't be undone." label "Type stripe-production to confirm" buttons "Cancel" / "Delete endpoint".
- Rotate inbound secret: "Rotate signing secret? The current secret keeps working for 60 minutes so senders can switch. After that, requests signed with it are rejected." button "Rotate secret". If grace is 0: "The current secret stops working immediately." Reveal: "New signing secret" / "Copy this signing secret now. It won't be shown again."
- Remove secret: "Remove signing secret? Requests will no longer be verified. They'll be stored as Unverified." (If rejecting invalid is on, also: "Requests are still rejected until you turn off Reject invalid requests." — and the UI turns off that toggle with the removal in one confirmed action.)
- Replay single: "Replay this event?" body "PostHook will queue new deliveries using the 2 enabled routes that match it now: Stripe → Billing API (1), Stripe → Audit log (1)." / zero routes: "No enabled routes match this event. Add a route to send it to a destination." [Go to routes]. button "Replay event" (busy "Replaying…"; result "Replay queued: 3 new deliveries.").
- Replay bulk: "Replay 3 events?" body "PostHook will queue new deliveries for each event using the routes enabled now. Original deliveries aren't changed." button "Replay 3 events". Result "Replay queued: 5 new deliveries for 3 events." Partial error: "2 events replayed. 1 event has no matching route."
- Stop retries: "Stop retrying this delivery? It moves to dead letters and PostHook won't try again automatically. An attempt already in flight can't be recalled." button "Stop retries".
- Send again: "Send this delivery again? PostHook will send the same payload to {host} now. The destination may process it twice." button "Send again".
- Dead-letter bulk retry: "Retry 3 deliveries? PostHook will try each destination again now: Billing API (2), Audit log (1)." button "Retry 3 deliveries"; result "3 deliveries queued for retry."
- Dead-letter delete: "Delete 3 dead letters? Their payloads and attempt logs are removed permanently. This can't be undone." button "Delete 3 dead letters".
- Destination delete: "Delete destination “Billing API”? It's used by 2 routes: Stripe production, Billing retries. Those routes lose this destination, and any left with none are turned off." button "Delete destination".
- API key create: "Create API key"; fields Name, Scopes (presets Read-only / Operator / Admin + checkboxes with descriptions), Expires (30 days / 90 days / 1 year / Never). Reveal: "Copy your API key now. It won't be shown again." [Copy key] [Done]. Revoke: "Revoke “CI deploy”? Requests using this key start failing immediately." button "Revoke key".
- Route validation: "Add at least one destination, or turn this route off." · "Condition 2 needs a value." · "Enter a JSON body field path, like `pull_request.action`." · "Enter a header name, like `X-GitHub-Event`." · Filter preview: "Matches 143 of the last 1,000 events." / "Matches none of the last 1,000 events." / "No events yet to test against."

**Errors, offline, limits**

- Network/section: "Couldn't load events. The server didn't respond. Try again." [Try again] · Save: "Couldn't save. Check your connection and try again. Your changes are still here." · Action: "Couldn't start a retry. Check your connection and try again."
- Session: "Your session ended. Sign in again to continue."
- Offline banner: "You're offline. Events won't update and changes can't be saved." [Retry]
- Offline page: "PostHook is offline" / "This page is stored on your device. Events, deliveries, and settings need a connection to your PostHook server." [Try again]
- 404: "Page not found" / "That page doesn't exist, or it was moved." [Go to Overview]
- Entity missing: "Endpoint not found. It may have been deleted." [Back to endpoints] · "Delivery not found. It may have been deleted." [Back to deliveries] · "Event not found or expired." [Back to endpoint]
- 500: "The server couldn't load this." / "Try again. If it keeps failing, check the PostHook server log." [Try again]
- Payload notes: "Body isn't valid JSON — showing raw text." · "Payload is 1.2 MiB — showing the first 256 KiB. Download the event for the full body." · "Binary body (128 KiB) — showing the first 4 KiB as hex." · "No body (0 bytes)."
- Delivery errors: "Connection refused" · "DNS lookup failed" · "TLS handshake failed" · "Timed out after 10 s" · "Redirect not followed (301)" · "400 Bad Request — not retried" · "Event expired — retry unavailable".
- Settings hints: Base URL "Used in ingress URLs and snippets. Changing it doesn't move your server." · Reject invalid "Requests with a missing or invalid signature get 401 and aren't stored." · Rotation grace "The previous secret stays valid for this long after rotation. Set 0 to disable." · Require secrets "New destinations must have a signing secret. Existing unsigned destinations keep working." · Allow http "Deliveries may target plain http:// URLs on private networks. Use only for local services."
- Live updates: no Live/Pause button or updated clock; warning chip "Reconnecting…" / "Offline", announced politely; status text returns to quiet when connected.
- Unsaved changes: "Leave without saving?" / "Your changes to Request verification weren't saved." [Stay] [Leave page]

---

## 10. Scenario, accessibility, and verification

### 10.1 Scenario parameters

| Parameter | Choice |
| --- | --- |
| Primary scenario | Operator console / monitoring + settings & security + auth/onboarding + data-viz (Overview) |
| Modifiers | Live/real-time/streaming; secrets/auth/security; low connectivity/offline honest limits; large lists (cursor pagination); mobile-native PWA shell + desktop |
| Mode | Operate |
| Job frequency | Daily/hourly for developer/homelab; bursty triage; scripts/agents use API |
| Devices/input | Desktop pointer + keyboard (primary), phone touch (Safari/Chrome + installed PWA), tablet, keyboard-only, screen-reader |
| Network | Fast LAN / local network, occasional slow/mobile; SSE live data requires connection |
| Density | Fixed compact-operate (40 px rows, 32/40 px controls) → comfortable on coarse pointer (48 px rows, 44+ targets, 16 px inputs) |
| Offline / PWA | Tier 1 shell only; no offline data, no outbox; `/offline.html` fallback |
| Security sensitivity | High: secrets, auth, untrusted payloads, capability ingress URLs, admin actions |
| Locales | English only in MVP; logical CSS properties, `lang="en"`, 30–50% expansion tolerance, local/UTC timestamps |
| Concurrency | Single owner; one browser session typical; SSE updates idempotent by ID |

### 10.2 Accessibility contract (WCAG 2.2 AA)

- **Structure:** `lang="en"`, `dir="ltr"`, one visible `<main>`, labelled `<nav>` landmarks (sidebar/rail/tab bar labelled "Primary"), one H1 per route, logical heading order, `aria-current="page"` on active nav, skip link first, per-route `document.title`, route-change focus to main/H1 once.
- **Keyboard:** every action reachable; logical DOM order; visible 2 px focus ring (≥3:1, actually ≥12.8:1); no traps; Escape closes dialogs/menus/popovers/sheets; focus restored to opener; focus never hidden under sticky bars (`scroll-padding`); list shortcuts scoped and disableable; dialogs with busy operations keep Escape + bounded 15 s abort.
- **Forms:** persistent labels; constraints before errors; validate on blur/submit; error summary/alert + first invalid focus; `aria-describedby`/`aria-invalid`; values preserved; labels/autocomplete for username/password; no paste blocking; 16 px inputs at coarse pointer computed (root 16 px).
- **Targets:** ≥44×44 px effective on coarse pointers, ≥24×24 px AA floor with spacing on fine pointers; 8 px between adjacent targets.
- **Color/contrast:** tokens above meet 4.5:1 text and 3:1 non-text/focus; status never color-only; `::selection`; forced-colors block with system colors, borders, and patterns; `prefers-reduced-transparency` opaque fallback (no translucency used).
- **Motion/time:** reduced-motion global block; live tail prepends rows with a brief flash and no layout shift; charts static; countdown text not in live region; toasts pause on hover/focus and are never sole error channel.
- **Zoom/reflow:** 320 px no horizontal page scroll; 200% zoom and 400% text-only zoom reflow; text spacing overrides; code/tables own scroll; sticky chrome doesn't hide focus.
- **Screen-reader semantics:** native elements first; APG patterns for tabs, menus, dialogs, combobox palette; tables with captions/scopes; mobile cards keep labels in DOM; `aria-live` only for meaningful status (save, copy, replay result, selection count), never per-event/per-tick chatter; skeletons `aria-hidden` + region busy; inline errors in DOM (not hidden on mobile).

### 10.3 Verification matrix

- **Viewports:** 320×568, 390×844, 768×1024, 1024×768, 1440×900 (plus 1280×800 split-pane check). **Themes:** light, dark, system pre-paint, OS change while open. **Zoom:** 200% text zoom/reflow. **Input:** keyboard-only, coarse emulation, fine pointer. **Preferences:** reduced motion, forced colors. **Engines:** Chromium + WebKit (Playwright); Firefox best-effort. Physical iPhone/Android and screen readers (VoiceOver/TalkBack/NVDA) are separate manual checks and must be reported as untested if not performed.
- **States per route:** default, loading, refresh, empty, no-results, error, offline, unauth/expired, success, destructive dialogs, busy, content extremes (long names/URLs/headers, 1 MiB payload, 10k rows, 0/1/50 items).
- **Static/unit gates:**
  - `svelte-check`, ESLint/Prettier, Vitest, `npm run build`.
  - Token test: parse Appendix A tokens; fail on light/dark semantic key mismatch; fail on any measured pair below floor; fail on raw hex/`--raw-` usage in `src/lib/components`/`src/routes`; fail on `{@html}` / `innerHTML` / `eval` in `src/`.
  - Automated static UI checks for token-policy consistency and PWA shell requirements.
- **Playwright suites** (against a disposable Blood instance with synthetic fixtures; never production data):
  1. Auth: first-run sign-up, closed setup, login errors, rate limit copy, session expiry redirect + safe `next`, logout.
  2. Onboarding → first endpoint → copy URL → test event → live arrival → inspector.
  3. Live tail: SSE prepend and flash, scroll anchoring, reconnect (restart server) with resync, no focus loss, no polling requests.
  4. Inspector: pretty/raw/hex, invalid JSON note, >256 KiB truncation, headers duplicates, query, fan-out, prev/next, copy/download; XSS fixtures (`<img src=x onerror=…>`, `<script>`, `javascript:` URLs) render inert.
  5. Routes: filter builder validation, preview counts, transform envelope, multi-destination fan-out, disabled route, delete confirm.
  6. Deliveries: local test sink returning 500→200 shows retrying→delivered; 400 → dead immediately; 3xx not followed; timeout; retry now; stop retries; send again confirm; expired event disables retry.
  7. Dead letters: bulk retry, partial failure, bulk delete typed confirm; retention copy.
  8. Bulk replay from events + per-event replay dialog variants.
  9. API keys: create (scopes/expiry), one-time reveal, secret absent from DOM after close and never in storage, revoke confirm, key fails after revoke.
  10. Settings: each section save/validation/dirty guard; theme switch persists and pre-paints; timestamps local/UTC.
  11. Destructive confirm: names exact endpoint and consequence, reset on reopen, Escape/focus restore, busy timeout path.
  12. Shell/nav: sidebar/rail/tab bar/More sheet, command palette keyboard, scoped list shortcuts and toggle off, skip link, 320 px overflow check on every route, 200% zoom.
  13. PWA: SW registers in production build, `/offline.html` fallback for navigation, `/api/*` never in Cache Storage, update waiting appears and doesn't reload with dirty form, install section visibility.
- **Live checks:** verify security headers on the served HTTPS URL; run browser checks in Chromium and WebKit across the viewports and themes above; axe-core scans on main routes and open dialogs (zero serious/critical).
- **Performance budgets:** LCP ≤ 2.5 s (target < 1 s on LAN), INP ≤ 200 ms, CLS ≤ 0.05 (hard ≤ 0.1); initial route JS ≤ 150 KB gzip; CSS ≤ 40 KB gzip; fonts ≤ 120 KB; zero third-party requests; live list renders ≤ 200 rows; payload viewer caps at 256 KiB; charts pure SVG/CSS; SSE updates batched per animation frame.

---

## 11. PWA and offline (Tier 1 — shell)

**Recommendation:** ship Tier 1 (installable shell + honest offline fallback). Do **not** build Tier 2: cached private events/deliveries on a shared device or queued offline mutations (retry/replay) are security and correctness hazards; every mutation requires a live server acknowledgement.

- **Manifest** (`/manifest.webmanifest`): `name: "PostHook"`, `short_name: "PostHook"`, `description: "Inspect and deliver webhooks from your own server."`, `id: "/"`, `start_url: "/"`, `scope: "/"`, `display: "standalone"`, `background_color: "#0C1012"`, `theme_color: "#12181B"`, icons `192 any`, `512 any`, `512 maskable` (PNG), plus `shortcuts` for Endpoints (`/endpoints`) and Deliveries (`/deliveries`). Linked from `app.html`; `viewport-fit=cover`; `apple-touch-icon` 180 px; runtime `<meta name="theme-color">` swaps `#F1F0EA`/`#0C1012`.
- **Service worker** (`/sw.js`, build-versioned so bytes change each release):
  - Install: precache hashed build assets (`_app/immutable/*`), `/icons/*`, `/manifest.webmanifest`, and `/offline.html`; skip waiting.
  - Activate: delete only `posthook-shell-*` caches older than current; `clients.claim()`.
  - Fetch: ignore non-GET, cross-origin, range requests; **bypass `/api/*`, `/auth/*`, `/login`, `/setup`**; hashed static assets cache-first; navigations network-first with fallback to cached `/offline.html` (never cache navigation responses or HTML); unhashed statics (`/theme.js`, manifest, icons) network-first with cache fallback; `/sw.js` network-only.
  - `offline.html`: self-contained static page with PostHook mark, title "PostHook is offline", explanation, and a "Try again" link to `/` (works without JS; inline `<style>` is allowed by `style-src 'unsafe-inline'`; colors are documented static fallback hexes `#F1F0EA`/`#14191C`/`#BC3A12` with `prefers-color-scheme: dark` pair `#0C1012`/`#E9EEEF`/`#FF9862`; no scripts, no private data, no cached user state).
  - Register only in production builds and secure contexts; first install is not treated as an update.
- **Update flow:** waiting worker sets `updateReady`; show "A new version is ready." + **Reload** in Settings → About, a slim sidebar footer notice (expanded), and the mobile More sheet. Reload posts `SKIP_WAITING` and reloads once on `controllerchange`. Never auto-apply while `busy` (dirty forms, in-flight mutation, open confirmation, or pending replay); the Reload button is disabled with "Finish your current change first." No reload mid-work, ever.
- **Offline UX in-app:** `navigator.onLine === false` or SSE disconnected + failed fetch shows the offline banner; write actions are disabled via `aria-disabled` with visible reason "Connect to make changes" (not tooltip-only); SSE shows "Reconnecting…" with backoff; on regaining connection the banner clears, a single polite status announces "Back online", SSE reconnects, and the active query refetches preserving rows.
- **Install guidance:** Settings → About ("Install app"): Chromium/Android shows the real install button only after `beforeinstallprompt` is captured; iOS Safari shows static steps ("Tap Share, then Add to Home Screen"); hidden when `display-mode: standalone`. No nagging banners.
- **Cache hygiene:** no API responses, SSE, HTML navigations, auth pages, secrets, or user data in Cache Storage; no IndexedDB; `localStorage` holds only UI preferences (`posthook:theme`, `posthook:prefs`).

---

## 12. Security and privacy

### 12.1 Session and auth

- Cookie: `__Host-posthook_session` on HTTPS (name `posthook_session` on localhost HTTP dev) — `HttpOnly; Secure; SameSite=Lax; Path=/` (host-only, no Domain); opaque 256-bit random session ID stored hashed server-side; `Max-Age` idle 7 days, absolute 30 days; rotated on login and password change; server-side invalidation + cleared cookie on POST logout.
- Setup: first-run owner sign-up, rate limited, permanently closed after owner creation (no race allowing a second owner). Login/setup rate limited per identifier with generic errors and honest retry copy.
- Passwords: server-side Argon2id (or scrypt/bcrypt with current parameters), minimum 12 characters, no composition rules, paste/password managers allowed; `posthook reset-password` CLI only; no password in logs/URLs.
- `Cache-Control: no-store` on `/api/*` and HTML; no auth/private HTML in any cache.
- API keys: `phk_<8-char prefix>_<secret>`, secret shown once and stored hashed; prefix + last4 stored for display; scope and expiry enforced server-side on every request; revocation immediate; last-used timestamp updated asynchronously.

### 12.2 CSRF and request authenticity

- Every state-changing `/api/v1/*` request (`POST`, `PUT`, `PATCH`, `DELETE`) requires `Content-Type: application/json` (no simple cross-site form/text bypass), a valid `X-Posthook-CSRF` header matching the session-bound CSRF token (double-submit via readable `__Host-posthook_csrf` cookie; pre-session token issued by `GET /api/v1/session` for login/setup), and same-origin `Origin` / `Sec-Fetch-Site` validation (reject missing/foreign origin on mutations; defense in depth).
- No state changes via GET; logout is POST with CSRF; login/logout protected against login CSRF; CORS closed (same-origin only; no wildcard with credentials); SPA sends `credentials: 'same-origin'` and never stores tokens in JS storage.
- `next` redirect parameter: only relative paths beginning with a single `/` (reject `//`, backslash, scheme, encoded tricks).

### 12.3 CSP and headers (production, served by Blood)

```
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
  img-src 'self' data:; font-src 'self'; connect-src 'self'; media-src 'none'; object-src 'none';
  base-uri 'none'; form-action 'self'; frame-ancestors 'none'; worker-src 'self'; manifest-src 'self'
Strict-Transport-Security: max-age=31536000; includeSubDomains        (HTTPS deployments)
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Resource-Policy: same-origin
X-Frame-Options: DENY                                                   (legacy)
Cache-Control: no-store                                                 (HTML + /api/*)
```

- `script-src 'self'` is strict: no inline scripts, no `eval`/`new Function`, no inline event handlers. Theme pre-paint is an external same-origin `/theme.js` in `<head>` (allowed by `script-src 'self'`).
- `style-src 'unsafe-inline'` is a documented, limited exception for Svelte `style:` directives / dynamic chart geometry; no user-controlled CSS, no remote styles, no `@import`. Revisit with hashes if feasible.
- CSP violations surface in console during Playwright runs; no external report endpoint (no telemetry). HSTS on HTTPS only; no preload by default.

### 12.4 Untrusted input and XSS

- Event paths, methods, headers, query keys/values, bodies, endpoint names/slugs, route names, destination URLs, API key names, usernames, and error details are **untrusted**. Render with Svelte text interpolation only. **No `{@html}` anywhere;** lint + grep gate in CI/tests. No `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function`, string timers, or DOM-built HTML strings.
- JSON pretty-printer and syntax highlighter build typed token arrays and render text nodes — never HTML strings. Header/query values with control characters are escaped visibly. Payloads are never previewed as HTML/SVG/XML; no iframes/blobs on the app origin; no linkifying URLs inside payloads.
- Destination URLs appear as text; if linked at all, only after parsing to `http:`/`https:` with `rel="noopener noreferrer"` and an external-link icon; never `javascript:`, `data:`, or protocol-relative.
- Svelte escapes attribute/text bindings; `href`/`src` bindings are never fed raw user URLs. No DOM clobbering of IDs from user data (IDs are generated).
- Error messages shown to users are safe, mapped copy plus a server request ID; no stack traces, SQL, filesystem paths, internal hostnames, or secrets.
- Download filenames are generated (`event-{id}.json`, `body-{id}.{ext}`) from validated IDs and an allowlisted extension map.

### 12.5 Secrets in the UI

- Signing secrets and API keys are returned once at creation/rotation. The UI holds them only in component memory for the one-time reveal panel, never in `localStorage`/`sessionStorage`/IndexedDB/URL/history/logs/service-worker caches. Closing or navigating clears them. Lists show `whsec_••••••••1f9a` / `phk_7f3a9c2e…`.
- Secret fields are write-only: "Secret set ·••••1f9a" / "No signing secret"; blank saves nothing; Replace/Rotate and Remove are explicit confirmed actions. Never prefilled; no autocomplete on secret inputs (`autocomplete="off"`, `spellcheck="false"`).
- Clipboard writes only from explicit button clicks; never auto-copy secrets on reveal. Copy failures fall back to selecting the text with visible instructions.
- Screenshots/tests/fixtures use synthetic values only; no real secrets or hostnames.

### 12.6 Storage, PWA, downloads

- `localStorage` keys (namespaced, non-sensitive): `posthook:theme` (`system|light|dark`), `posthook:prefs` (timestamp display, list shortcuts). Nothing else. No session/auth tokens in JS-readable storage.
- Service worker caches public shell only; `/api/*` and HTML navigation bypassed (§11). Logout clears cookie server-side and calls `Clear-Site-Data: "cache", "storage"` as defense-in-depth (no offline data exists to purge).
- Downloads: `Blob` + `URL.createObjectURL`, revoke on completion; `Content-Disposition` handled server-side for raw body downloads. No CSV exports in MVP; any future export must prefix cells starting with `= + - @`, tab, or CR.

### 12.7 Egress safety (destination deliveries)

- Destination URLs: `https://` required unless the owner enables **Allow http destinations** (default off, warned as local-development only). Reject embedded credentials, non-http(s) schemes, and malformed hosts.
- Block link-local and cloud-metadata ranges (`169.254.0.0/16`, `fe80::/10`, `fd00:ec2::254`, loopback unless explicitly allowed for local dev? PostHook in Docker must reach LAN services; policy: block link-local/metadata always; RFC1918/loopback allowed because this is an operator-owned egress proxy; document clearly). Resolve DNS per attempt and re-check after resolution; no redirect following (3xx = permanent failure surfaced with Location text); per-attempt timeout; response body stored truncated (64 KiB) with size cap; no proxy env inheritance by default.
- Ingress: body limit enforced before buffering; oversized → 413; paused → 503 without storage; no request header/body content in server logs by default (only method, path, status, request ID, size, duration).
- Transform is declarative only: original body or JSON envelope. No template evaluation, no JavaScript, no regex.

---

## 13. Implementation notes (Svelte)

### 13.1 Stack shape

- **SvelteKit 3 + Svelte 5 runes**, TypeScript strict, npm lockfile, `@sveltejs/adapter-static` with `fallback: 'index.html'` (SPA). Build output is copied into the Blood binary's embedded asset directory; Blood serves `_app/immutable/*` with immutable caching, static root files (`theme.js`, `sw.js`, `manifest.webmanifest`, icons, `offline.html`) with appropriate no-cache, direct-root ingress at `/{slug}` for existing endpoint slugs (console/API reserved paths take precedence), and SPA fallback for other GET navigations. Blood enforces all auth, CSRF, validation, and headers server-side.
- **Imports:** use package alias `#lib` for `src/lib` (Katachi default) or `$lib` if the repo standardizes on SvelteKit's default; pick one in `package.json`/`svelte.config.js` and keep it consistent. No Tailwind, no UI kit; scoped Svelte styles + tokens. Relative asset paths for icons/manifest (`./` or root? Root (“/”) is fine because Blood serves the console at the origin root; if ever mounted under a subpath, switch manifest to relative paths and add `<base>` handling).
- **Fonts:** `@fontsource/barlow/latin-400.css`, `latin-500.css`, `latin-600.css`; `@fontsource/ibm-plex-mono/latin-400.css`, `latin-500.css`, imported once in `+layout.svelte` (or `app.css`); preload the two primary woff2 files in `app.html` (paths resolved from `node_modules` asset names or import URLs).
- **Icons:** `Icon.svelte` + typed icon map (inline SVG paths, 24 px grid, stroke 1.5). No icon packages or fonts.

### 13.2 CSS architecture

```
src/lib/styles/tokens.css    Appendix A (single source of truth for color/scale tokens)
src/lib/styles/base.css      reset, body typography, links, selection, focus-visible,
                             .scroll-hidden, .sr-only, skip-link, coarse-pointer input size,
                             reduced-motion block, forced-colors block, safe-area helpers
src/lib/styles/theme.js → static/theme.js   pre-paint theme resolver (Appendix B)
```

- `base.css` essentials: `*, *::before, *::after { box-sizing: border-box; }`; `html { -webkit-text-size-adjust: 100%; scroll-padding-top: 72px; }`; `body { margin: 0; background: var(--color-canvas); color: var(--color-ink); font: 400 var(--text-base)/var(--leading-base) var(--font-ui); min-height: 100svh; min-height: 100dvh; }`; `h1–h4 { margin: 0; text-wrap: balance; }`; `a { color: var(--color-accent); text-underline-offset: 2px; }`; `::selection { background: var(--color-selection); color: var(--color-ink); }`; `:focus-visible { outline: 2px solid var(--color-focus); outline-offset: 2px; }`; `:root { caret-color: var(--color-caret); accent-color: var(--color-accent); }`.
- `.scroll-hidden` rule shared by all scroll regions (§6.2) plus `overscroll-behavior: contain` where scoped. Never set `overflow: hidden` on `html`/`body` to mask overflow; every wide element owns its scroll container.
- Scoped component styles use only `var(--color-*)`, `var(--space-*)`, etc. No hex, rgb, oklch, hard-coded shadows/radii/spacing outside `tokens.css` (raw color test enforces).
- `@media (pointer: coarse)` in `base.css`: inputs/selects/textareas computed 16 px; buttons/links/rows min-height 44 px where visual size is smaller via bounded `::after` expansion; test neighbor overlap.
- `@media (forced-colors: active) { :root { --color-focus: Highlight; } .chip, .btn, input, select, textarea { border: 1px solid CanvasText; } .chart-dead, .chart-retrying { forced-color-adjust: none; } }` plus system-color fallback for critical marks.
- `@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: 1ms !important; animation-iteration-count: 1 !important; transition-duration: 1ms !important; scroll-behavior: auto !important; } .skeleton { animation: none !important; } }`.

### 13.3 Suggested file map

```
web/
  app.html                      lang, data-theme="light", theme-color meta, /theme.js, font preloads
  static/
    theme.js                    pre-paint theme resolver (external, CSP-safe)
    sw.js                       build-versioned service worker
    offline.html                self-contained fallback
    manifest.webmanifest
    favicon.svg, favicon-32.png, apple-touch-icon.png
    icons/icon-192.png, icon-512.png, icon-maskable-512.png
  src/
    app.d.ts
    routes/
      +layout.svelte            imports fonts/base css; ThemeStore; AppShell for authed routes via (app) group
      +error.svelte
      +page.svelte              Overview or Onboarding (when endpoints = 0)
      (auth)/setup/+page.svelte
      (auth)/login/+page.svelte
      (app)/+layout.svelte      AppShell guard: session store, connection banner, command palette host
      endpoints/+page.svelte
      endpoints/[id]/+page.svelte            Events workspace (split pane ?event=)
      endpoints/[id]/routes/+page.svelte
      endpoints/[id]/routes/new/+page.svelte
      endpoints/[id]/routes/[routeId]/+page.svelte
      endpoints/[id]/settings/+page.svelte
      events/[eventId]/+page.svelte
      destinations/+page.svelte
      destinations/new/+page.svelte
      destinations/[id]/+page.svelte
      deliveries/+page.svelte
      deliveries/[deliveryId]/+page.svelte
      dead-letters/+page.svelte
      api-keys/+page.svelte
      settings/+page.svelte
      [...]/+page.svelte        NotFound inside shell
    lib/
      styles/tokens.css, base.css
      api/client.ts             fetch wrapper, CSRF header, 401 handling, timeouts, error normalizer
      api/types.ts              generated/hand-written API types
      stores/session.svelte.ts  boot check, sign in/out, expiry redirect, safe next
      stores/theme.svelte.ts    system|light|dark, meta theme-color sync
      stores/stream.svelte.ts   single EventSource, reconnect/backoff, hidden-tab handling, subscribers
      stores/toasts.svelte.ts   max 3, polite, pause on hover/focus
      stores/hotkeys.svelte.ts  scoped list keys + prefs toggle
      domain/format.ts          bytes, durations, timestamps (local/UTC), relative countdowns, pluralization
      domain/json.ts            safe parse/pretty/tokenize, truncation limits, binary sniff
      domain/validation.ts      URL, header names, filter/route/form rules
      domain/status.ts          delivery/event/endpoint chip mappings (icon, tone, label)
      domain/routes.ts          nav items, route titles, breadcrumb helpers
      domain/download.ts        Blob download, sanitized filenames, revoke
      domain/clipboard.ts       writeText + fallback
      components/ui/            Button, IconButton, Link, Field, TextInput, Textarea, PasswordInput,
                                Select, Checkbox, Radio, CopyButton, CopyableValue, SecretField,
                                StatusChip, MethodBadge, Alert, EmptyState, ErrorState, Skeleton,
                                Spinner, Dialog, ConfirmDialog, TypedConfirmDialog, Sheet, Menu,
                                Popover, Tooltip, PageTabs, TabList, DataTable, FilterBar, SearchField,
                                BulkActionBar, PayloadViewer, KeyValueTable, JsonCode,
                                CodeBlock, Pagination/LoadMore, ToastRegion, Kbd, InlineStatus, Icon
      components/shell/         AppShell, Sidebar, RailNav, TopBar, MobileTabBar, MoreSheet,
                                AccountMenu, ConnectionBanner, SkipLink, CommandPalette, ShortcutsDialog
      components/auth/          AuthLayout, SetupForm, LoginForm
      components/onboarding/    FirstRun
      components/overview/      SignalStrip, NeedsAttention, LiveEventsPanel, ReceivedChart, OutcomeChart,
                                NextRetries, BusiestEndpoints
      components/events/        EventFilters, EventTable, EventCards, EventInspector, SignatureBadge,
                                FanoutList, ReplayDialog, BulkReplayDialog
      components/endpoints/     EndpointList, EndpointFormDialog, EndpointCreatedPanel, EndpointHeader,
                                IngressUrl, EndpointTabs, VerificationForm, SecretRevealDialog,
                                RotateSecretDialog, DeleteEndpointDialog, PauseEndpointButton
      components/routes/        RouteList, RouteForm, FilterBuilder, FilterPreview, TransformFields,
                                DestinationPicker, DeleteRouteDialog
      components/destinations/  DestinationList, DestinationForm, ExtraHeadersEditor, TestDestination,
                                DeleteDestinationDialog
      components/deliveries/    DeliveryFilters, DeliveryTable, DeliveryCards, DeliveryStatusChip,
                                DeliverySummary, AttemptTimeline, AttemptDetail, RetryActions,
                                StopRetriesDialog, SendAgainDialog, DeadLetterTable, DeadLetterBulkBar
      components/apikeys/       ApiKeyTable, CreateApiKeyDialog, ScopePicker, KeyRevealDialog, RevokeKeyDialog
      components/settings/      SettingsNav, InstanceForm, RetentionForm, DeliveryForm, SigningForm,
                                AppearanceForm, AboutSection
  tests/                        unit (vitest), e2e (playwright), fixtures (synthetic)
```

- **Route-level code splitting** comes from SvelteKit; the Overview charts, PayloadViewer tokenizer, and CommandPalette are small enough to keep in the main bundle, while destination/route editors and dialogs load with their routes. No chart libraries.
- **Svelte 5 patterns:** `$props()`/`$bindable()` for form controls, `$state`/`$derived` in `.svelte.ts` stores, snippets for reusable table cells, `{#each … (id)}` keyed by server IDs, `$effect` only for external synchronization (SSE subscriptions, listeners, meta updates) with cleanup functions. Avoid shared-root replacement in stores (mutate the reactive leaf you intend to change). Never use `{@html}`; a Vitest source scan fails the build if it or raw colors appear.
- **SSE client:** one `EventSource('/api/v1/stream', { withCredentials: true })` per tab; events `event.received`, `delivery.updated`, `config.updated`, plus comment heartbeats. Reconnect with exponential backoff (1 s → 30 s, jitter) and refetch active views on reconnect; no manual pause control and no polling; ignore events for other endpoints in subscribers; cap live arrays at 200 rows; batch DOM updates per animation frame. Connection state: `live | reconnecting | offline`.
- **Dialogs:** wrap native `<dialog>` in `Dialog.svelte` (`showModal()`, `close` event, `cancel` Escape handling, opener focus restoration, initial focus prop, busy guard with 15 s AbortController timeout, backdrop click ignored while busy). Mobile sheet mode changes only layout (`dialog.sheet`), not semantics.
- **API surface (suggested; align with Blood handlers):** `GET/POST /api/v1/auth/{session,setup,login,logout}`; `GET/POST /api/v1/endpoints`, `GET/PATCH/DELETE /api/v1/endpoints/:id`, `POST/DELETE /api/v1/endpoints/:id/secret`, `POST /api/v1/endpoints/:id/test-event`; `GET /api/v1/endpoints/:id/events`, `GET /api/v1/events/:id`, `POST /api/v1/events/:id/replay`, `POST /api/v1/events/replay`; `GET/POST /api/v1/endpoints/:id/routes`, `GET/PATCH/DELETE /api/v1/routes/:id`, `POST /api/v1/endpoints/:id/routes/preview`; `GET/POST /api/v1/destinations`, `GET/PATCH/DELETE /api/v1/destinations/:id`, `POST/DELETE /api/v1/destinations/:id/secret`, `POST /api/v1/destinations/:id/test`; `GET /api/v1/deliveries`, `GET /api/v1/deliveries/:id`, `POST /api/v1/deliveries/:id/retry`, `POST /api/v1/deliveries/:id/stop`, `POST /api/v1/dead-letters/bulk-retry`, `POST /api/v1/dead-letters/bulk-delete`; `GET/POST /api/v1/api-keys`, `DELETE /api/v1/api-keys/:id`; `GET/PATCH /api/v1/settings`; `GET /api/v1/overview`; `GET /api/v1/stream`; ingress `ANY /:slug` (directly after the origin, with optional subpaths for existing endpoint slugs). Errors use `{ error: { code, message, fields? } }` with safe messages; list endpoints use cursor pagination (`?cursor=&limit=`).

---

## Appendix A — `src/lib/styles/tokens.css`

```css
/* ==========================================================================
   PostHook tokens — Signal Ledger
   Layer 1: primitives (raw values, never used by components)
   Layer 2: semantic roles (the only API components consume)
   Layer 3: component tokens live beside their component, as thin aliases
   Theme: /theme.js resolves system|light|dark pre-paint into
          <html data-theme="light|dark">. No mechanical inversion.
   ========================================================================== */

:root {
  color-scheme: light;

  /* ---------- Shared primitives: type ---------- */
  --font-ui: "Barlow", system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --font-mono: "IBM Plex Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace;
  --weight-regular: 400;
  --weight-medium: 500;
  --weight-semibold: 600;

  /* ---------- Shared primitives: scale ---------- */
  --space-0: 0;
  --space-half: 2px;
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 24px;
  --space-6: 32px;
  --space-7: 48px;
  --space-8: 64px;

  --radius-xs: 2px;
  --radius-sm: 4px;
  --radius-control: 6px;
  --radius-surface: 8px;
  --radius-pill: 999px;

  --z-base: 0;
  --z-sticky: 10;
  --z-popover: 20;
  --z-nav: 30;
  --z-scrim: 40;
  --z-dialog: 50;
  --z-toast: 60;
  --z-banner: 70;

  --dur-1: 100ms;
  --dur-2: 160ms;
  --dur-3: 220ms;
  --ease-out: cubic-bezier(0.2, 0, 0, 1);
  --ease-in: cubic-bezier(0.4, 0, 1, 1);
  --ease-linear: linear;

  --layout-sidebar: 240px;
  --layout-rail: 88px;
  --layout-topbar: 56px;
  --layout-tabbar: 56px;
  --layout-content-max: 1440px;
  --layout-measure: 65ch;
  --layout-form-max: 760px;
  --layout-inspector-min: 420px;
  --layout-inset: 16px;

  --control-sm: 32px;
  --control-md: 40px;
  --control-lg: 48px;
  --target-coarse: 44px;
  --badge-height: 22px;
  --icon-sm: 16px;
  --icon-md: 20px;
  --icon-lg: 24px;
  --icon-xl: 32px;
  --row-height: 40px;

  /* ---------- Light primitives (Daybook) ---------- */
  --raw-paper-0: #FFFFFF;
  --raw-paper-1: #FAF9F5;
  --raw-paper-2: #F1F0EA;
  --raw-paper-3: #E8E7E0;
  --raw-paper-hover: #EFEEE8;
  --raw-ink-900: #14191C;
  --raw-ink-700: #4B565B;
  --raw-ink-600: #5E696E;
  --raw-line-200: #D9D8D0;
  --raw-line-300: #B8B7AC;
  --raw-line-500: #6E7A7E;

  --raw-vermilion-50: #F7E4D8;
  --raw-vermilion-600: #BC3A12;
  --raw-vermilion-700: #9C2E0C;
  --raw-vermilion-800: #82250A;
  --raw-on-vermilion: #FFFDF8;

  --raw-pine-50: #DEEFE6;
  --raw-pine-600: #166A48;
  --raw-pine-700: #14603F;
  --raw-amber-50: #F6E8CE;
  --raw-amber-700: #7F4E00;
  --raw-claret-50: #F9E2E7;
  --raw-claret-600: #A6203A;
  --raw-claret-700: #8A1A30;
  --raw-on-claret: #FFFFFF;
  --raw-steel-50: #E0ECF6;
  --raw-steel-600: #1C5D96;
  --raw-violet-600: #5E3294;
  --raw-selection-light: #F3D2BF;

  /* ---------- Light semantic roles ---------- */
  --color-canvas: var(--raw-paper-2);
  --color-surface: var(--raw-paper-1);
  --color-raised: var(--raw-paper-0);
  --color-sunken: var(--raw-paper-3);
  --color-hover: var(--raw-paper-hover);

  --color-ink: var(--raw-ink-900);
  --color-ink-soft: var(--raw-ink-700);
  --color-placeholder: var(--raw-ink-600);

  --color-hairline: var(--raw-line-200);
  --color-hairline-strong: var(--raw-line-300);
  --color-border-control: var(--raw-line-500);

  --color-accent: var(--raw-vermilion-600);
  --color-accent-hover: var(--raw-vermilion-700);
  --color-accent-active: var(--raw-vermilion-800);
  --color-accent-contrast: var(--raw-on-vermilion);
  --color-accent-soft: var(--raw-vermilion-50);
  --color-accent-soft-ink: var(--raw-vermilion-700);

  --color-focus: var(--raw-ink-900);
  --color-caret: var(--raw-ink-900);
  --color-selection: var(--raw-selection-light);

  --color-success: var(--raw-pine-600);
  --color-success-soft: var(--raw-pine-50);
  --color-warning: var(--raw-amber-700);
  --color-warning-soft: var(--raw-amber-50);
  --color-danger: var(--raw-claret-600);
  --color-danger-soft: var(--raw-claret-50);
  --color-danger-fill: var(--raw-claret-600);
  --color-danger-fill-hover: var(--raw-claret-700);
  --color-on-danger: var(--raw-on-claret);
  --color-info: var(--raw-steel-600);
  --color-info-soft: var(--raw-steel-50);

  --color-disabled-bg: var(--raw-paper-3);
  --color-disabled-ink: var(--raw-ink-600);
  --color-scrim: rgb(12 16 18 / 0.45);

  --syntax-key: var(--raw-steel-600);
  --syntax-string: var(--raw-pine-700);
  --syntax-number: var(--raw-vermilion-700);
  --syntax-keyword: var(--raw-violet-600);
  --syntax-punct: var(--raw-ink-700);

  --chart-delivered: var(--raw-pine-600);
  --chart-retrying: var(--raw-amber-700);
  --chart-dead: var(--raw-claret-600);
  --chart-queued: var(--raw-steel-600);
  --chart-received: var(--raw-vermilion-600);
  --chart-grid: var(--raw-line-200);
  --chart-axis: var(--raw-line-500);
  --chart-label: var(--raw-ink-700);
  --chart-band: var(--raw-paper-3);

  --shadow-popover: 0 1px 2px rgb(20 25 28 / 0.08), 0 8px 24px rgb(20 25 28 / 0.14);
  --shadow-dialog: 0 2px 6px rgb(20 25 28 / 0.10), 0 24px 64px rgb(20 25 28 / 0.20);
}

:root[data-theme="dark"] {
  color-scheme: dark;

  /* ---------- Dark primitives (Night rack) ---------- */
  --raw-rack-0: #080B0D;
  --raw-rack-1: #0C1012;
  --raw-rack-2: #12181B;
  --raw-rack-3: #182024;
  --raw-rack-4: #1A2226;
  --raw-snow-100: #E9EEEF;
  --raw-snow-300: #A3B1B6;
  --raw-snow-400: #8E9DA2;
  --raw-rack-line-1: #263135;
  --raw-rack-line-2: #3A484D;
  --raw-rack-line-3: #7B8E94;

  --raw-night-vermilion-500: #FF9862;
  --raw-night-vermilion-400: #FFB085;
  --raw-night-vermilion-300: #FFC29E;
  --raw-on-night-vermilion: #23110A;
  --raw-night-vermilion-soft: #3A2017;

  --raw-night-pine: #6FD3A5;
  --raw-night-pine-soft: #133024;
  --raw-night-amber: #F0B65A;
  --raw-night-amber-soft: #372812;
  --raw-night-claret: #FF8C9C;
  --raw-night-claret-soft: #3A1A22;
  --raw-night-claret-fill: #E2687C;
  --raw-night-claret-fill-hover: #F08395;
  --raw-on-night-claret: #1F080D;
  --raw-night-steel: #8FC4F2;
  --raw-night-steel-soft: #142B3E;
  --raw-night-violet: #C9A7FF;
  --raw-selection-dark: #5A3222;

  /* ---------- Dark semantic roles ---------- */
  --color-canvas: var(--raw-rack-1);
  --color-surface: var(--raw-rack-2);
  --color-raised: var(--raw-rack-4);
  --color-sunken: var(--raw-rack-0);
  --color-hover: var(--raw-rack-3);

  --color-ink: var(--raw-snow-100);
  --color-ink-soft: var(--raw-snow-300);
  --color-placeholder: var(--raw-snow-400);

  --color-hairline: var(--raw-rack-line-1);
  --color-hairline-strong: var(--raw-rack-line-2);
  --color-border-control: var(--raw-rack-line-3);

  --color-accent: var(--raw-night-vermilion-500);
  --color-accent-hover: var(--raw-night-vermilion-400);
  --color-accent-active: var(--raw-night-vermilion-300);
  --color-accent-contrast: var(--raw-on-night-vermilion);
  --color-accent-soft: var(--raw-night-vermilion-soft);
  --color-accent-soft-ink: var(--raw-night-vermilion-400);

  --color-focus: var(--raw-snow-100);
  --color-caret: var(--raw-snow-100);
  --color-selection: var(--raw-selection-dark);

  --color-success: var(--raw-night-pine);
  --color-success-soft: var(--raw-night-pine-soft);
  --color-warning: var(--raw-night-amber);
  --color-warning-soft: var(--raw-night-amber-soft);
  --color-danger: var(--raw-night-claret);
  --color-danger-soft: var(--raw-night-claret-soft);
  --color-danger-fill: var(--raw-night-claret-fill);
  --color-danger-fill-hover: var(--raw-night-claret-fill-hover);
  --color-on-danger: var(--raw-on-night-claret);
  --color-info: var(--raw-night-steel);
  --color-info-soft: var(--raw-night-steel-soft);

  --color-disabled-bg: var(--raw-rack-4);
  --color-disabled-ink: var(--raw-snow-400);
  --color-scrim: rgb(0 0 0 / 0.62);

  --syntax-key: var(--raw-night-steel);
  --syntax-string: var(--raw-night-pine);
  --syntax-number: var(--raw-night-vermilion-400);
  --syntax-keyword: var(--raw-night-violet);
  --syntax-punct: var(--raw-snow-300);

  --chart-delivered: var(--raw-night-pine);
  --chart-retrying: var(--raw-night-amber);
  --chart-dead: var(--raw-night-claret);
  --chart-queued: var(--raw-night-steel);
  --chart-received: var(--raw-night-vermilion-500);
  --chart-grid: var(--raw-rack-line-1);
  --chart-axis: var(--raw-rack-line-3);
  --chart-label: var(--raw-snow-300);
  --chart-band: var(--raw-rack-0);

  --shadow-popover: 0 1px 2px rgb(0 0 0 / 0.5), 0 10px 28px rgb(0 0 0 / 0.55);
  --shadow-dialog: 0 2px 6px rgb(0 0 0 / 0.55), 0 28px 80px rgb(0 0 0 / 0.65);
}

@media (min-width: 768px) {
  :root { --layout-inset: 24px; }
}

@media (min-width: 1024px) {
  :root { --layout-inset: 32px; }
}

@media (pointer: coarse) {
  :root { --row-height: 48px; }
}
```

## Appendix B — `static/theme.js` (pre-paint, CSP-safe, external same-origin)

```js
(function () {
  var KEY = 'posthook:theme';
  var root = document.documentElement;
  var pref = 'system';
  try {
    var saved = localStorage.getItem(KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') pref = saved;
  } catch (e) {}
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function resolve(p) {
    if (p === 'light' || p === 'dark') return p;
    return mq && mq.matches ? 'dark' : 'light';
  }
  function apply(p) {
    var theme = resolve(p);
    root.setAttribute('data-theme', theme);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0C1012' : '#F1F0EA');
  }
  apply(pref);
  window.__posthookTheme = { pref: pref, apply: apply, resolve: resolve };
})();
```

The runtime theme store (`stores/theme.svelte.ts`) updates `localStorage['posthook:theme']`, calls `apply(pref)`, and re-applies on OS `change` while pref is `system`; `app.html` ships `<html lang="en" data-theme="light">` so the attribute always exists before CSS paints.
