# Visual System for Logistics Operations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Establish shared design tokens and deliver **Listar Controles** as a readable, accessible, responsive reference screen.

**Architecture:** Keep MUI and Tailwind, with `styles/design-tokens.json` as their shared source. Apply the tokens to shared UI primitives and the existing layout, then update the controls list while preserving existing API behavior, permissions, filters, and actions. Add only a backward-compatible optional status filter to the existing list endpoint.

**Tech Stack:** Next.js Pages Router, React, TypeScript, MUI 5, Tailwind CSS 4, Node `assert`, `ts-node`.

**Spec:** `docs/superpowers/specs/2026-11-17-sistema-visual-operacao-logistica-design.md`

## Global Constraints

- Use `#1976D2` as the canonical primary blue.
- Keep body copy at 14–16 px, headings at 24–28 px, and small labels at 12 px or larger.
- Use 8–12 px component radii, solid surfaces, discreet borders, restrained shadows, and short transitions.
- Keep MUI and Tailwind; add no dependencies or styling-library migration.
- Use the existing MUI `lg` breakpoint, 1,200 px, for table/card presentation.
- Keep note and driver filters separate; keep responsible and result-limit filters under **Mais filtros**.
- Persist only the explicit desktop sidebar preference; keep mobile drawer state transient.
- Preserve existing API response shapes/defaults, permissions, business rules, and unrelated/conflicted workspace files; the only API extension is the optional status filter for the controls list.
- Implement in a new isolated worktree based on `fix/controles-notas-20261117`.

## Review Focus

- **Token parity:** Tailwind and MUI must consume the same canonical color, type, and radius values; pin this in Task 1's test asserting both exported configurations against the token source.
- **Small labels:** compact `StatCard` labels must render at 12 px or larger; pin this in Task 2's rendered-markup test and verify the computed size in the browser.
- **Modal keyboard behavior:** Escape closes, Tab remains contained, and closing restores focus while legacy props still work; pin semantics in Task 3's render test and keyboard behavior in its browser check.
- **Sidebar preference:** hover and idle time must not change desktop state, while explicit preference survives reload and mobile state does not; pin storage behavior in Task 4's helper test and interaction behavior in its browser check.
- **Filter and responsive behavior:** status maps to the correct server query, note/driver remain independent, and all actions work at 390 px and 1,200 px; pin query behavior in Task 5's API test and breakpoint behavior in Task 6's browser checks.

---

### Task 1: Unifying MUI and Tailwind tokens

**Files:**
- Create: `styles/design-tokens.json`
- Modify: `tailwind.config.js`
- Modify: `styles/theme.ts`
- Modify: `styles/globals.css`
- Test: `tests/design-tokens.test.ts`

**Interfaces:**
- Consumes: none.
- Produces: JSON tokens for `colors.primary.main` (`#1976D2`), `colors.success.main` (`#10B981`), `colors.warning.main` (`#F59E0B`), `colors.error.main` (`#EF4444`), `colors.info.main` (`#3B82F6`), neutral surfaces/text (`#F8FAFC`, `#FFFFFF`, `#1E293B`, `#64748B`), Inter, spacing, radii (8 px controls, 12 px cards), and elevation. `styles/theme.ts` and `tailwind.config.js` both import these values; the existing MUI `lg` breakpoint remains 1,200 px.

- [ ] **Step 1: Write the failing token-parity test.** Assert MUI's primary, semantic, and neutral colors and Tailwind's matching color entries equal the shared JSON values; assert both configurations use its font and radius values.
- [ ] **Step 2: Run `npx ts-node -r tsconfig-paths/register tests/design-tokens.test.ts`.** Expected: FAIL because the shared token file and/or aligned values do not yet exist.
- [ ] **Step 3: Create `styles/design-tokens.json` and make MUI, Tailwind, and global styles consume it.** Use `#1976D2` for primary, solid white surfaces on a very light gray background, graphite text, semantic green/amber/red/blue states, Inter, 8–12 px radii, and the spec's typography and spacing scale. Remove duplicate primary-blue values from the touched foundation.
- [ ] **Step 4: Run `npx ts-node -r tsconfig-paths/register tests/design-tokens.test.ts`.** Expected: PASS with both styling systems matching the same token values.
- [ ] **Step 5: Commit the token foundation.**

### Task 2: Refreshing shared cards and statistics

**Files:**
- Modify: `styles/theme.ts`
- Modify: `components/ui/StatCard.tsx`
- Test: `tests/stat-card.test.ts`

**Interfaces:**
- Consumes: Task 1's shared token source.
- Produces: existing MUI card/button and `StatCard` APIs with aligned solid surfaces, discreet borders, short non-translating hover feedback, and compact labels of at least 12 px.

- [ ] **Step 1: Write the failing `StatCard` rendering test.** Render a compact card without trend text and assert its label uses a 12 px-or-larger typography class; render a normal card and assert its title/value remain present.
- [ ] **Step 2: Run `npx ts-node -r tsconfig-paths/register tests/stat-card.test.ts`.** Expected: FAIL on the existing compact label class.
- [ ] **Step 3: Align shared MUI card/button overrides in `styles/theme.ts` and update `StatCard.tsx`.** Remove card lift/scale effects, keep visible focus and hover states, and raise the compact label to at least 12 px without changing the component's props.
- [ ] **Step 4: Run `npx ts-node -r tsconfig-paths/register tests/stat-card.test.ts`.** Expected: PASS for compact and normal card rendering.
- [ ] **Step 5: Commit the shared component refresh.**

### Task 3: Making the shared modal keyboard-accessible

**Files:**
- Modify: `components/ui/Modal.tsx`
- Test: `tests/modal-accessibility.test.tsx`
- Verify callers: `pages/admin/usuarios/index.tsx`, `pages/admin/motoristas/index.tsx`, `pages/admin/controles/index.tsx`, `pages/teste-assinatura.tsx`, `pages/separacao/index.tsx`, `pages/motoristas.tsx`

**Interfaces:**
- Consumes: Task 1's Tailwind tokens.
- Produces: the same `ModalProps` and close/back/footer/size behavior, plus a named `role="dialog"` with modal semantics, initial focus, focus containment, Escape close, and focus restoration.

- [ ] **Step 1: Write the failing render test.** Render an open modal and assert its dialog role, `aria-modal="true"`, and accessible name reference its title.
- [ ] **Step 2: Run `npx ts-node -r tsconfig-paths/register tests/modal-accessibility.test.tsx`.** Expected: FAIL because the current wrapper is a plain `div` without dialog semantics.
- [ ] **Step 3: Update `Modal.tsx` without changing its public props.** Add a unique title id, dialog semantics, initial focus, Tab focus containment, Escape handling, and restoration to the element that opened it. Preserve backdrop, close, back, footer, and sizing behavior.
- [ ] **Step 4: Run the render test and inspect every listed caller for unchanged prop compatibility.** Expected: PASS with no call-site API changes.
- [ ] **Step 5: In the browser, open representative modals with `onBack`, footer, and non-default size; verify keyboard-only focus, Tab/Shift+Tab containment, Escape close, and focus return.** Expected: all behaviors work without changing existing caller actions.
- [ ] **Step 6: Commit the modal accessibility change.**

### Task 4: Keeping the desktop sidebar preference explicit

**Files:**
- Modify: `components/layout/AppLayout.tsx`
- Create: `components/layout/sidebar-preference.ts`
- Test: `tests/sidebar-preference.test.ts`

**Interfaces:**
- Consumes: existing storage key `app_layout_sidebar_collapsed`.
- Produces: `readSidebarCollapsed(storage)` and `writeSidebarCollapsed(storage, collapsed)` helpers; desktop state is initialized from and saved to local storage, while the mobile drawer remains transient.

- [ ] **Step 1: Write helper tests.** Assert a missing key defaults to collapsed, stored `'0'` restores expanded state, stored `'1'` restores collapsed state, and writes use those exact values.
- [ ] **Step 2: Run `npx ts-node -r tsconfig-paths/register tests/sidebar-preference.test.ts`.** Expected: FAIL because the helper does not exist.
- [ ] **Step 3: Add the typed preference helpers and update `AppLayout.tsx`.** Hydrate the desktop preference before persisting it; remove hover-only expansion and the 30-second auto-close timer. Keep the explicit desktop toggle and independent mobile open/dismiss behavior.
- [ ] **Step 4: Run the helper test.** Expected: PASS for missing, expanded, collapsed, and write cases.
- [ ] **Step 5: In the browser, verify hover and idle time do not change desktop preference, explicit toggle survives reload, and mobile drawer opens/closes without persisting its state.**
- [ ] **Step 6: Commit the sidebar behavior change.**

### Task 5: Updating the controls list and status filtering

**Files:**
- Modify: `components/ListarControlesContent.tsx`
- Modify: `pages/api/controles/index.ts`
- Test: `tests/controle-listagem-api.test.ts`

**Interfaces:**
- Consumes: Tasks 1–4's tokens and shared component behavior.
- Produces: list query parameter `status` with values `all`, `in_progress`, or `finalized`; `all` leaves `finalizado` unconstrained, `in_progress` maps to `finalizado: false`, and `finalized` maps to `finalizado: true`.

- [ ] **Step 1: Extend the existing API test.** Assert each status maps to the expected Prisma `where.finalizado`; assert invalid status returns 400 without querying Prisma; assert note and driver filters still independently map to their existing fields.
- [ ] **Step 2: Run `npx ts-node -r tsconfig-paths/register tests/controle-listagem-api.test.ts`.** Expected: FAIL because the endpoint does not validate or map `status`.
- [ ] **Step 3: Add validated status filtering to `pages/api/controles/index.ts`.** Preserve existing defaults, pagination, date/carrier/responsible filters, and malformed-query handling.
- [ ] **Step 4: Run the API test.** Expected: PASS for all status mappings, invalid input, and independent note/driver filters.
- [ ] **Step 5: Update the list UI.** Keep one page title and **Criar controle** action; retain distinct note and driver filters and visible date/carrier filters; add **Todos**, **Em andamento**, and **Finalizados** choices; place responsible and limit under **Mais filtros**; preserve pagination, permissions, and row actions.
- [ ] **Step 6: Add the card presentation below 1,200 px and retain the table at/above 1,200 px.** The mobile card exposes control identity, date, driver, carrier, notes, status, and grouped actions; remove the forced 1,100 px width and retain the existing contextual delete confirmation identifying the control and stating notes/orders are preserved.
- [ ] **Step 7: Run `npx ts-node -r tsconfig-paths/register tests/controle-listagem-api.test.ts` and the existing controls-list regression tests.** Expected: PASS with existing filter, permissions, and action behavior preserved.
- [ ] **Step 8: Commit the controls-list update.**

### Task 6: Verifying the integrated reference screen

**Files:**
- Verify: `styles/theme.ts`, `styles/globals.css`, `components/ui/StatCard.tsx`, `components/ui/Modal.tsx`, `components/layout/AppLayout.tsx`, `components/ListarControlesContent.tsx`, `pages/api/controles/index.ts`

**Interfaces:**
- Consumes: completed Tasks 1–5.
- Produces: verified desktop, tablet, mobile, keyboard, and reduced-motion behavior for the first visual-system delivery.

- [ ] **Step 1: Run focused test scripts.** Run `npx ts-node -r tsconfig-paths/register` for `tests/design-tokens.test.ts`, `tests/stat-card.test.ts`, `tests/modal-accessibility.test.tsx`, `tests/sidebar-preference.test.ts`, and `tests/controle-listagem-api.test.ts`; expected: all PASS.
- [ ] **Step 2: Run `npm run build`.** Expected: Next.js production build succeeds; report any unrelated baseline failure separately rather than weakening checks.
- [ ] **Step 3: Verify the controls screen in a browser at 390, 768, 1,199, 1,200, and 1,440 px.** Expected: cards below 1,200 px, table at/above 1,200 px, no forced horizontal table width on mobile, clear filters, grouped actions, and contextual delete confirmation.
- [ ] **Step 4: Verify status filters, separate note/driver searches, permissions, and pagination against existing behavior.** Expected: each status returns the correct controls and existing filters/actions remain functional.
- [ ] **Step 5: Verify keyboard operation and reduced motion.** Expected: modal focus/escape/return behavior works; focus indicators remain visible; reduced-motion mode avoids nonessential animation.
- [ ] **Step 6: Review the final diff for unrelated files and preserve all pre-existing worktree changes.**
