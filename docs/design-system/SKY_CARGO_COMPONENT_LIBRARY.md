# SKY CARGO — Component Library

Inventory of the reusable UI components **as implemented** (commit `9c51424`). Every entry gives: source file, anatomy, variants, states, responsive behaviour, and the exact classes/values in use. Colours are always CSS variables (values in `SKY_CARGO_DESIGN_TOKENS.json`). Business names (shipment, load, driver…) appear only where a component is domain-specific; generic equivalents are noted.

Legend: **Reuse** = ready to lift as-is (only depends on tokens + `cn`); **Adapt** = depends on app data/hooks; **Domain** = shipping-specific, reuse the pattern only.

---

## 1. Foundations used by every component

| Helper | Source | What it does |
|---|---|---|
| `cn(...)` | `src/lib/cn.ts` | joins class names |
| `chipVars(family, strong?)` | `src/lib/accents.ts` | sets `--chip-fg/-bg/-border/-solid/-glow/-grad` for an accent family |
| `cardAccentVars(family)` | `src/lib/accents.ts` | sets `--card-accent`, `--metric-accent-glow`, `--row-accent`, `--section-accent`, `--lifecycle-accent` |
| `accentGradient(family)` | `src/lib/accents.ts` | returns `var(--accent-{family}-grad)` |
| `AccentFamily` | `src/lib/accents.ts` | `'ops' | 'transport' | 'delivery' | 'finance' | 'system' | 'success' | 'warning' | 'danger' | 'neutral'` |
| `useChartColors()` | `src/hooks/useChartColors.ts` | chart tokens as plain colours, refreshed on theme change |
| `useCountUp(target, 650)` | `src/hooks/useCountUp.ts` | animated number, easeOutCubic, skipped under reduced motion |
| `useCardSpotlight()` | `src/hooks/useCardSpotlight.ts` | one document listener writing `--mx/--my` on the hovered `.ui-card` |
| `useFocusTrap(open)` | `src/lib/useFocusTrap.ts` | focus containment for overlays |

---

## 2. Actions

### Button — Reuse — `src/components/ui/Button.tsx`
Base: `inline-flex items-center justify-center border font-semibold whitespace-nowrap`, transition background/border/color/transform/opacity/shadow 150ms `--ease-hover`, focus outline 2px brand offset 2, disabled `opacity-50 cursor-not-allowed` (no lift). Optional `icon` (nudges −1px on hover) and `loading` (spinner `Loader2 animate-spin`, button disabled).

| Size | Height | Padding | Text | Gap | Radius |
|---|---|---|---|---|---|
| `sm` | `--control-height-sm` 34px | `px-3` | 12px | 6px | `--radius-sm` 8px |
| `md` (default) | `--control-height` 40px | `px-4` | 13px | 8px | `--radius-md` 11px |
| `lg` | `--control-height-lg` 46px | `px-5` | 14px | 8px | 11px |

| Variant | Rest | Hover | Active |
|---|---|---|---|
| `primary` (default) | border `--action-border`, text `--color-on-action`, bg `linear-gradient(180deg, --action-from, --action-to)`, shadow `inset 0 1px 0 rgba(255,255,255,.1), --shadow-sm` | gradient `--action-hover-*`, shadow `inset 0 1px 0 rgba(255,255,255,.14), 0 8px 18px -8px rgba(13,22,40,.5)`, `-translate-y-px` | `translate-y-0 scale-[0.985]` |
| `secondary` | `--color-surface` bg, `--color-text-secondary`, `--color-border`, `--shadow-xs` | `--color-surface-hover`, border strong, text primary, `--shadow-sm`, −1px | scale .99 |
| `tertiary` | transparent, `--color-brand-link` | `--color-info-bg` + `--color-info-border` | scale .99 |
| `danger` | gradient `--color-danger → --color-danger-hover`, text `--color-on-danger` | red glow shadow, −1px | scale .985 |
| `ghost` | transparent, text secondary | `--color-surface-muted`, text primary | scale .99 |

Add `.sc-sheen` to any filled button for the light-sweep hover (used on sign-in and drawer save).

### IconButton — Reuse — same file
Square `--control-height-sm` (34px), radius 11px, 1px border, active `scale-[0.94]`. Tones: `plain` (muted → surface-muted on hover), `bordered` (surface + border + xs shadow), `danger` (→ danger tint). Glyph motion: `scale` (1.1) or `rotate` (18°). **Requires `label`** → used as `aria-label` and (by default) a tooltip.

---

## 3. Surfaces

### Card / CardHeader / SectionHeading — Reuse — `src/components/ui/Card.tsx`
`<Card variant accent accentEdge selected>` maps to CSS classes:

| Variant | Classes |
|---|---|
| `standard` | `ui-card min-w-0` |
| `metric`, `financial`, `operational`, `warning` | `ui-card ui-card-metric` (sheen background; overflow hidden) |
| `interactive` | `ui-card ui-card-interactive` (hover −3px, blue-tinted shadow, 2px accent line) |
| `highlighted` | `ui-card-dark` (hero gradient, white text, 7s sheen) |
| `inset` | `ui-inset` |
`accentEdge` → `.ui-card-accent` (2px lit line along the top, brightens and spans full width on hover). `selected` → `.ui-card-selected` (accent border + 1px ring + hover shadow).
`CardHeader` (title `.section-title`, 12px muted subtitle, optional icon chip md, actions right; `bordered` uses `.panel-head`: padding 1rem 1.25rem, bottom border soft). `SectionHeading` = `.section-eyebrow` label + optional action.

`.ui-card` spec: radius 16px, 1px `--color-border`, background `radial-gradient(520px circle at var(--mx) var(--my), var(--card-spot), transparent 42%), linear-gradient(180deg, --color-surface 0%, --color-surface-muted 260%)`, shadow `--shadow-card, inset 0 1px 0 --card-edge`.

### Dashboard Panel — Adapt — `function Panel` in `src/pages/Dashboard/DashboardPage.tsx`
`ui-card flex flex-col overflow-hidden`; header `px-5 pt-4 pb-3`: **solid** icon chip md + `.section-title` + 12px subtitle, actions on the right; body slot. The newest (preferred) section-card header pattern.

### IconChip — Reuse — `src/components/ui/IconChip.tsx`
Props: `icon`, `family`, `size sm|md|lg|xl` (26/34/42/52px; glyph 14/17/19/24px), `motion none|lift|tilt|nudge`, `solid`, `strong`. See design system §5 for CSS.

---

## 4. Data display

### StatCard (KPI tile) — Reuse — `src/components/ui/StatCard.tsx`
Anatomy: `ui-card ui-card-metric sc-kpi` · lit top line (`.sc-kpi-line`) · row: **solid** icon chip md + label (12.5px/600 secondary, truncated) · value (`.metric-value` 2rem; steps down for long strings: ≤7 chars default, ≤10 → 1.3/1.6rem, ≤13 → 1.1/1.3rem, else .98/1.1rem) — numbers count up · optional hint (11.5px muted, 1 line) · optional `share` ring (RingGauge 50px, stroke 5, % inside) · optional `trend` sparkline (bottom-right, 60% width, opacity .5).
Props: `label, value, icon, accent|iconVariant('blue'|'green'|'yellow'), hint, interactive, selected, trend, share, shareLabel`. Padding `p-4 sm:p-5`, gap 12px. Rule in source: `trend`/`share` must be real data.

### FinancialStatCard — Reuse — same file
Label + 1.5rem/800 display value + pill "change" chip (`positive` success tint / `negative` danger / `neutral`). `variant="highlight"` renders on `ui-card-dark`. (Exported; the dashboard now renders its finance strip inline instead.)

### Dashboard KpiCard — Adapt — `DashboardPage.tsx`
Interactive `ui-card` button: solid chip + label + top-right `ArrowUpRight` (moves diagonally on hover) · 2.1rem/800 value · right-side visual (ring or mini trend) · foot text 11.5px.

### ModuleInsight (overview band) — Reuse — `src/components/ui/ModuleInsight.tsx`
`ui-card sc-insight` with a corner glow (`.sc-insight-glow`). Three zones (stacked < lg, row ≥ lg):
1. **Title zone** (lg: 220px): solid chip + `.section-title` + subtitle; big total (2.2rem/800 display, count-up) + caption.
2. **Distribution**: `.sc-dist` bar (14px high, 3px gaps, pill, `--chart-track` background; parts grow 900ms; hovering one dims others to .55; active part gets a white inset ring; empty state is a striped bar) + legend **chips** (`.sc-chip`: 28px pill, dot, label, bold value, %; clickable chips act as filters, active = brand border + selected bg + 3px focus ring).
3. **Metrics** (lg: 240px, left divider): 2-col (1-col at lg) list of label (11px/600 muted) + value (15px/800 display; tones default/warning/danger/success); optional actions.
Props: `title, subtitle, icon, accent, total, totalLabel, segments[{key,label,value,color,onClick?,active?}], metrics[{label,value,tone?}], actions`.

### WorkflowStrip — Reuse — `src/components/ui/WorkflowStrip.tsx`
`ui-card p-3 sm:p-4`; ordered list of steps laid out as equal columns ≥ 640px and as a horizontal swipe row below (`auto-cols-[minmax(220px,1fr)]`). Step = 26px numbered circle (`.sc-flow-num`: outline by default, **current** = brand gradient + 4px focus ring, **done** = finance gradient + check) + title (13px/700) + optional count pill (warning tint when > 0 and not current) + hint (11.5px) + arrow when it links elsewhere. Current step tile: selected bg + accent border + glow. Short 2px connectors between steps. Optional note line (12px muted). Props: `steps[{key,label,hint?,count?,to?,current?}], note`.

### StatusBadge — Reuse — `src/components/ui/StatusBadge.tsx`
`.status-capsule` (24px pill, 11px/600, 1px border) with variant colours `neutral|info|success|warning|partial|danger` (bg/text/border/dot tokens). Leading glyph inferred from the label text (map in source, e.g. Active→CircleCheck, Delivered→CircleCheck, Failed→CircleX, Paid→Wallet, Pending Sync→CloudUpload…) else a 6px dot. `animateChange` plays `.status-morph` when the label changes.

### Money — Reuse — `src/components/ui/Money.tsx`
`inline-flex items-baseline gap-1.5 whitespace-nowrap`: amount + `.currency-chip` (16px high, 9.5px/700 uppercase, `--color-currency-chip-*`). Sizes: `sm` 12px, `md` 13px (default), `lg` 18px/−0.02em, `xl` `--type-kpi`/−0.03em. Polarity: `none` (default, text primary), `positive`/`negative` (`--color-positive/negative`), `auto` (negative when the value starts with "-").

### DocumentCode — Reuse — `src/components/ui/DocumentCode.tsx`
Code pill: `rounded-[--radius-xs] bg-[--color-surface-muted] font-bold tabular-nums tracking-[0.04em] ring-1 ring-inset ring-[--color-border]`; sizes `sm` 12px `px-1.5 py-0.5`, `md` 13px `px-2 py-0.5`, `lg` 15px `px-2.5 py-1`.

### AnimatedNumber / AnimatedMoney — Reuse — `src/components/ui/AnimatedNumber.tsx`
Count-up wrappers (650ms easeOutCubic; `en-US` grouping).

### Domain visuals — Domain — `src/components/ui/ShipmentVisuals.tsx`, `StatusStepper.tsx`
- `LifecycleRail`: 16×4px pill segments, gap 3px; done = accent at .45 opacity, current = 22px wide full accent.
- `MethodChip`: 22px chip with plane/ship icon (aqua family for one mode, cobalt for the other).
- `StatusStepper`: numbered horizontal stepper in a card (done = success tint + check, active = `--color-action`).
Generic equivalents: progress rail, mode chip, stepper.

### Tables — Reuse — `src/components/ui/DataTable.tsx` + `.ui-table` (`src/index.css`)
`DataTableShell` = `ui-card sc-table-shell overflow-hidden`; `DataTable` = horizontal scroller with edge fades (`.table-scroll` + JS edge detection) and an entrance animation replayed on `animateKey` change **without re-mounting** children.
`.ui-table`: separate borders, 13px tabular. Header: sticky, 46px, 10.5px/700/0.08em uppercase faint, `--color-surface-header` gradient, blur(8px). Cells: 54px min height, padding `.75rem 1.125rem`, soft bottom border; zebra rows 40% inset tint; **hover** = gradient from selected → hover colour + 3px inset rail in `--row-accent`; `.is-clickable` rows turn the first cell link-coloured; `.is-selected` rows tinted. `.col-numeric` right-aligned; `.col-actions` 2.75rem; `.cell-primary` 600, `.cell-secondary` 11px muted; `.row-actions` reveal on hover/focus (always on touch); codes/links never wrap. Typical row-action trigger: `IconButton` with `MoreHorizontal` opening `ActionMenu`.
**Not implemented:** column sorting (CSS exists, unused), sticky first column (CSS exists, unused).

### Pagination — Reuse — `src/components/ui/Pagination.tsx`
"Showing **x–y** of **n**" (12px) + 32px square buttons (radius 8px, 12.5px/700 tabular): current = primary gradient button look; others = surface + border + xs shadow; arrows nudge ±1px on hover; disabled .35.

### BulkActionBar — Reuse — `src/components/ui/BulkActionBar.tsx`
Appears when rows are selected: info-tinted bar (`--color-info-bg`, border `--color-brand-link`, radius 11px, `px-4 py-2.5`), count text 13px/600, actions, "clear" link right.

### EmptyState — Reuse — `src/components/ui/EmptyState.tsx`
Centered `px-6 py-16`: decorative backdrop (`.empty-deco`: 260px radial glow + 118px dashed rotated square) · xl icon chip (strong tint, glyph 22px stroke 1.75) · title 15px/700 · message 13px muted max-w-sm · optional action. Props: `icon, title, message, action, accent`.

### Skeletons — Reuse — `src/components/ui/Skeleton.tsx`
`CardSkeleton` (KPI tiles), `TableSkeleton` (header bar + rows), `DetailsSkeleton`, `PageSkeleton`; blocks use `.skeleton-pulse` shimmer; rows fade in with a 55ms stagger.

---

## 5. Inputs and filters

### FormField / FormSection / input classes — Reuse — `src/components/ui/FormField.tsx`
- `FormField`: label (12px/600 secondary, red `*` when required) → control → error (11px danger, `CircleAlert` 12px, `.field-error-in`) or hint (11px faint). Auto-links label to control id.
- `FormSection`: `ui-inset p-4` group with small chip + 12.5px/700 title + 11px description, children gap 14px.
- Exported class strings: **controlBase** = `w-full rounded-[--radius-md] border border-[--color-border] bg-[--color-surface] text-[13px] placeholder:text-[--color-text-faint] shadow-[--shadow-inset]`, hover border strong + hover bg, focus border `--color-brand-primary` + `--shadow-focus`, disabled muted bg .7. `inputClassName` (+ height 40px `px-3`), `textareaClassName` (`px-3 py-2.5`), `selectClassName` (+ `pr-8`).

### SearchInput — Reuse — `src/components/ui/SearchInput.tsx`
40px, radius 11px, `pl-9 pr-9`, leading search icon (changes colour on focus), clear "×" button when not empty, border turns `--accent-ops-border` when it has a value; native cancel button hidden.

### FilterSelect — Reuse — `src/components/ui/FilterSelect.tsx`
Uppercase 11px label + native `<select>` (selectClassName, min-width 120px, custom chevron).

### FilterToolbar — Reuse — `src/components/ui/FilterToolbar.tsx`
Row 1: SearchInput (max-w-sm/md) + actions + "Filters (n)" button (< lg) + "n active" pill + "Clear all". Row 2 (lg+): `.sc-filter-row` (dashed top border, filters as wrapping columns 160–300px). Below lg the filters open in a **bottom sheet** (rounded top 20px, max 85vh) with Clear/Apply. `embedded` removes the card chrome (used inside a table shell). Active filters tint the card border.

### Segmented — Reuse — `src/components/ui/Segmented.tsx`
`.segmented` recessed track (3px padding, radius 11px); items 28px, 12px/600; selected item = surface + xs shadow + 1px ring. `role="tablist"`.

### Tabs (status rail) — Reuse — `src/components/ui/Tabs.tsx`
Same rail as module tabs (`.sc-tabs sc-status-tabs`, width fits content) with sliding indicator; optional count badge per tab (active badge = brand gradient + white; others surface + 1px ring). `TabPanel` animates content with `.panel-enter`.

### ThemeSwitcher — Reuse — `src/components/theme/ThemeSwitcher.tsx`
34px icon button showing sun/moon; menu (w-60) with Light / Dark / System options and hints.

---

## 6. Overlays and feedback

### Modal — Reuse — `src/components/ui/Modal.tsx` (+ `ModalFooter.tsx`, `ConfirmModal.tsx`)
Portal to `body`, `.ui-modal-root` (fixed, z 1400, centred; `mobileSheet` aligns to bottom on phones). Panel: width `min(460px, 100vw−24px)` (wider via `className`), max-height 90dvh, radius/border/surface, `--shadow-modal`, `.modal-enter`. Header `.sc-overlay-head` (3px brand-gradient hairline on top, faint corner glow, inset→surface gradient) with display title 1.1rem/800 + description + close button; body `.dialog-stagger`; footer `.sc-overlay-foot` (glass + blur 14px). Backdrop `rgba(7,13,31,.45)` blur 3px. Focus trap + Escape. `ConfirmModal` = modal with 13px description and confirm/cancel.

### RightDrawer — Reuse — `src/components/ui/RightDrawer.tsx`
Portal, `.ui-drawer-root` z 1300. Panel slides from the right (`.drawer-panel-enter`, 360ms), full width on phones, 520px (640 `wide`) on tablet/desktop, left border + `--shadow-drawer`. Header `.sc-overlay-head` with display title 1.15rem/800 and 13px subtitle; scrolling body `px-4 py-5 sm:px-6`; optional glass footer. Built-in footer buttons: secondary + primary (`sc-sheen`, gradient, glow). Body locks page scroll; Escape closes; backdrop click guarded against accidental dismiss.

### ActionMenu / DropdownMenu — Reuse — `src/components/ui/ActionMenu.tsx`
Positioned in a portal (gap 8px from trigger, 12px viewport padding, z 1200). Surface: radius 16px, border, `p-1`, `--shadow-dropdown`. Items: 12.5px/500, `px-2.5 py-7px`, radius 8px, optional 14px icon; destructive items danger-coloured; separators soft.

### Tooltip — Reuse — `src/components/ui/Tooltip.tsx`
Shows after 120ms hover or on focus; `.tooltip-surface` (navy-800, 11.5px/500, max 240px, `--shadow-dropdown`, spring pop); sides top/bottom/left/right; `role="tooltip"` linked via `aria-describedby`.

### Toast — Reuse — `src/components/ui/Toast.tsx` (+ `showToast` in `AppProvider.tsx`)
Stack fixed top-centre on phones, top-right (24px) from `sm`, max-w-md, z 100. Toast: radius 16px, 1px border, `px-3.5 py-3`, 13px/500, `--shadow-lg`; variants `success|error|info` (status tint bg/border/text); 22px icon tile (strong tint, pops in); optional underlined action links; close ×; 2px timer bar shrinking over its life (4000ms; 8000ms with actions).

### SyncStatus — Adapt — `src/components/ui/SyncStatus.tsx`
30px pill with icon + 11px/600 text in 4 tones (online success, syncing aqua + spinning icon, pending warning, offline danger); clickable (lifts −1px).

### CommandPalette — Adapt — `src/components/search/CommandPalette.tsx`
Ctrl/⌘ K. Overlay z 70 (backdrop `rgba(7,13,31,.55)` blur 2px), panel max-w-xl, max-h `min(70vh,560px)`, placed at 10–12vh from top, `.modal-enter`; search row with icon + 14px input; result list (listbox) with empty/hint states.

### Staging gate / banner — Adapt (off-system) — `StagingGate.tsx`, `StagingBanner.tsx`
Plain Tailwind styling (slate/amber): gate card `max-w-sm rounded-xl border-amber-500 p-6`; banner = 6px amber bar fixed at the top + amber pill bottom-left "STAGING — test data only". Not themed (see Design System §9.2).

---

## 7. Charts and data visualisation

| Component | Type | Spec | Source |
|---|---|---|---|
| `MoneyFlowChart` | Recharts AreaChart | two series (`--chart-in` / `--chart-cost`), vertical gradient fills (.38→0 / .30→0), stroke 2.5 / 2, monotone, dashed horizontal grid `3 6`, no axis lines, compact Y ticks (k/M), date ticks "d MMM", custom tooltip card, 900ms animation, height 260 | `src/components/dashboard/Charts.tsx` |
| `ShipmentFlowChart` | Recharts BarChart | two bar series (`--chart-1`, `--chart-2`) with top-to-bottom opacity gradient, radius `[5,5,1,1]`, max 14px, gap 2, 22% category gap, height 230 | same |
| `DonutChart` | Recharts Pie | inner 70% / outer 100%, padding angle 2, corner radius 6, centre total (1.9rem/800) + caption, empty ring in `--chart-track`, tooltip with % | same |
| `MiniTrend` | Recharts AreaChart | 40px sparkline, stroke 2, gradient fill .35→0 | same |
| `RingGauge` | SVG | `size`, `stroke`, gradient `from→to` (defaults `--chart-1→--chart-2`), round caps, track `--chart-track`, arc animates 1100ms; children centred; `role="img"` + label | `src/components/dashboard/RingGauge.tsx` |
| `Sparkline` | Recharts AreaChart | background trend inside KPI tiles, themed via chart tokens | `src/components/ui/Sparkline.tsx` |
| Chart tooltip | `.ct-chart-tooltip` | min-w 170px, radius 12px, surface, border, dropdown shadow; title 11px/700 uppercase muted; rows with 10px rounded colour squares and bold tabular values | `dashboard.css`, `Charts.tsx` |
| Legend dot | `.ct-legend-dot` | 10×10px, radius 3px | `dashboard.css` |
| Distribution bar | `.sc-dist` | see ModuleInsight | `shell.css` |
| `RouteCorridor` | SVG illustration | two curved lanes with gradient dashed strokes flowing, labelled endpoints with pulsing hubs, vehicles moving along lanes (SMIL). `decorative` mode hides counts. Domain illustration — reuse the technique (animated path + markers) | `src/components/dashboard/RouteCorridor.tsx` |
| Report charts | Recharts bar/pie/line | colours `var(--chart-*)`, grid `--chart-grid` | `src/pages/Reports/*` |
| Legacy `MoneyTrendChart` | hand-built SVG bars | own colours (see Design System §9.2 #5) | `src/components/dashboard/MoneyTrendChart.tsx` |

Chart rules implemented in code: one currency per chart (never mixed); counts/amounts come from the API; empty data shows an empty state instead of a fake curve.

---

## 8. Hero and brand pieces

### ControlTowerHero — Adapt — `src/components/dashboard/ControlTowerHero.tsx`
`.ct-hero` (radius 26px, hero gradient, 1px periwinkle border, deep blue shadow, 28px radar grid masked to the top-right, 9s light sweep). Layout: grid 1 col → `lg:[1fr_500px]`. Left: live badge (green ping dot, 10.5px/700/0.16em, white/10 pill with ring), greeting (display 1.65→2.1rem/800), headline 13.5px, date 12px, **dock** of quick actions (`.ct-dock-btn`: 38px, radius 12px, white/8 glass, 28px icon tile; swipe row on phones, wraps from `sm`). Right (sm+): glass panel (`.ct-glass`, radius 20px) with the corridor illustration. Bottom: "stations" grid 2 → 4 (sm) → 7 (xl) columns; station = `.ct-station` (radius 14px, padding 12px, white/7 bg, hover −3px brighter) with coloured glowing dot, step number, display count (1.6rem/800), label 12.5px/700, hint 11px, progress bar (gradient `#8fb0ff → #2dd4e6`, fills 900ms).

### SkyCargoMark — Reuse pattern — `src/components/brand/SkyCargoMark.tsx`
See Design System §1.2.

### Sign-in composition — Adapt — `src/pages/Login/LoginPage.tsx`
Split screen: left `ct-hero` panel (lg+, `w-[min(560px,46%)]`, `m-3`, radius 28px) with mark, headline 2.4rem, decorative corridor in glass, 3 feature rows (32px white/15 icon tiles); right: card (max 420px) with 3px brand-gradient top edge, display title 1.65rem/800, fields with leading icons (`pl-9`), password reveal toggle (`aria-pressed`), large primary button with sheen, security note with shield icon; failed sign-in shakes the card. Theme switcher top-right.

---

## 9. Printable documents — Domain — `server/src/services/documents/`
pdfkit, A4, 40pt margins. Generic documents (`pdfBuilder.ts`): company name 16pt Helvetica-Bold, subtitle 9pt `#666666`, title 14pt bold, meta 10pt, table header 8pt bold on `#f0f0f0` with `#cccccc` borders (20pt high, repeated on new pages), cells 8pt with `#dddddd` borders, footer 8pt `#666666` at y=780. Invoices (`invoicePdf.ts`) have two styles: **download** (accent and header fill `#1e40af`, white header text, zebra `#f3f4f6`, lines `#d1d5db`, text `#111827`, muted `#4b5563`, 0.5pt rules, 2pt accent rule under the header) and **print** (pure black, no fills, 0.6pt rules, 1.4pt rule), invoice number/date right-aligned 10pt, page footer "number · saved copy issued … · Page x of y" 8pt, and a diagonal 130pt "VOID" watermark (−35°, 16% red / 12% black) on voided copies. Arabic text automatically switches to Noto Sans Arabic (`pdfFonts.ts`). These documents do **not** use the screen tokens.

---

## 10. Reusable React/TypeScript examples (business-neutral)

These are trimmed from the real components (same classes and tokens), with domain wording removed. They require the token CSS from `SKY_CARGO_DESIGN_TOKENS.json` and the component CSS described in the Design System (`.ui-card`, `.icon-chip`, `.status-capsule`, `.sc-*`).

```ts
// accents.ts — from src/lib/accents.ts (trimmed)
import type { CSSProperties } from 'react'
export type AccentFamily = 'ops' | 'transport' | 'delivery' | 'finance' | 'system' | 'warning'
const v = (f: AccentFamily, k: string) => (f === 'warning' ? `var(--color-warning-${k === 'solid' ? 'dot' : k === 'fg' ? 'text' : k})` : `var(--accent-${f}-${k})`)
export const chipVars = (f: AccentFamily, strong = false): CSSProperties => ({
  '--chip-fg': v(f, 'fg'), '--chip-bg': strong ? v(f, 'bg-strong') : v(f, 'bg'), '--chip-border': v(f, 'border'),
  '--chip-solid': v(f, 'solid'), '--chip-glow': f === 'warning' ? 'rgba(245,158,11,.2)' : v(f, 'glow'),
  '--chip-grad': f === 'warning' ? 'var(--accent-warning-grad)' : v(f, 'grad'),
} as CSSProperties)
export const cardAccentVars = (f: AccentFamily): CSSProperties => ({
  '--card-accent': v(f, 'solid'), '--metric-accent-glow': f === 'warning' ? 'rgba(245,158,11,.2)' : v(f, 'glow'),
  '--row-accent': v(f, 'solid'), '--section-accent': v(f, 'solid'),
} as CSSProperties)
```

```tsx
// IconChip.tsx — from src/components/ui/IconChip.tsx
import type { LucideIcon } from 'lucide-react'
const size = { sm: ['icon-chip-sm', 'size-3.5'], md: ['icon-chip-md', 'size-[17px]'], lg: ['icon-chip-lg', 'size-[19px]'], xl: ['icon-chip-xl', 'size-6'] } as const
export function IconChip({ icon: Icon, family = 'system', s = 'md', solid = false, motion = 'lift' }:
  { icon: LucideIcon; family?: AccentFamily; s?: keyof typeof size; solid?: boolean; motion?: 'none' | 'lift' | 'tilt' | 'nudge' }) {
  return (
    <span className={cn('icon-chip', size[s][0], motion !== 'none' && `icon-chip-${motion}`, solid && 'icon-chip-solid')} style={chipVars(family)} aria-hidden>
      <Icon className={size[s][1]} strokeWidth={2} />
    </span>
  )
}
```

```tsx
// KpiTile.tsx — from src/components/ui/StatCard.tsx
export function KpiTile({ label, value, icon, accent = 'ops', hint, share }:
  { label: string; value: number | string; icon: LucideIcon; accent?: AccentFamily; hint?: string; share?: number }) {
  return (
    <div className="group ui-card ui-card-metric sc-kpi relative flex min-w-0 flex-1 flex-col gap-3 overflow-hidden p-4 sm:p-5" style={cardAccentVars(accent)}>
      <span className="sc-kpi-line" aria-hidden />
      <div className="flex min-w-0 items-center gap-2.5">
        <IconChip icon={icon} family={accent} solid />
        <p className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-[var(--color-text-secondary)]">{label}</p>
      </div>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="metric-value truncate">{typeof value === 'number' ? <AnimatedNumber value={value} /> : value}</p>
          {hint && <p className="mt-1.5 line-clamp-1 text-[11.5px] font-medium text-[var(--color-text-muted)]">{hint}</p>}
        </div>
        {share !== undefined && <RingGauge value={share} size={50} stroke={5} label={`${Math.round(share * 100)}%`} />}
      </div>
    </div>
  )
}
```

```tsx
// StatusBadge.tsx — from src/components/ui/StatusBadge.tsx (icon map omitted)
type Variant = 'neutral' | 'info' | 'success' | 'warning' | 'partial' | 'danger'
export function StatusBadge({ label, variant, icon: Icon }: { label: string; variant: Variant; icon?: LucideIcon }) {
  return (
    <span className={`status-capsule bg-[var(--color-${variant}-bg)] text-[var(--color-${variant}-text)] border-[var(--color-${variant}-border)]`}>
      {Icon ? <Icon className="size-3 shrink-0 opacity-90" strokeWidth={2.5} aria-hidden /> : <span className={`status-dot bg-[var(--color-${variant}-dot)]`} aria-hidden />}
      {label}
    </span>
  )
}
// Note: Tailwind cannot see dynamic class names; the original lists the six variants explicitly. Do the same.
```

```tsx
// RingGauge.tsx — from src/components/dashboard/RingGauge.tsx
export function RingGauge({ value, size = 64, stroke = 7, from = 'var(--chart-1)', to = 'var(--chart-2)', label, children }:
  { value: number; size?: number; stroke?: number; from?: string; to?: string; label: string; children?: React.ReactNode }) {
  const id = useId().replace(/:/g, '')
  const r = (size - stroke) / 2, c = 2 * Math.PI * r
  const [shown, setShown] = useState(0)
  useEffect(() => { const t = requestAnimationFrame(() => setShown(Math.min(Math.max(value, 0), 1))); return () => cancelAnimationFrame(t) }, [value])
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} className="-rotate-90">
        <defs><linearGradient id={`rg-${id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" style={{ stopColor: from }} /><stop offset="1" style={{ stopColor: to }} /></linearGradient></defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" style={{ stroke: 'var(--chart-track)' }} strokeWidth={stroke} />
        <circle className="ct-ring-arc" cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`url(#rg-${id})`} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - shown)} />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">{children}</div>
    </div>
  )
}
```

For the overview band, workflow strip, tabs with sliding indicator and the shell, copy the structure from the cited sources; their full specs are in sections 4–6 above.
