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
  url:
    fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  sm: "6px"
  md: "8px"
  dropzone: "10px"
  lg: "12px"
  panel: "14px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  2xl: "24px"
  3xl: "28px"
  4xl: "32px"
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
  studio-shell:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.panel}"
    padding: "20px"
    width: "100%"
  preview-stage:
    backgroundColor: "{colors.preview}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.dropzone}"
    padding: "12px"
    height: "clamp(240px, calc(100dvh - 310px), 380px)"
  expiration-selector:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.foreground}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "10px 12px"
    height: "40px"
  session-selector:
    backgroundColor: "transparent"
    textColor: "{colors.muted}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    height: "30px"
  share-link-field:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    typography: "{typography.url}"
    rounded: "{rounded.sm}"
    padding: "0 12px"
    height: "40px"
  annotation-dialog:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.lg}"
    padding: "24px"
---

# Design System: Posthook

## Overview

**Creative North Star: "The Focused Handoff"**

Posthook keeps the next action clear: choose a file, inspect or annotate it, then share one preview URL. A single bounded workspace changes with the task instead of adding a second result panel. The session selector keeps completed links available in the current tab while each file is reviewed and shared on its own.

The interface keeps its Vercel-inspired monochrome character: quiet surfaces, fine borders, restrained corners, and compact Plus Jakarta Sans typography. Light or dark appearance follows the browser automatically. Image annotation color belongs to the exported marks; product controls remain grayscale, with red reserved for errors.

**Key Characteristics:**
- One workspace moves from file selection to preview/editing to one share URL.
- A compact in-memory session selector preserves earlier completed links; new files can queue while an upload finishes.
- Monochrome surfaces adapt automatically to the browser's light or dark preference.
- The preview is bounded, and image edits are flattened locally before upload.

## Colors

The palette pairs clean light neutrals with near-black dark surfaces. The same semantic roles adapt to the browser theme; color stays outside the interface except for error feedback and marks inside exported images.

### Primary
- **Ink Action** (`{colors.primary}` / `{colors.primary-dark}`): Filled actions and focus outlines use near-black ink in light mode and light ink in dark mode. Text uses the paired foreground tokens.

### Neutral
- **Canvas** (`{colors.background}` / `{colors.background-dark}`): The page behind the workspace.
- **Panel Surface** (`{colors.surface}` / `{colors.surface-dark}`): The workspace, fields, popovers, and editor.
- **Primary Text** (`{colors.foreground}` / `{colors.foreground-dark}`): Titles and main copy.
- **Muted Text** (`{colors.muted}` / `{colors.muted-dark}`): Helper text, filename metadata, and session counts.
- **Border** (`{colors.border}` / `{colors.border-dark}`): Panel, field, stage, and divider edges.
- **Secondary Surface** (`{colors.secondary}` / `{colors.secondary-dark}`): Hover, drag-over, and grouped-control feedback.
- **Preview Surface** (`{colors.preview}` / `{colors.preview-dark}`): The bounded media stage and annotation canvas.
- **Video Canvas** (`{colors.video-background}`): A stable dark field behind native video controls.

### State colors
- **Error Red** (`{colors.error}` / `{colors.error-dark}`) marks errors; `{colors.error-surface}` and `{colors.error-surface-dark}` provide a faint supporting field.

**The Monochrome Control Rule.** Keep product surfaces and controls grayscale. Use the editor's selected color only for marks that become part of the exported image.

## Typography

**Display Font:** Plus Jakarta Sans Variable, with a sans-serif fallback<br>
**Body Font:** Plus Jakarta Sans Variable, with a sans-serif fallback
**Label/Mono Font:** Plus Jakarta Sans Variable for labels; `ui-monospace, SFMono-Regular, Consolas, monospace` for code and URLs.

Plus Jakarta Sans Variable is self-hosted through Fontsource. Its rounded, compact forms keep short instructions and controls approachable without adding display ornament.

### Hierarchy
- **Headline** (600, 22px, 1.3 line-height, -0.025em tracking): The image editor title and prominent page headings.
- **Workspace title** (600, 20px, -0.025em tracking): The “Share a file” heading above the workspace.
- **Body** (400, 14px, 1.6 line-height): Default interface copy and form text.
- **Label** (600, 13px, 1.6 line-height): Control labels and compact section headings; secondary metadata steps down to 10–12px.
- **Button** (500, 14px): Standard actions; compact workspace actions use 11–12px labels.
- **Code** (400, 11px, 1.8 line-height): Text/code previews and URLs, with long content allowed to scroll inside its preview.

## Layout

The root route centers one workspace in a full-height viewport. The shell is 100% wide up to 680px, with a 20px inset, 14px corners, and a fine border. Its single stage changes from a dashed file target to a contained preview. Sharing replaces the compose controls with one preview URL and copy action; the compact session selector appears only when previous shares or queued work make it useful.

The desktop stage height is `clamp(240px, calc(100dvh - 310px), 380px)`. At 700px and below, the workspace aligns near the top, uses 16px internal padding, and picker/action targets grow to 44px. The unshared stage is `clamp(200px, calc(100dvh - 340px), 360px)`; the shared stage is `clamp(160px, calc(100dvh - 380px), 300px)`. Images and video use contain sizing. Long text and code scroll inside the bounded preview.

The desktop image editor is a centered dialog up to 960px wide, with a preview stage capped by viewport height. At 700px and below it becomes a safe-area-aware full-screen workspace; labeled tools, history controls, color and width settings, collapsed export settings, and the Cancel/Save actions remain reachable without horizontal scrolling. Use the spacing scale in the frontmatter: 4, 8, 12, 16, 20, 24, 28, and 32px.

**The Single Workspace Rule.** Keep selection, preview/editing, and the current share inside one bounded workspace. The in-memory session selector is the only place to revisit earlier links.

## Elevation & Depth

The interface is flat at rest. Fine borders and small surface shifts do most of the grouping. Outlined controls keep a faint edge shadow, the Edit image action lifts slightly over media, and the editor dialog itself has no box shadow. The modal overlay supplies separation; reduced-motion preferences remove transitions and animations.

### Shadow Vocabulary
- **Outline control** (`0 1px 2px 0 rgb(0 0 0 / 0.05)`): A restrained edge on outlined buttons.
- **Edit image action** (`0 4px 12px #0000001a`): Keeps the image action legible above the preview.

**The Border-First Rule.** Use borders and tonal contrast for ordinary grouping; reserve shadows for controls that sit over another surface.

## Shapes

Buttons use 8px corners. Fields and the share URL use 6px; the drop/preview stage uses 10px; the editor uses 12px; and the workspace uses 14px. Use one-pixel borders for the shell and fields, a dashed border for the empty drop stage, and a solid border once content is selected. Clip media to the stage and use contain sizing rather than cropping.

## Components

### Buttons
- **Shape:** Compact rounded rectangles (8px).
- **Primary:** Ink fill with paired foreground text; standard actions are 36px high. Workspace actions grow to 40px on desktop and 44px on mobile.
- **Hover / Focus:** Primary fill softens on hover. Keyboard focus uses a visible 2px outline with a 4px offset.
- **Outline / Ghost:** Outlined actions use a theme-matched surface, fine border, and faint shadow. Ghost icon actions stay transparent until hover.
- **Disabled:** Keep the control present and legible with the secondary surface and muted text. The editor Save action returns to the primary treatment as soon as it is enabled.

### Cards / Containers
- **Workspace:** One surface with a 14px radius, one-pixel border, and 20px desktop padding; 16px padding on mobile.
- **Preview stage:** A 10px radius, dashed neutral edge before selection, then a solid edge with theme-matched preview surface.
- **History selector:** Compact and quiet, showing session filenames in place without adding a result card or live-status badge.

### Inputs / Fields
- **Expiration selector:** Theme-matched surface, fine border, 8px radius, and 40px height; 44px high on mobile.
- **Share URL:** Read-only monospace field beside one copy action; 40px high on desktop and 44px on mobile. Use 16px text on mobile to avoid browser zoom.
- **Focus:** Inputs and select triggers use a visible 2px foreground outline. Disabled selectors remain muted while an upload is busy.

### Navigation

The root workspace has no persistent navigation chrome. Keep browser appearance automatic; do not add a theme control. A session selector appears only when there are earlier shares or additional files to review.

### File Workspace

The empty stage accepts click, drag-and-drop, and clipboard paste. A selected file replaces the empty prompt with its preview and filename; images expose Edit image. New selections do not discard completed links, busy uploads finish before queued files are reviewed, and multiple files are shared one at a time. A completed share shows a single preview URL with copy/open actions and private deletion available in the current tab.

### Image Annotation Editor

On desktop, Edit image opens a dialog with labeled Pen, Highlighter, Arrow, and Rectangle tools; Undo, Redo, and Clear history controls; color and stroke width; a canvas; collapsed Export settings; and Cancel / Save changes. On mobile the editor fills the viewport and keeps those controls reachable around the canvas. Save locally flattens marks to a still raster image before it enters the share flow.

## Do's and Don'ts

### Do:
- **Do** keep file selection, preview/editing, and the current URL in one bounded workspace.
- **Do** preserve the monochrome palette and let the browser preference switch its light/dark roles automatically.
- **Do** keep click, drag-and-drop, paste, queued selection, and the in-memory session selector available.
- **Do** show one preview URL and copy action for each completed share.
- **Do** keep media contained, text previews scrollable, and mobile editor controls labeled and touch-sized.
- **Do** retain visible keyboard focus and reduced-motion support.

### Don't:
- **Don't** split a file's preview and share result into stacked cards or add a live-share badge.
- **Don't** add a manual theme switch, split workspace, persistent header, or footer to the root flow.
- **Don't** show multiple URLs as competing primary share targets.
- **Don't** use a general interface accent color or heavy shadows to replace the border-led neutral system.
- **Don't** crop images or let long text expand the workspace beyond its bounded preview stage.
