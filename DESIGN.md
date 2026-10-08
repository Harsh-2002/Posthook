---
name: Posthook
description: Neutral, responsive file handoffs for people and agents.
colors:
  primary: "#2563eb"
  primary-dark: "#3c78f0"
  primary-foreground: "#fff"
  background: "#fafafa"
  background-dark: "#111315"
  surface: "#fff"
  surface-dark: "#181b1e"
  foreground: "#202124"
  foreground-dark: "#eceef1"
  muted: "#626770"
  muted-dark: "#a2a8b1"
  border: "#e2e4e8"
  border-dark: "#30353b"
  secondary: "#f2f3f5"
  secondary-dark: "#252a30"
  preview: "#f5f6f8"
  preview-dark: "#131619"
  destructive: "#dc2626"
  error: "#b91c1c"
  error-dark: "#ff9c9c"
  success: "#168357"
  success-dark: "#5fc697"
typography:
  headline:
    fontFamily: "Plus Jakarta Sans Variable, sans-serif"
    fontSize: "38px"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "-0.035em"
  title:
    fontFamily: "Plus Jakarta Sans Variable, sans-serif"
    fontSize: "23px"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "-0.025em"
  body:
    fontFamily: "Plus Jakarta Sans Variable, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "normal"
  label:
    fontFamily: "Plus Jakarta Sans Variable, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1.6
    letterSpacing: "normal"
  button:
    fontFamily: "Plus Jakarta Sans Variable, sans-serif"
    fontSize: "14px"
    fontWeight: 500
    lineHeight: 1.4286
    letterSpacing: "normal"
  upload-action:
    fontFamily: "Plus Jakarta Sans Variable, sans-serif"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.4286
  field:
    fontFamily: "Plus Jakarta Sans Variable, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.6
  mono:
    fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace"
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.8
rounded:
  sm: "6px"
  md: "8px"
  lg: "12px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
    height: "36px"
  button-outline:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
    height: "36px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.foreground}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    width: "36px"
    height: "36px"
  upload-submit:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    typography: "{typography.upload-action}"
    rounded: "{rounded.md}"
    width: "100%"
    height: "43px"
  field-input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.foreground}"
    typography: "{typography.field}"
    rounded: "7px"
    padding: "10px 12px"
    height: "42px"
  drop-target:
    textColor: "{colors.foreground}"
    rounded: "10px"
    padding: "24px 15px"
  content-panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.foreground}"
    rounded: "14px"
    padding: "24px"
  site-header:
    backgroundColor: "transparent"
    textColor: "{colors.foreground}"
    height: "105px"
  live-status:
    backgroundColor: "transparent"
    textColor: "{colors.success}"
    typography: "{typography.label}"
---

# Design System: Posthook

## Overview

**Creative North Star: "The Quiet Handoff"**

Posthook keeps attention on the file being handed off and on the action that moves it forward. Neutral surfaces, fine borders, and one compact blue accent give the product a precise developer-tool character while letting the file and its share link remain the focus.

Controls carry the strongest visual emphasis: a clear filled action, quieter outlined alternatives, readable status labels, and previews on a distinct soft canvas. The same visual language follows a file from upload through a human preview or raw link, with light, dark, and system appearance modes.

**Key Characteristics:**
- Precise, neutral surfaces with restrained brand emphasis.
- A single blue accent for primary actions, focus, and small identity marks.
- File previews and handoff controls share one consistent vocabulary.
- Light, dark, and system modes use paired surface and text colors.

## Colors

The palette pairs a clear blue accent with cool neutral surfaces and text, with a quieter red and green reserved for error and success states.

### Primary
- **Posthook Blue** (`{colors.primary}`): Primary actions, keyboard focus, the compact brand mark, and selected preview details. The dark-theme counterpart is `{colors.primary-dark}`.

### Neutral
- **Canvas and Surface:** Near-white page canvas and white panels in light mode, changing to charcoal canvas and dark gray panels in dark mode.
- **Text and Muted Text:** Dark charcoal primary text with subdued gray supporting copy; the dark mode uses corresponding light text values.
- **Border and Secondary Fill:** Fine neutral borders and pale secondary surfaces distinguish controls and grouped information without adding another accent.
- **Preview Surface:** A slightly tinted neutral area separates file content from the surrounding panel in both themes.

### State colors
- **Destructive Red** (`{colors.destructive}`): The destructive button variant.
- **Error Red** (`{colors.error}`): Inline error messages and destructive-action hover text; dark mode uses `{colors.error-dark}`.
- **Success Green** (`{colors.success}`): The live-share indicator; dark mode uses `{colors.success-dark}`.

**The One Blue Rule.** Keep blue as the only general-purpose accent. Use red and green for error and success feedback only.

## Typography

**Display Font:** Plus Jakarta Sans Variable, with a generic sans-serif fallback<br>
**Body Font:** Plus Jakarta Sans Variable, with a generic sans-serif fallback<br>
**Label/Mono Font:** The same sans-serif stack for labels; `ui-monospace, SFMono-Regular, Consolas, monospace` for code and URLs.

The system uses one sans-serif family for interface copy, with compact labels and tightly tracked headings. The app imports Plus Jakarta Sans Variable from Fontsource, and Vite emits local WOFF2 subsets for Latin, Latin Extended, and Vietnamese text; the generic sans-serif remains the fallback.

### Hierarchy
- **Headline:** The landing statement uses the largest, tightly tracked heading style; secondary page headings step down while keeping the same sans-serif character.
- **Title:** File titles and prominent result headings use a medium-weight, close-set style.
- **Body:** Default interface copy uses a readable size and relaxed line height.
- **Label:** Form names and compact actions use medium or semibold weight; helper text stays smaller and muted.
- **Code:** File excerpts and link values use a system monospace stack, with a relaxed line height for scanning.

## Layout

The main shell is centered at a maximum width of 1184px. It uses 40px side padding by default, 45px above 1300px, 25px through the tablet range, and at least 18px on narrow screens while respecting the left and right safe-area insets. The desktop workspace places upload on the left and preview/result on the right in a two-column grid, with a 24px gap; at 900px the columns rebalance and the gap narrows to 18px. At 700px and below, upload comes first and preview stacks beneath it with a 20px gap.

The main header shortens on mobile. The shared-file page stays within a 900px reading width. Mobile controls grow where the interface provides touch actions, and fields constrain to their container width.

## Elevation & Depth

The interface is primarily border-led: subtle outlines and tonal surface changes establish panels and fields. Shadows remain restrained on outline buttons and the empty-state file illustration; the annotation dialog uses a larger shadow to sit above the editing workspace.

### Shadow Vocabulary
- **Outline control** (`0 1px 2px 0 rgb(0 0 0 / 0.05)`): The small resting shadow on outlined buttons.
- **Handoff illustration** (`0 8px 20px #00000006`): A very faint lift on the decorative file card in the empty result state.
- **Annotation dialog** (`0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)`): Separates the active editor from the page beneath it.

**The Border-First Rule.** Use borders and surface contrast for ordinary grouping; reserve the stronger elevation for the annotation dialog.

## Shapes

The form language is gently rounded, with a compact radius scale for controls and common UI elements. Main upload and result panels use a slightly wider corner; fields, the dashed drop target, and the compact brand mark have their own tighter shapes. Thin solid borders frame panels and fields, while the file drop target uses a dashed border. Keep clipping local to preview and panel containers so file contents remain legible.

## Components

### Buttons
- **Shape:** Compact rounded rectangles, typically 8px corners.
- **Primary:** Blue fill and white text. The upload action spans the panel width and grows slightly on mobile to preserve a comfortable touch target.
- **Hover / Focus:** Primary fill softens on hover. Keyboard focus stays clearly outlined in blue; disabled upload actions use a quiet neutral fill and muted text.
- **Outline / Ghost:** Outline buttons use a fine border and neutral hover fill. Ghost icon buttons stay transparent until hover.

### Chips
- **Live status:** Green text and a small green dot, with no filled pill background. The label remains visible so status is not conveyed by color alone.

### Cards / Containers
- **Corner Style:** Upload and result panels use a gently rounded corner; their content remains clipped to the panel edge.
- **Background:** Use the current theme's panel surface, with a one-pixel neutral border.
- **Shadow Strategy:** Keep panels flat; see Elevation & Depth for the limited shadow uses.
- **Internal Padding:** The upload panel gives its controls room; result content is divided into padded rows and preview areas.

### Inputs / Fields
- **Style:** Neutral panel background, a fine border, and consistent interior spacing; standard fields are sized for touch use.
- **Focus:** A visible 2px blue outline with a 4px offset.
- **Multiline:** Descriptions can resize vertically and start at 80px minimum height.

### Upload Drop Target
- **Style:** A centered upload prompt inside a rounded dashed border; the target has a 227px minimum height on desktop and 230px on mobile.
- **Drag State:** A faint blue surface and blue border make the active drop state visible.

### Navigation
- **Style:** A compact wordmark and small documentation link sit across a bottom-bordered header. The light/system/dark selector is a small, outlined segmented control; mobile keeps the same controls in a shorter header.

### File Preview
Preview media sits on a slightly tinted neutral surface. Images use contain sizing, text and code use a scrollable monospace region, and browser-native audio and video controls remain visible. Non-previewable files use a centered icon and clear download guidance.

## Do's and Don'ts

### Do:
- **Do** use the blue accent for primary actions, focus, and compact brand marks while keeping general surfaces neutral.
- **Do** preserve paired light and dark values for the page canvas, panels, text, borders, secondary fills, and preview surfaces.
- **Do** keep the upload step before the preview on narrow screens and preserve the established touch-sized controls.
- **Do** respect reduced-motion preferences; the stylesheet removes transitions and animations when they are requested.
- **Do** pair colored status indicators with visible status text.

### Don't:
- **Don't** add another general-purpose accent color to routine interface content.
- **Don't** replace the border-led panel structure with heavy shadows; reserve the larger lift for the annotation dialog.
- **Don't** use color as the only signal for an error, success state, or selected action.
