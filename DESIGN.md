---
name: Office Attendance System
description: The Bound Ledger — a plum-and-cream system of record for who worked when.
colors:
  plum-ink: "#713B4B"
  plum-deep: "#492631"
  plum-night: "#28151A"
  plum-hover: "#894B5C"
  plum-mist: "#936872"
  plum-muted: "#814656"
  mauve: "#A65F70"
  blush: "#DDAEAD"
  blush-tint: "#EACEC9"
  cream: "#F7EEE5"
  parchment: "#FBF7F3"
typography:
  display:
    fontFamily: "'JetBrains Mono Variable', monospace"
    fontSize: "2.25rem"
    fontWeight: 700
    lineHeight: 1.11
  headline:
    fontFamily: "'JetBrains Mono Variable', monospace"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.33
  title:
    fontFamily: "'JetBrains Mono Variable', monospace"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.4
  body:
    fontFamily: "ui-sans-system, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "'JetBrains Mono Variable', monospace"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "0.06em"
rounded:
  sm: "6px"
  md: "8px"
  lg: "10px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
  2xl: "48px"
components:
  button-primary:
    backgroundColor: "{colors.plum-ink}"
    textColor: "{colors.cream}"
    typography: "{typography.label}"
    rounded: "0px"
    padding: "0px 10px"
    height: "32px"
  button-primary-hover:
    backgroundColor: "{colors.plum-hover}"
    textColor: "{colors.cream}"
    typography: "{typography.label}"
    rounded: "0px"
    padding: "0px 10px"
    height: "32px"
  button-outline:
    backgroundColor: "{colors.parchment}"
    textColor: "{colors.plum-ink}"
    typography: "{typography.label}"
    rounded: "0px"
    padding: "0px 10px"
    height: "32px"
  input:
    backgroundColor: "{colors.parchment}"
    textColor: "{colors.plum-ink}"
    rounded: "0px"
    padding: "0px 10px"
    height: "32px"
  card:
    backgroundColor: "{colors.parchment}"
    textColor: "{colors.plum-ink}"
    rounded: "{rounded.md}"
    padding: "16px"
---

# Design System: Office Attendance System

## Overview

**Creative North Star: "The Bound Ledger"**

OAS is designed like a bound office ledger retinted in plum and cream: ruled entries, exact times, and rows a manager or auditor can trust at a glance. Every surface answers one question first — who was here, when, and what is still unresolved — before it decorates anything. The plum ink is the handwriting; the cream ground is the page; mauve and blush are the annotations, never the message itself.

The system is deliberately flat and exact. Structure comes from tonal layering (cream page, parchment panels), 1px rules in blush tints, and fixed-width mono figures that line up in columns — the visual equivalent of PRODUCT.md's principle that raw facts are recorded immutably and everything else is derived. If a screen could be mistaken for a generic blue-grey HR dashboard, it has failed, however tidy it looks.

Status note: the frontmatter above is the normative target confirmed with the user on 2026-12-19, and the plum retint is now implemented in `web/src/styles.css` (shadcn semantic tokens mapped from this palette, dark mode from Plum Night; body text uses the sans stack below while headings and data keep JetBrains Mono). Re-run document scan mode once the first real app shell and components land, to capture their tokens from code.

**Key Characteristics:**

- Cream page, parchment panels, plum ink — four colors, no other hues except semantic error red.
- Mono for data (times, durations, status, amounts), sans for prose; never color alone — status is always a text label too.
- Flat by default: 1px borders and tonal steps carry structure; shadows exist only under floating overlays.
- Sharp controls (0px), softly rounded containers (6–10px), ruled tables with aligned mono columns.
- Operate register throughout: dense enough for daily HR/manager scanning, calm enough for monthly payroll close.

## Colors

A restrained plum ramp on warm cream: deep plum does the writing, mauve annotates, blush fills, cream and parchment are the page.

### Primary

- **Plum Ink** (#713B4B): Primary actions, headings, foreground ink, and the sidebar ground. On cream it measures 7.54:1, so it is safe for normal text at any size; cream on Plum Ink is equally safe (7.54:1) for sidebar and button labels.
- **Plum Deep** (#492631): A darker shade of Plum Ink for small text that sits on blush fills (6.69:1 on blush) and for strong emphasis. Derived from Plum Ink; treat it as part of the same ramp, not a new hue.
- **Plum Hover** (#894B5C): The hover state of primary buttons — Plum Ink warmed toward mauve, matching the current code's `hover:bg-primary/80` lightening. Cream on Plum Hover passes AA for normal text.

### Secondary

- **Mauve** (#A65F70): Secondary emphasis — active states, icons, large/bold headings, chart series, and focus rings. On cream it is 4.08:1: large or bold text only, never body copy. When mauve is a fill behind text, use white text (4.67:1), not cream (4.08:1).

### Tertiary

- **Blush** (#DDAEAD): Tinted fills only — selected rows, badges, active navigation pills, and soft highlights. It is a ground, never a text color: Plum Ink on Blush is 4.42:1 (bold/large labels only); pair small text on Blush with Plum Deep.
- **Blush Tint** (#EACEC9): The quietest fill — muted panels, table header grounds, and hairline rules between ledger rows.

### Neutral

- **Cream** (#F7EEE5): The page ground (`background`) in light mode, and the on-dark ink on plum grounds.
- **Parchment** (#FBF7F3): Card, panel, and input grounds — one tonal step above Cream so panels read as lifted paper without any shadow.
- **Plum Mist** (#936872): Borders and secondary rules (4.10:1 on cream as a non-text stroke), muted fills that must stay visible. Never set small text in Plum Mist on cream.
- **Plum Muted** (#814656): Secondary and descriptive text (`muted-foreground`) — Plum Ink warmed 30% toward Mauve, 6.22:1 on Cream. Softer than Plum Ink, still AA for normal text; the hierarchy step between foreground and disabled.
- **Plum Night** (#28151A): The dark-mode page ground. In dark mode the ink roles invert: Cream becomes the foreground (15.11:1 on Plum Night) and Blush becomes the accent text (8.85:1 on Plum Night); Mauve dark-mode text needs a lightened step of its ramp, not the light-mode hex.

Semantic mapping onto the existing shadcn tokens in `web/src/styles.css` (target for the retint; today these variables still hold neutral oklch values): `background` → Cream, `foreground` → Plum Ink, `card`/`popover` → Parchment, `primary` → Plum Ink, `primary-foreground` → Cream, `secondary`/`muted`/`accent` → Blush Tint, `muted-foreground` → Plum Muted (never Plum Mist for text), `border`/`input` → Plum Mist, `ring` → Mauve, `sidebar` → Plum Ink with Cream foreground and Blush active fill. `destructive` keeps its semantic red from the current code — error is the one deliberate exception to the plum ramp, and must always be paired with an icon or text label.

### Named Rules

**The Plum Ink Rule.** Deep plum (#713B4B) is the only color allowed to carry normal-size text on cream or parchment; if a label is small, it is Plum Ink or Plum Deep, full stop.

**The Mauve Restraint Rule.** Mauve (#A65F70) annotates, it never narrates: no body copy, no small labels, no long table columns in Mauve on cream (4.08:1) — large/bold text, icons, borders, and state fills only.

**The Blush Is a Ground Rule.** Blush (#DDAEAD) and Blush Tint (#EACEC9) are fills for rows, badges, and panels; text placed on them is Plum Deep (small) or Plum Ink (bold/large), never Mauve or Cream.

## Typography

**Display / Label-Mono Fonts:** JetBrains Mono Variable (already imported in `web/src/styles.css` via `@fontsource-variable/jetbrains-mono`, and already assigned to headings through `--font-heading`). A fixed-width voice for everything exact: page titles, times, durations, employee numbers, statuses, and money-like amounts.

**Body Font:** A system sans stack (`ui-sans-system, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`) for prose, form labels, help text, and any sentence a person has to read. Wired in `web/src/styles.css` as `--font-sans`, applied to `html`/`body` in the base layer, with JetBrains Mono retained for headings (`--font-heading`) and data — so future screens do not inherit mono-everywhere by accident.

### Hierarchy

- **Display** (JetBrains Mono Variable, 700, 2.25rem/1.11): Page titles and empty-state headlines only — the ledger's running head. The current welcome route's `text-4xl font-bold` is this role by another name.
- **Headline** (JetBrains Mono Variable, 700, 1.5rem/1.33): Section headings above tables and panels.
- **Title** (JetBrains Mono Variable, 600, 1.125rem/1.4): Card and panel titles, dialog headings.
- **Body** (system sans, 400, 1rem/1.5): All prose, form text, buttons' surrounding copy, and policy/explanatory text. Measure stays comfortable (roughly 45–75 characters) wherever prose is the content.
- **Label** (JetBrains Mono Variable, 600, 0.75rem/1.4, tracked +0.06em): Table headers, field labels, status tags, and any small datum. Uppercase is reserved for table headers and status tags, not for whole paragraphs.

### Named Rules

**The Mono-for-Data Rule.** If it can be counted, timed, or totaled, it is set in JetBrains Mono — clock times, worked minutes, late minutes, leave balances, employee numbers. If it must be read as a sentence, it is set in the sans. Mixed-setting a single datum is always a bug.

## Layout

Operate geometry: a fixed plum sidebar and a fluid cream canvas, ruled like a ledger page. The sidebar carries identity and navigation (Plum Ink ground, Cream labels, Blush active indicator); the content area carries the work. Approved leaves, attendance tables, and payroll exports are wide artifacts — the canvas flexes to the viewport instead of forcing tables into a narrow centered column — while prose-led views (policies, help, empty states) cap their measure so lines stay readable.

Directional invariants (no app shell exists in code yet; the only observed layout values are the welcome route's `p-8` page padding and `mt-4` paragraph rhythm, both on the spacing scale below):

- **Shell:** sidebar 240–260px fixed on desktop, collapsing to a top bar / drawer below the `md` breakpoint; content gutters 24px desktop, 16px mobile.
- **Container behavior:** data views (tables, calendars, dashboards) use the full canvas width; form and prose views cap at a comfortable measure (around 42rem) aligned to the start, never centered as a floating card on desktop.
- **Spacing rhythm:** a 4px-based scale only — xs 4px, sm 8px, md 16px, lg 24px, xl 32px, 2xl 48px (Tailwind's default spacing, already the de facto system in `web/`). Page padding is xl (32px) desktop / lg (24px) mobile; card padding is md (16px); section gaps are xl–2xl, always larger above a heading than below it.
- **Density:** tables are comfortable-dense (36–40px rows, Label-size headers, mono data cells); the clock-in/clock-out surface is the one deliberately spacious view, with a single oversized primary action.
- **Breakpoints:** Tailwind v4 defaults — sm 640px, md 768px, lg 1024px, xl 1280px — applied as: single column below md, sidebar shell from md up, two-column form/detail arrangements from lg up. No custom breakpoints without recording them here first.

## Elevation & Depth

Flat, with tonal layering instead of shadows. The page (Cream) sits under panels (Parchment); panels are separated by 1px rules (Blush Tint for quiet divisions, Plum Mist for inputs and stronger edges). Nothing at rest casts a shadow — depth is read from the step between grounds, exactly as ink steps sit on a ledger page.

**Shadow Vocabulary:**

- `overlay` — `0 8px 24px rgba(40, 21, 26, 0.18)`: floating menus, popovers, dialogs, and drawers only. This is the sole shadow in the system; it is a prescribed token to add during the retint (no shadow tokens exist in code today), tinted with Plum Night so it reads as plum ink, never grey.

### Named Rules

**The Tonal, Not Shadowed Rule.** If an element needs to separate from the page at rest, give it Parchment and a 1px border — never a resting shadow, a blur, or a second border weight.

## Shapes

Ledger geometry: sharp where the hand acts, gently rounded where the eye rests. Interactive controls are square — the existing Button (`web/src/components/ui/button.tsx`) sets `rounded-none` explicitly, and this system keeps that as doctrine: buttons, inputs, table rows, and status tags have 0px corners. Containers follow the radius scale already defined in `web/src/styles.css` from `--radius: 0.625rem`: sm 6px (calc ×0.6), md 8px (×0.8), lg 10px (×1.0), applied to cards, panels, and dialogs only — never beyond lg anywhere in the app UI.

Borders are 1px solid everywhere: Blush Tint for internal rules, Plum Mist for input edges and panel outlines. Clipping follows the shape (overflow hidden on rounded panels); there is no pill-shaped chrome except avatar initials, which are circles by convention, not decoration.

### Named Rules

**The Sharp Hand, Soft Page Rule.** Anything a user presses or types into is square (0px); anything that merely contains content may round to md (8px) or lg (10px) — and nothing rounds past lg.

## Components

### Buttons

The ledger stamp: small, square, exact — label set in mono, pressed with a 1px settle. The one real component in code (`web/src/components/ui/button.tsx`, Base UI primitive, shadcn `base-lyra` styling): variants `default` (Plum Ink ground targeting Cream text; hover lightens toward Plum Hover), `outline` (Parchment ground, Plum Mist border), `secondary`, `ghost`, `destructive` (semantic red tint, label always adjacent), and `link`; sizes `xs` 24px, `sm` 28px, `default` 32px, `lg` 36px, plus `icon` sizes at the same heights. Default shape is 0px radius, height 32px, horizontal padding 10px, Label typography, 16px icons (Phosphor, per `web/components.json`). States: hover lightens the ground one step (Plum Ink → Plum Hover for primary); `focus-visible` draws a 1px Mauve ring at 50% with a Mauve border — in the retint the ring token resolves to Mauve so focus is visible on both Cream and Plum Ink grounds; active presses translate 1px down (already in code); disabled drops to 50% opacity with pointer events off; `aria-invalid` switches ring and border to destructive red. One primary action per view region, always the clock-in/out-class verb; destructive actions are never the primary style.

### Inputs

The ruled cell: a Parchment field with a 1px Plum Mist edge where a value is entered exactly once. No input component exists in code yet; canonical spec from tokens: 32px height, 0px radius, 10px horizontal padding, Body typography for free text and Mono (Label) for dates, times, and numbers. Focus shows the Mauve ring; error adds destructive border plus a text message — never red alone.

### Cards and Panels

The pasted-in page: a Parchment sheet on the Cream ground with a 1px Blush Tint edge and md radius, no resting shadow. Canonical padding 16px; titles in Title mono, body in sans. Use for summaries, balances, and grouped details — never as a card-inside-a-card stack on desktop data views.

### Navigation

The bound edge: a solid Plum Ink sidebar with Cream mono labels, Blush used sparingly for the active item's fill (Plum Deep text on Blush) or indicator, and Mauve reserved for hover grounds (white text). Nav labels are Label mono, uppercase only where the shadcn menu tokens already imply density; icons are Phosphor at 16px. On mobile it collapses to a top bar in the same Plum Ink ground — the identity survives the breakpoint.

### Status Tags

The day's verdict, stamped in mono: small square tags with a Label text that always names the state in words. Canonical mapping from the plum ramp — `present`: Plum Deep on Blush Tint; `late`: white on Mauve; `on_leave`: Plum Deep on Blush; `holiday`: Plum Ink on Parchment with Plum Mist border; `incomplete`: Plum Ink on Cream with a dashed Plum Mist border; `absent`: destructive text with icon and label (red carries the alarm, the word carries the meaning); `locked`: Cream on Plum Ink. Color is redundant encoding only; the word is the information.

### Data Tables

The ledger itself: full-width ruled tables, Blush Tint header ground, Label mono headers in Plum Deep, Body sans for names and prose cells, Mono for every time, duration, count, and amount cell. Rows are 36–40px with 1px Blush Tint rules; numbers right-align in mono so columns total cleanly; the selected row takes a Blush ground with Plum Deep text. No zebra striping, no resting shadows, no rounded table chrome — the rule lines do the work.

## Do's and Don'ts

### Do:

- **Do** set Cream (#F7EEE5) as the page ground and Parchment (#FBF7F3) as the panel ground in light mode, with Plum Ink (#713B4B) carrying primary actions, headings, and normal-size text (7.54:1 on Cream).
- **Do** use Mauve (#A65F70) for large/bold text, icons, borders, focus rings, and state fills — and white text when Mauve is the fill (4.67:1).
- **Do** reserve Blush (#DDAEAD) and Blush Tint (#EACEC9) for fills, header grounds, badges, and hairlines, with Plum Deep (#492631) text on them (6.69:1).
- **Do** set every time, duration, count, status, and total in JetBrains Mono Variable, and every sentence of prose in the system sans stack.
- **Do** keep controls square (0px), containers at 6–10px radius, borders at 1px, and resting surfaces shadowless with tonal steps instead.
- **Do** lay out data views full-width under a Plum Ink sidebar, cap prose measures near 42rem, and follow the 4px spacing scale (4/8/16/24/32/48px).
- **Do** encode attendance status as a mono text label first and a color second, using the Status Tags mapping above.

### Don't:

- **Don't** introduce neutral greys, blues, or new hues into the interface — the ramp is plum, mauve, blush, and cream, with semantic red reserved for destructive/error states only.
- **Don't** set body copy or small labels in Mauve on Cream (4.08:1) or in Plum Mist (#936872) on Cream — both fail AA for normal text.
- **Don't** put Mauve or Cream text on Blush fills, or use Blush as a text or icon color on Cream.
- **Don't** set prose in JetBrains Mono, punch rounded pills into buttons, or round any container past 10px — mono is for data and headings, square is for anything pressed.
- **Don't** add resting drop shadows, glass/blur surfaces, gradients, or zebra striping to tables; separation is tonal grounds plus 1px rules.
- **Don't** center narrow forms as floating cards on desktop, invent breakpoints outside the Tailwind defaults, or use spacing values off the 4px scale.
- **Don't** rely on color alone for status, error, or selection — every tinted state also carries its word, icon, border, or fill difference in the label.
