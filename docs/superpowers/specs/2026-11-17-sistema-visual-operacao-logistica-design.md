# Design: Visual system for logistics operations

## Intent

Establish a sober, consistent interface for day-to-day logistics work. Improve
scanability, keyboard use, responsive behavior, and clarity of actions without
changing operational rules or replacing the existing UI libraries.

The first delivery is the shared visual foundation and **Listar Controles** as
the reference screen. **Criar Controle** and **Notas** follow in a later
delivery; dashboards, orders, and reports remain a subsequent rollout.

## Goals

- Use one shared source for color, typography, spacing, radius, and elevation
  tokens in MUI and Tailwind.
- Prefer solid surfaces, discreet borders, restrained shadows, and short
  transitions; honor reduced-motion preferences.
- Keep operational text readable: body copy 14–16 px, headings 24–28 px, and
  small labels no smaller than 12 px.
- Make the custom modal usable by keyboard and assistive technology.
- Keep sidebar state until the user explicitly changes it.
- Make the controls list scannable on desktop and usable on narrow screens.
- Preserve current APIs, filters, permissions, actions, and business behavior.
- The status shortcuts may add a backward-compatible optional filter to the
  existing controls-list endpoint; existing calls and response shapes remain
  unchanged.

## Non-goals

- Migrating the application from MUI or Tailwind to a single library.
- Redesigning **Criar Controle** and **Notas** in this first delivery.
- Redesigning dashboards, orders, or reports in this first delivery.
- Changing data models, existing API response shapes/defaults, permissions, or
  operational workflows. The only API extension in this delivery is the
  optional status filter required by the controls-list shortcuts.
- Making unreviewed changes to unrelated or conflicted workspace files.

## Approaches

1. **Shared tokens for MUI and Tailwind — selected.** Keep both libraries and
   make them consume one token source. This removes color and scale drift with
   limited migration risk and creates a pattern for later screens.
2. **Tune each library separately.** Smaller initial change, but values can
   diverge again and continue to create inconsistent UI.
3. **Migrate to one styling library.** Stronger theoretical uniformity, but
   substantially expands scope and regression risk without improving this
   first reference screen enough to justify the cost.

## Visual direction

- Canonical primary blue: `#1976D2`, retaining the color already used by the
  MUI controls list; align Tailwind to it.
- Use white surfaces on a very light gray background, graphite text, and
  consistent semantic green, amber, red, and blue states.
- Keep Inter. Use 8–12 px component radii, consistent control heights, solid
  buttons, restrained borders, and no card lift/scale on hover.
- Use one page title and a clear primary action in the page header.

## First-delivery behavior and layout

### Shared foundation

- Create a token source consumable by both the CommonJS Tailwind config and the
  TypeScript MUI theme; avoid adding dependencies.
- Align MUI and Tailwind colors, typography, spacing, radii, and interaction
  states to the same values.
- Apply token alignment globally through the existing theme/config; the detailed
  component and layout refresh in this delivery is limited to shared primitives
  and **Listar Controles**. Other pages may inherit the token adjustments, but
  their individual layouts are deferred to later rollout stages.
- Simplify shared button/card treatments so hover indicates state without
  moving or enlarging the component.
- Increase `StatCard` labels to at least 12 px, including its compact size.
- Give the custom `Modal` dialog semantics, an accessible name, initial focus,
  Tab focus containment, Escape handling, and focus restoration to the opener.
  Preserve its existing `onBack`, footer, and close behavior.
- Remove hover-only expansion and inactivity-based sidebar closing. Persist the
  explicit open/collapsed choice. Keep the mobile drawer operable by its
  explicit toggle and normal dismissal controls.

### Listar Controles reference screen

- Keep the title and **Criar controle** action together at the top.
- Group the existing search and filters into a wrapping toolbar; expose common
  status filters as quick choices and keep less-used filters secondary.
- Keep the desktop table's actions grouped on the same row.
- Keep the note and driver filters separate to preserve their current query
  semantics. Keep date and carrier filters visible; place responsible and
  result-limit filters in **Mais filtros**.
- Add quick status choices for **Todos**, **Em andamento**, and **Finalizados**.
- Remove the forced 1,100 px table width on narrow viewports. Use a dedicated
  card presentation below 1,200 px with the control identity, date, driver,
  carrier, notes, status, and a clear action group. Retain the table at and
  above the existing MUI `lg` breakpoint.
- Keep status colors semantic and use stable, non-decorative table headers.
- Keep deletion confirmation contextual: identify the control and explain that
  its notes and orders will be unlinked and preserved.
- Preserve existing filtering, pagination, permissions, dialogs, and API calls.

Example desktop hierarchy:

```text
Controles de carga                         [+ Criar controle]
[Nota fiscal] [Motorista] [Período] [Transportadora]
[Todos] [Em andamento] [Finalizados]       [Mais filtros]
Controle | Data | Motorista | Transportadora | Notas | Status | Ações
```

On mobile, each control becomes a compact card; the key status and actions
remain visible without horizontal table scrolling.

## Constraints and implementation calls

- The project currently has modified files and unresolved catalog conflicts.
  Implement in an isolated feature worktree and do not resolve or include
  unrelated changes.
- Keep existing MUI and Tailwind usage; no dependency or API migration.
- The controls list currently uses MUI dialogs, which already provide the
  dialog interaction model. Apply the shared visual tokens there; improve the
  custom Tailwind `Modal` independently without replacing those dialogs.
- The custom `Modal` is used across multiple pages. Keep its existing prop API
  and preserve back, close, footer, and size behavior for every caller.
- Common filters follow the provided layout: note, driver, date, carrier, and
  status. Keep responsible and result-limit filters available under
  **Mais filtros**.
- Persist desktop sidebar expansion only. Mobile drawer state remains
  transient and closes through its normal toggle/dismissal behavior.
- Use the existing MUI `lg` breakpoint (1,200 px) for the controls table/card
  presentation switch, so common tablet widths do not inherit the 1,100 px
  table requirement.
- Existing controls behavior takes precedence over visual simplification.

## Acceptance criteria

1. MUI and Tailwind read primary, semantic, neutral, typography, and radius
   tokens from the same source; no duplicate primary-blue literals remain in
   the touched foundation.
2. Compact `StatCard` labels render at 12 px or larger.
3. The custom modal supports keyboard-only open, navigation, Escape close,
   and focus return, with an accessible dialog name; existing callers retain
   their back, close, footer, and sizing behavior.
4. Desktop sidebar expansion does not change on hover or timer; explicit
   preference persists across reloads. Mobile drawer remains transient.
5. At desktop widths, filters remain clear and row actions stay grouped.
   At 390 px, the controls list uses cards without a forced 1,100 px table;
   at 1,200 px and above it uses the table, with each record's core information
   and actions usable at both sizes.
6. Delete confirmation identifies the selected control and states that notes
   and orders are preserved.
7. Existing control filtering, permissions, and actions continue to work.
8. Verify at desktop, tablet, and 390 px mobile widths, plus keyboard and
   reduced-motion behavior.

## Rollout

1. Shared tokens and primitives, then **Listar Controles** as the first
   integrated reference.
2. Apply the validated pattern to **Criar Controle** and **Notas**.
3. Roll out to dashboards, orders, and reports after the main workflow is
   validated.
