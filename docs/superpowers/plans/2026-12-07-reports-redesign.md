# Reports Page and Report Viewer Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign the reports page (`src/components/reports-page.tsx`) and global styles (`src/app/globals.css`) to implement a Refined Ag-Tech Executive aesthetic with rich forest green accents, refined typography, high-density data tables, polished status badges, and an elevated Report Detail view.

**Architecture:** We will update `src/app/globals.css` with structured utility and component classes for reports, tables, metric grids, and dialogs. Then we will refactor `src/components/reports-page.tsx` to render professional executive layouts, responsive tabs, clean modals, and clear formatted data sections.

**Tech Stack:** Next.js, React (TypeScript), CSS (Tailwind + Custom Ag-Tech Executive classes).

**Spec:** `docs/superpowers/specs/2026-12-07-reports-redesign-design.md`

## Global Constraints
- Color palette: Deep forest green (`#1b4d3e`, `#243f33`), warm cream/slate backgrounds, crisp typography.
- Accessibility: Focus states (`outline: 3px solid #83a889`), proper ARIA labels on modals and buttons.
- Currency / number formatting: KES formatting for financial metrics, 2 decimal places for percentages and quantities.

## Review Focus
1. **Modal focus trap & layering:** Ensure `<dialog>` elements properly open/close and maintain focus order.
2. **Empty / missing report data:** Graceful rendering when objects or arrays in JSON report data are empty.
3. **Table column overflow:** Horizontal scrolling wrapper for wide financial/operational data tables.
4. **Data completeness tones:** Correct badge tone mapping (`complete`, `partially_complete`, `provisional`, `unavailable`, `reconciliation_required`).
5. **Responsive layout on mobile:** Stacking page actions and metric cards gracefully on smaller viewports.

---

### Task 1: Add Refined Ag-Tech Executive CSS Styles to `src/app/globals.css`

**Files:**
- Modify: `src/app/globals.css`

**Interfaces:**
- Consumes: None (CSS classes)
- Produces: CSS classes for `.reports-page`, `.reports-tabs`, `.reports-table`, `.report-card`, `.report-detail-dialog`, `.report-metric-grid`, `.badge-*`, etc.

- [ ] **Step 1: Add report styling variables and classes to `src/app/globals.css`**

Add comprehensive styling for the reports page, tables, tabs, metric cards, and dialogs at the bottom of `src/app/globals.css`.

- [ ] **Step 2: Verify CSS builds successfully**

Run: `npm run build` (or check compilation)
Expected: No CSS syntax errors.

- [ ] **Step 3: Commit**

```bash
git add src/app/globals.css
git commit -m "style: add refined ag-tech executive styles for reports page"
```

---

### Task 2: Refactor `src/components/reports-page.tsx` with Refined Layout and Components

**Files:**
- Modify: `src/components/reports-page.tsx`

**Interfaces:**
- Consumes: `src/app/globals.css`
- Produces: Polished `ReportsPage` component with executive header, clean tabs, gorgeous table views, and structured Report Detail modal.

- [ ] **Step 1: Update report header, tabs, tables, and detail modal in `src/components/reports-page.tsx`**

Rewrite `src/components/reports-page.tsx` to use the new CSS classes, improved spacing, clear typography, and structured metric rendering.

- [ ] **Step 2: Build and verify component rendering**

Run: `npm run build`
Expected: Clean compilation with no TypeScript errors.

- [ ] **Step 3: Commit**

```bash
git add src/components/reports-page.tsx
git commit -m "refactor: redesign reports page with ag-tech executive aesthetic"
```
