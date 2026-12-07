---
name: reports-redesign-design-doc
description: Design document for the Reports Page and Report Viewer redesign
metadata:
  type: project
---

# Reports Page and Report Viewer Redesign Design Doc

## Intent & Why
The current reports page (`src/components/reports-page.tsx`) and its associated CSS in `src/app/globals.css` are functional but lack visual polish, hierarchy, and a distinctive "Refined Ag-Tech Executive" aesthetic. Farm managers and executives need to generate, review, schedule, and inspect detailed operational and financial reports with exceptional clarity, high data density, elegant badge states, clear metric cards, and a cohesive design system that feels bespoke and professional.

## Goals
1. Establish a gorgeous "Refined Ag-Tech Executive" design system for the reports module (rich forest greens `#1b4d3e`, warm neutral backgrounds, crisp typography, subtle borders, tactile buttons, and polished empty/loading states).
2. Redesign the report tabs, generated reports list table, report schedule list table, and the report generation & scheduling modals.
3. Completely elevate the Report Detail view (`ReportDataView`, `ReportDataSection`, `ReportDataTable`) into structured metric grids and executive summary cards with clear financial/operational formatting.
4. Ensure full keyboard accessibility, modal dialog layering, responsive behavior, and robust error/loading handling.

## Non-Goals
- Changing backend API endpoints or DB schemas (unless required for display fixes).
- Modifying other pages outside reports and globals.css layout support.

## Approaches Considered
1. **Editorial Broadsheet**: Serif headings, newspaper columns, hairline borders. (Rejected in favor of Refined Ag-Tech Executive for better dashboard data density and readability).
2. **Dark Mode Command Center**: Neon accents on dark slate. (Rejected as farms/ag-tech products require crisp, high-clarity daylight visibility and calm natural tones).
3. **Refined Ag-Tech Executive (Selected)**: Deep forest green palette, organic warm cards, elegant typography, structured data sections, polished badges.

## Detailed Plan
1. Update `src/app/globals.css` with dedicated report CSS classes (`.reports-page`, `.reports-tabs`, `.reports-table`, `.report-card`, `.report-detail-dialog`, `.metric-card`, etc.) matching the Refined Ag-Tech Executive aesthetic.
2. Refactor `src/components/reports-page.tsx` to use the new layout structure, enhanced table layouts, interactive filtering/searching (if applicable), polished modals, and beautifully formatted metrics.
3. Test build / verify functionality.
