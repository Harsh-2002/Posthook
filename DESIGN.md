---
name: Posthook
description: A focused, monochrome file handoff for people and agents.
colors:
  background: "#ffffff"
  background-dark: "#0a0a0a"
  surface: "#ffffff"
  surface-dark: "#111111"
  foreground: "#171717"
  foreground-dark: "#ededed"
  muted: "#666666"
  muted-dark: "#a1a1a1"
  border: "#e5e5e5"
  border-dark: "#292929"
  secondary: "#f5f5f5"
  secondary-dark: "#1a1a1a"
  primary: "#171717"
  primary-dark: "#ededed"
  primary-foreground: "#ffffff"
  primary-foreground-dark: "#0a0a0a"
  preview: "#f7f7f7"
  preview-dark: "#0f0f0f"
  error: "#b91c1c"
  error-dark: "#ff9c9c"
  error-surface: "#b91c1c0d"
  error-surface-dark: "#ff7f7f12"
  success: "#168357"
  success-dark: "#5fc697"
  video-background: "#08090a"
typography:
  headline:
    fontFamily: "Plus Jakarta Sans Variable, sans-serif"
    fontSize: "22px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.025em"
  body:
    fontFamily: "Plus Jakarta Sans Variable, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "normal"
  label:
    fontFamily: "Plus Jakarta Sans Variable, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1.6
    letterSpacing: "normal"
  button:
    fontFamily: "Plus Jakarta Sans Variable, sans-serif"
    fontSize: "14px"
    fontWeight: 500
    lineHeight: 1.4286
    letterSpacing: "normal"
  mono:
    fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace"
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.8
rounded:
  sm: "6px"
  md: "8px"
  dropzone: "10px"
  lg: "12px"
  panel: "14px"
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
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
    width: "100%"
    height: "44px"
  lifetime-select:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.foreground}"
    typography: "{typography.body}"
    rounded: "7px"
    padding: "10px 36px 10px 12px"
    height: "44px"
  upload-panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.panel}"
    padding: "28px"
  file-dropzone:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.dropzone}"
    padding: "24px 15px"
  appearance-selector:
    backgroundColor: "transparent"
    textColor: "{colors.muted}"
    rounded: "{rounded.md}"
    padding: "3px"
    height: "38px"
  file-preview:
    backgroundColor: "{colors.preview}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.lg}"
  annotation-dialog:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.lg}"
    padding: "24px"
  live-status:
    backgroundColor: "transparent"
    textColor: "{colors.success}"
    typography: "{typography.label}"
---

# Design System: Posthook

## Overview

**Creative North Star: "The Focused Handoff"**

Posthook puts one useful action at the center of the page: choose a file, set when its link expires, and create the handoff. The visual language is Vercel-inspired and monochrome, using quiet surfaces, fine borders, and compact Plus Jakarta Sans typography to keep attention on the file and its destination.

The root upload view has no header or footer. It starts with one centered upload panel; selecting a file reveals its preview below that panel. Light, dark, and system appearances share the same grayscale roles. Colored feedback is reserved for errors and success, while annotation colors belong to marks drawn onto an image.

**Key Characteristics:**
- One focused upload task with preview revealed after file selection.
- Monochrome surfaces and controls in light and dark appearances.
- Border-led grouping and restrained corner rounding.
- File annotations are made locally before the edited still image is uploaded.

## Colors

The interface uses neutral grays for surfaces and controls, with red and green reserved for state feedback.

### Primary
- **Ink:** `{colors.primary}` is the filled action and focus color in light mode; `{colors.primary-dark}` becomes the light action color in dark mode. The action text follows the paired foreground tokens.

### Neutral
- **Canvas:** `{colors.background}` and `{colors.background-dark}` form the page background pair.
- **Panel Surface:** `{colors.surface}` and `{colors.surface-dark}` distinguish cards, fields, and dialogs from the canvas.
- **Primary Text:** `{colors.foreground}` and `{colors.foreground-dark}` carry headings and main copy.
- **Muted Text:** `{colors.muted}` and `{colors.muted-dark}` carry helper copy and secondary metadata.
- **Borders:** `{colors.border}` and `{colors.border-dark}` define panels, fields, and dividers.
- **Secondary Fill:** `{colors.secondary}` and `{colors.secondary-dark}` provide quiet hover and grouped-control backgrounds.
- **Preview Surface:** `{colors.preview}` and `{colors.preview-dark}` sit behind media and annotation canvases.
- **Video Canvas:** `{colors.video-background}` frames native video controls and media.

### State colors
- **Error Red:** `{colors.error}` and `{colors.error-dark}` identify inline errors and destructive-action hover feedback; their translucent surfaces use `{colors.error-surface}` and `{colors.error-surface-dark}`.
- **Success Green:** `{colors.success}` and `{colors.success-dark}` identify successful deletion and a live share.

**The Monochrome Control Rule.** Keep product surfaces and controls grayscale. Use red and green only for state feedback; image marks may use the color selected in the editor because they become part of the exported image.

## Typography

**Display Font:** Plus Jakarta Sans Variable, with a generic sans-serif fallback<br>
**Body Font:** Plus Jakarta Sans Variable, with a generic sans-serif fallback<br>
**Label/Mono Font:** Plus Jakarta Sans Variable for labels; `ui-monospace, SFMono-Regular, Consolas, monospace` for code and URLs.

Plus Jakarta Sans Variable is self-hosted through Fontsource and emitted as local WOFF2 assets. Its rounded forms give the compact interface a clear, approachable tone without adding display-style ornament.

### Hierarchy
- **Headline** (600, 22px, 1.3 line-height, -0.025em tracking): The upload panel title and annotation dialog title.
- **Body** (400, 14px, 1.6 line-height): General interface copy and the expiration control.
- **Label** (600, 13px, 1.6 line-height): Control labels and compact section headings.
- **Button** (500, 14px): Primary actions; smaller outline actions step down to 13px in the upload area.
- **Code** (400, 11px, 1.8 line-height): Text/code previews and guide examples. Share URLs use the same monospace family at compact sizes.

## Layout

The shared application shell is centered at a maximum width of 1184px. It uses 40px horizontal padding by default, 25px at 900px and below, and at least 18px plus safe-area insets at 700px and below. On the root route, a single column capped at 560px is centered both ways in a full-height viewport on desktop. At 700px and below, it fills the available width and starts near the top with 24px vertical padding. The upload card uses 28px internal padding on desktop and 20px on mobile.

The drop target has a 260px minimum height, reduced to 240px on mobile. Once a file is selected it compacts to 150px and the preview appears in a second card below. The lifetime selector and light/system/dark appearance switch share one row. Shared-file pages use a 900px reading width, while the API guide uses 780px. The upload, shared-file, and guide routes have no shared site header or footer.

**The Single Task Rule.** Keep the initial upload view to file selection, expiration, appearance, and the upload action. Reveal file preview and image editing only after a file is selected.

## Elevation & Depth

The interface is flat at rest. Borders and small changes in surface tone define cards and fields. Outlined buttons use a faint resting shadow; the annotation dialog uses the only substantial lift to separate the editor from the page beneath it. Reduced-motion preferences remove transitions and animations.

### Shadow Vocabulary
- **Outline Button** (`0 1px 2px 0 rgb(0 0 0 / 0.05)`): A faint resting edge on outlined controls.
- **Annotation Dialog** (`0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)`): Separates the active image editor from the underlying page.

**The Border-First Rule.** Use borders and tonal contrast for ordinary grouping; reserve stronger elevation for the annotation dialog.

## Shapes

Buttons use compact 8px corners. The drop target is 10px, fields are 7px, the shared-page preview frame is 12px, and upload/result panels are 14px. The annotation canvas stage uses 8px corners. Panels and fields have one-pixel solid borders; the upload target uses a dashed border. The live-share marker uses a small circular dot rather than a filled status pill.

## Components

### Buttons
- **Shape:** Compact rounded rectangles (8px).
- **Primary:** Ink fill with paired foreground text; standard actions are 36px high, while the full-width upload action is 44px high on desktop and 46px on mobile.
- **Hover / Focus:** The primary fill softens on hover. Keyboard focus uses a visible 2px outline with a 4px offset.
- **Outline / Ghost:** Outlined actions use the page background, a fine border, and a slight shadow. Ghost icon buttons stay transparent until hover.

### Chips
- **Live status:** Muted green text and a small dot, with the visible “Live share” label retained in both themes.

### Cards / Containers
- **Corner Style:** Upload and result cards use 14px corners; the shared-file preview wrapper uses 12px.
- **Background:** Theme-matched panel surface with a one-pixel border.
- **Shadow Strategy:** Cards stay flat; see Elevation & Depth for the outline-button and editor exceptions.
- **Internal Padding:** The upload panel uses 28px on desktop and 20px on mobile.

### Inputs / Fields
- **Style:** The expiration selector uses a theme-matched surface, a one-pixel border, 7px corners, and a custom monochrome chevron.
- **Focus:** Inputs and selects show a 2px foreground outline with a 4px offset.
- **Touch sizing:** The selector is 44px high on desktop, with 16px text on mobile.

### Upload Drop Target
- **Style:** Centered upload symbol, brief instruction, and Choose file / Paste actions inside a dashed neutral border.
- **Interaction:** Clicking the surface opens native file selection; files can also be dropped or pasted. A drag-over state uses the secondary surface and primary border.
- **Selected File:** The target becomes a compact file row with Change file and, for images, Edit image actions. Preview appears below the upload card.

### File Preview
Preview surfaces adapt to images, text, audio, video, and other supported file types. Images use contain sizing; text and code use a scrollable monospace region; audio and video retain native controls. Files without an inline preview show a centered file icon and download guidance. Shared pages are read-only.

### Image Annotation Editor
Edit image opens a centered dialog with a toolbar and canvas. The canvas uses the preview surface, marks are flattened locally into a still raster image, and the color control affects the exported marks rather than the interface palette.

## Do's and Don'ts

### Do:
- **Do** keep the root upload route to one centered panel and reveal the file preview after selection.
- **Do** preserve light, dark, and system modes through paired neutral tokens.
- **Do** keep click, drag-and-drop, and clipboard paste available for file selection.
- **Do** keep expiration visible beside the appearance controls and retain the one-hour default.
- **Do** retain keyboard focus visibility, reduced-motion support, and mobile touch sizing.
- **Do** preserve private deletion controls and read-only public share pages in their existing result and recipient surfaces.

### Don't:
- **Don't** add a persistent header or footer, marketing hero, description field, or empty preview column to the root upload view.
- **Don't** add blue as a general-purpose interface accent.
- **Don't** use color alone to communicate errors, success, or the selected annotation tool.
- **Don't** replace the border-led surfaces with heavy shadows.
