# SKY CARGO Design Language — Replication Prompt

Copy everything below the line into the other Claude project. It is self-contained: the stylesheets at the end are the exact CSS of the original SKY CARGO frontend (commit `9c51424`), so no access to the original repository is needed.

---

You are building the frontend of a business application in a new industry. Reproduce the **"Control Tower" design language** described here exactly. Do not invent new colours, sizes or effects; when something is not specified, reuse the closest existing token or pattern. Keep the business logic of the new application completely separate from this design system: the design layer must only depend on design tokens, generic components and an "accent family" per business domain.

## 1. Stack (match it)
- React 19 + TypeScript, React Router, Tailwind CSS v4 (`@tailwindcss/vite`), `lucide-react` icons, `recharts` for charts.
- Self-hosted fonts via npm (no CDN): `@fontsource/inter` (400, 500, 600, 700, 800), `@fontsource-variable/plus-jakarta-sans`, `@fontsource/jetbrains-mono` (500). Import them in `main.tsx` before the CSS.
- Styling = Tailwind utilities that reference CSS variables (`bg-[var(--color-surface)]`), plus the global component classes in the stylesheets at the end of this prompt. **Never hard-code a colour in a component.** For font sizes from tokens write `text-[length:var(--type-label)]` (without `length:` Tailwind treats it as a colour).
- Theme: `<html data-theme="light|dark">`. Store the choice (`light | dark | system`) in localStorage; set `data-theme` in an inline script in `index.html` before first paint; while switching, add the class `theme-transition` to `<html>` for 260ms. If you use Tailwind's `dark:` variant, bind it to the attribute: `@custom-variant dark (&:where([data-theme=dark], [data-theme=dark] *));` (the original app did not do this in two late screens, and they ignored the app theme).
- Charts get colours from a hook that reads `--chart-*` with `getComputedStyle(document.documentElement)` and re-reads them when the `data-theme` attribute changes (MutationObserver).

## 2. Visual identity rules
- Light theme: porcelain canvas `#f2f4f9` with a faint 32px grid that fades out downward and two soft radial washes (cobalt top-left, aqua top-right); white cards; ink text `#0a1430`; cobalt `#2f63ff` for actions/focus/links; aqua `#0fb5cc` for movement; amber `#f5a524` only for attention.
- Dark theme ("night operations"): canvas `#070c1d`, surfaces step up `#0b1329 → #0f1832 → #15203f`, translucent tinted accents, AA-readable text `#edf2ff / #b1bfdc / #8ea0c4`.
- Signatures to reproduce: (1) floating glass sidebar and command bar inset from the window edge; (2) brand gradient `135deg #2f63ff → #2a7bff 45% → #0fb5cc`; (3) deep hero gradient for the dashboard hero, sign-in panel and one "feature" figure per screen; (4) gradient icon tiles per domain; (5) moving light: pointer spotlight on cards, drifting sheen on the active nav pill, slow sweep on hero/feature cards, sheen on primary buttons; (6) display numerals (Plus Jakarta Sans 800, tight tracking, tabular) for every KPI.
- Five **accent families** colour-code business domains. Map your new domains onto them: `ops` (cobalt — core records/people), `transport` (aqua — movement/progress), `delivery` (violet — field work), `finance` (emerald — money), `system` (slate — settings/meta); semantic `success / warning / danger / neutral` exist too. A helper sets CSS variables for a family:
  - on icon tiles: `--chip-fg/-bg/-border/-solid/-glow/-grad` = `var(--accent-{family}-fg|bg|border|solid|glow|grad)` (`strong` uses `-bg-strong`; `warning` maps to `--color-warning-*` and `--accent-warning-grad`);
  - on cards: `--card-accent`, `--metric-accent-glow`, `--row-accent`, `--section-accent`, `--lifecycle-accent` = the family's `-solid` / `-glow`.
- Brand mark: a 40×40 rounded-square (rx 11) gradient tile `#3a6dff → #2a7bff → #12bfd6` with a top white highlight and a simple white glyph; optional animated dashed stroke (`.sc-mark-dash`). Design your own glyph for the new product.

## 3. Typography
- `Inter` for UI (body 14px / 1.5, features `cv02 cv03 cv04 cv11 ss01`, antialiased); `Plus Jakarta Sans Variable` for `h1–h3`, `.page-title`, `.section-title`, `.metric-value` and any display number; `JetBrains Mono` 500 for record codes.
- Hierarchy: hero headline 1.65rem→2.1rem/800/−0.03em · sign-in headline 2.4rem/800/−0.035em · page title 1.2rem (phone) / 1.4rem (sm) / 1.5rem (lg), 800, −0.028em · breadcrumb 11px/700/0.08em uppercase faint · page subtitle 12px muted (1 line) · section title 15.5px/700/−0.01em · eyebrow 11px/700/0.09em uppercase muted with a 14×4px glowing accent pill · KPI value 2rem (dashboard 2.1rem/800), tabular · KPI label 12.5px/600 secondary · table header 10.5px/700/0.08em uppercase faint · table cell 13px · form label 12px/600 · badge 11px/600 · tooltip 11.5px/500.

## 4. Layout
- App frame: flex row on `.app-canvas`. Desktop (≥1024px): sticky full-height wrapper `p-3 pr-0` holding the **sidebar** (272px, collapsible to 84px, radius 26px, glass `--sb-bg`, `backdrop-blur-2xl`, `--sb-shadow`, padding 12px). Below 1024px the sidebar is an off-canvas panel (min(86vw,320px)) over a dark blurred backdrop, sliding from the left.
- Sidebar content: brand (40px mark + name 15px/800 + tagline 10px/700/0.16em uppercase) → search button (40px, inset background, "Ctrl K" key chip, opens a command palette) → nav with section labels ("WORKSPACE", "SYSTEM": 10px/700/0.14em) → account card (36px gradient avatar with initials + green presence dot, name, role) → collapse toggle. Group row = 34px solid gradient icon tile (glyph 17px, stroke 2.2) + label 13.5px. Active group = `.sc-nav-active` (gradient pill, white text, glow `0 12px 26px -14px var(--action-glow)`, drifting sheen; tile turns translucent white `.sc-tile-on`). Hover = `--sb-hover` tint, tile lifts −1px and tilts −4°. Expandable groups animate `grid-template-rows 0fr→1fr` (240ms) and show children on a 1px vertical track with 7px dots; active child = tinted row + filled glowing dot.
- **Command bar**: sticky, inset by `--page-padding` (top 12px, 16px at lg), radius 20px, glass + `saturate(1.6) blur(18px)`, `--shadow-header`. Left: menu button (<lg), 42px solid module icon tile (≥sm), breadcrumb "PRODUCT › Module", page title, one-line subtitle (≥sm). Right: a bordered utility pill (search with Ctrl K, theme switcher, notifications with red count badge), date chip (≥xl), connectivity pill, profile button (28px gradient avatar).
- **Module tabs** (second row of the command bar when a module has ≥2 pages): recessed rail (`.sc-tabs`), 32px tabs 12.5px/600, a white indicator tile sliding under the active tab (360ms spring) with a 2px brand-gradient underline; auto-scrolls the active tab into view. Reuse the same rail for status tabs with count badges (active badge = brand gradient, white text).
- **Phone bottom bar** (<768px): glass, fixed, safe-area padding; up to 4 modules + "Menu"; item 60px, label 10.5px/600; active = brand colour, icon on a 34×26 tinted pill, 3px gradient bar on top. Main content gets `padding-bottom: var(--bottom-nav-height)` (68px on phones).
- Content: `.page-container` (padding `--page-padding`: 14px phone / 20px tablet / 28px desktop; max width 1640px; centred); grid children `min-width: 0`. Sections stacked with 20px (24px from sm) gaps; card grids 12px (16px from sm); card padding 16px (20px from sm). The window scrolls (not an inner element); sidebar and command bar are sticky.
- Breakpoints: Tailwind defaults (sm 640, md 768, lg 1024, xl 1280, 2xl 1536) + `min-[460px]` for 2-column KPI rows on large phones.

## 5. Components to build (generic names)
1. **Button**: sizes sm 34px/12px/radius 8, md 40px/13px/radius 11, lg 46px/14px; variants primary (vertical gradient `--action-from → --action-to`, border `--action-border`, inner top highlight, hover −1px + deeper shadow, active scale .985), secondary (surface + border + xs shadow), tertiary (link colour, info tint on hover), danger (red gradient), ghost; optional icon and loading spinner; `.sc-sheen` for a hover light sweep. **IconButton**: 34px square, tones plain/bordered/danger, required label used as aria-label and tooltip.
2. **Card** variants: standard `.ui-card`, metric `.ui-card-metric`, interactive `.ui-card-interactive` (lift −3px, blue-tinted shadow, 2px accent line fades in), feature `.ui-card-dark` (hero gradient, white text, 7s sheen), inset `.ui-inset`; `accentEdge` = `.ui-card-accent` (2px lit line on top that spans full width on hover); `selected` = `.ui-card-selected`.
3. **Panel** (section card): header `px-5 pt-4 pb-3` with a solid icon tile + section title + 12px subtitle + actions on the right; body slot.
4. **Icon tile** `.icon-chip` sm/md/lg/xl = 26/34/42/52px (glyph 14/17/19/24px), tinted or `solid` gradient, hover motions lift/tilt/nudge driven by a parent `.group`.
5. **KPI tile**: metric card + `.sc-kpi-line` + solid tile + label + display value (counts up over 650ms easeOutCubic; long strings step down in size) + optional hint + optional ring (real ratio only) or background sparkline (real history only).
6. **Ring gauge** (SVG): gradient arc (`--chart-1 → --chart-2` by default), round caps, `--chart-track` track, `stroke-dashoffset` animated 1100ms, centred children, `role="img"` with a text label.
7. **Overview band**: card with corner glow; zone 1 (220px at lg): solid tile, title, subtitle, big total (2.2rem/800) + caption; zone 2: 14px stacked distribution bar (`.sc-dist`, segments grow 900ms, hover dims others) + legend chips (`.sc-chip`: dot, label, bold value, %, clickable to filter, active = brand border + focus ring); zone 3 (240px at lg, left divider): label/value side figures with tones.
8. **Workflow strip**: numbered process steps in equal columns (horizontal swipe row on phones): 26px circles (current = brand gradient + 4px ring; done = emerald gradient + check), title 13px/700, count pill (amber when work is waiting), hint, arrow link; current step tile highlighted; optional note.
9. **Status badge** `.status-capsule`: 24px pill, 11px/600, variants neutral/info/success/warning/partial/danger from the status tokens, leading icon chosen from the label (fallback 6px dot), optional morph animation when the value changes.
10. **Data table**: shell card + filter band + horizontally scrolling table with edge fades; sticky 46px uppercase header; 54px rows; zebra 40% inset tint; hover = gradient from selected to hover colour with a 3px inset accent rail; clickable rows tint the first cell; numeric columns right-aligned tabular; row actions (… menu) revealed on hover/focus and always visible on touch; record codes never wrap. Replay the entrance animation on filter change **without re-mounting** the table (re-mounting destroys open drawers/menus).
11. **Filter toolbar**: search input (40px, leading icon, clear button) + actions + "n active" pill + "Clear all"; filters on a second row (dashed divider, columns 160–300px) from lg; on smaller screens a "Filters (n)" button opens a bottom sheet with Clear/Apply.
12. **Pagination**: "Showing x–y of n" + 32px page squares (current = primary gradient).
13. **Segmented control** `.segmented` (recessed track, 28px items, selected = surface + shadow).
14. **Form field**: label 12px/600 (+ red * when required), control (40px, radius 11, inset shadow, hover border strong, focus brand border + 4px ring), error 11px red with icon and a small drop-in animation, or hint 11px faint; `FormSection` = inset group with small tile and title.
15. **Drawer** (create/edit forms): portal, slides from the right 360ms, full width on phones, 520px (wide 640px) otherwise; header with a 3px brand-gradient hairline, faint corner glow, display title 1.15rem/800 and subtitle; scrolling body; glass footer with secondary + primary (sheen) buttons; focus trap, Escape, guarded backdrop dismiss, page scroll locked.
16. **Modal** (confirmations): centred (bottom sheet on phones if requested), 460px, same lit header and glass footer, content fades in with a short stagger.
17. **Action menu**: portal-positioned surface (radius 16, `p-1`, dropdown shadow), items 12.5px with optional 14px icon, destructive items red, separators.
18. **Toast**: top-centre on phones, top-right from sm; tinted by type (success/error/info) with a 22px icon tile that pops in, optional action links, close button, 2px timer bar (4s; 8s with actions).
19. **Tooltip**: 120ms delay, dark surface (`--navy-800`), 11.5px, spring pop; also on keyboard focus.
20. **Empty state**: decorative glow + dashed rotated square, xl tinted tile, 15px/700 title, 13px message, optional action. Never draw fake charts when there is no data.
21. **Skeletons**: shimmer blocks for KPI rows, tables, detail pages; rows fade in with a 55ms stagger.
22. **Charts** (Recharts): area chart with vertical gradient fills (.38→0), bars with gradient fill and radius `[5,5,1,1]` (max 14px), donut (inner 70%, padding angle 2, corner radius 6, total in the centre), mini trend; dashed horizontal grid `3 6`, no axis lines, compact numeric ticks, a custom tooltip card (`.ct-chart-tooltip`) with 10px rounded colour squares; colours only from `--chart-*`.
23. **Dashboard hero** (optional, adapt the illustration to the new industry): `.ct-hero` with 28px radar grid and 9s sweep; live badge with green ping; greeting + data-driven headline; quick-action dock (`.ct-dock-btn`); glass panel with an animated SVG illustration of the core process; a row of process "stations" (`.ct-station`) with count, label, hint and progress bar.
24. **Sign-in**: split layout — hero panel (lg+) with mark, big headline, decorative illustration (no numbers), 3 feature rows; form card (max 420px) with a 3px gradient top edge, icon-prefixed inputs, password reveal, large primary button with sheen, security note; shake on failure.

## 6. Motion rules
Durations: 90 / 150 / 240 / 360ms, page 320ms. Easings: out `cubic-bezier(.16,1,.3,1)`, hover `(.2,.8,.2,1)`, drawer `(.22,1,.28,1)`, modal `(.18,.92,.28,1)`, spring `(.34,1.4,.64,1)`. Page enter = fade + 8px rise with children staggered (30–160ms); a 2px gradient progress rail on route change; dashboard sections rise 520ms with 40–320ms delays. Hover lifts: cards −3px, stations −3px, dock buttons −2px, flow steps −1px. Press: primary scale .985, icon buttons .94. Count-ups 650ms, rings 1100ms, bars 900ms. Under `prefers-reduced-motion: reduce` every duration token becomes 0ms, every keyframe animation is disabled, transforms on hover are removed, and JS effects (count-up, spotlight) are skipped.

## 7. Accessibility (minimum, as in the original)
Visible `:focus-visible` outline (2px brand, offset 2) and a 4px focus ring on inputs; focus trap + Escape on overlays; `aria-label` on icon buttons; `aria-current`, `aria-expanded`, `role="tablist/tab/tabpanel"`, `role="dialog" aria-modal`; charts, rings and bars expose `role="img"` with a text summary; status always has text or an icon, never colour alone; reduced motion as above. (Improve on the original by adding a skip link and sortable table headers.)

## 8. Known issues in the original — do NOT copy them
Undefined variable names used in a few late screens (`--color-text`, `--color-brand`, `--color-border-subtle`, `--accent-success-solid`…): only use variables defined below. Keep drawer width in one place. Use the same `theme-color` meta value in the HTML and in the theme provider. Use the chart tokens for every chart. Bind `dark:` to `data-theme`.

## 9. Exact stylesheets (verbatim from the original)
Create these files and import them from your entry CSS in this order, after `@import 'tailwindcss';`:
`tokens.css`, `theme-dark.css`, `shell.css`, `dashboard.css`, then the global component CSS (`index.css` body below, without its own `@import` lines).
Names prefixed `ct-` belong to the dashboard hero/illustration; `sc-` to the shell and workspace components; `ui-` to generic components. Rename the product-specific comments if you like; keep the values.

### tokens.css  
_source: src/styles/tokens.css_

```css
/* ==========================================================================
   SKY CARGO — Design tokens ("Cargo Control Tower")
   Light theme: porcelain workspace, crisp white instruments, ink typography,
   cobalt "sky signal" for action, aqua for movement, amber reserved for
   attention. Every component reads these tokens; theme-dark.css redefines them.
   ========================================================================== */

:root {
  color-scheme: light;

  /* ------------------------------------------------------------ Ink scale */
  --navy-900: #050b1c;
  --navy-800: #0a1430;
  --navy-700: #111d3f;
  --navy-600: #1a2a55;
  --navy-500: #263a6c;
  --navy-400: #3a5088;

  /* ---------------------------------------------------------- Brand */
  --brand-50: #eef3ff;
  --brand-100: #dfe8ff;
  --brand-200: #c2d3ff;
  --brand-400: #5d86ff;
  --brand-500: #2f63ff;
  --brand-600: #1f4fe6;
  --brand-700: #1a3fba;
  --aqua-400: #2dd4e6;
  --aqua-500: #0fb5cc;
  --amber-500: #f5a524;
  --brand-gradient: linear-gradient(135deg, #2f63ff 0%, #2a7bff 45%, #0fb5cc 100%);
  --brand-gradient-soft: linear-gradient(135deg, rgba(47, 99, 255, 0.12), rgba(15, 181, 204, 0.1));
  --hero-gradient: radial-gradient(900px 380px at 85% -20%, rgba(45, 212, 230, 0.35), transparent 60%),
    radial-gradient(700px 360px at 0% 120%, rgba(93, 134, 255, 0.45), transparent 60%),
    linear-gradient(125deg, #0a1430 0%, #13265e 48%, #1c3fa8 100%);

  /* -------------------------------------------------------------- Sidebar */
  --sb-bg: rgba(255, 255, 255, 0.86);
  --sb-border: rgba(10, 20, 48, 0.07);
  --sb-text: #4b5876;
  --sb-text-strong: #0a1430;
  --sb-muted: #8a96b2;
  --sb-hover: rgba(47, 99, 255, 0.06);
  --sb-active-bg: linear-gradient(135deg, #2f63ff 0%, #2a74ff 60%, #1aa3e0 100%);
  --sb-active-text: #ffffff;
  --sb-sub-active: #1f4fe6;
  --sb-sub-active-bg: rgba(47, 99, 255, 0.09);
  --sb-track: rgba(10, 20, 48, 0.09);
  --sb-shadow: 0 1px 0 rgba(255, 255, 255, 0.8) inset, 0 20px 50px -28px rgba(10, 20, 48, 0.28);

  /* legacy sidebar aliases (kept for older components) */
  --color-sidebar-bg: var(--navy-800);
  --color-sidebar-bg-gradient: linear-gradient(180deg, #0d1732 0%, var(--navy-800) 42%, #080f24 100%);
  --color-sidebar-active-bg: rgba(47, 99, 255, 0.12);
  --color-sidebar-active-bg-strong: linear-gradient(90deg, rgba(47, 99, 255, 0.18) 0%, rgba(47, 99, 255, 0.04) 100%);
  --color-sidebar-active-border: var(--brand-500);
  --color-sidebar-divider: rgba(148, 163, 184, 0.14);
  --color-sidebar-footer-bg: rgba(255, 255, 255, 0.04);
  --color-sidebar-hover: rgba(255, 255, 255, 0.055);
  --color-sidebar-icon: #7f93b4;
  --color-sidebar-icon-active: #8fb0ff;
  --color-sidebar-section: #8296b3;

  /* ---------------------------------------------------------- Brand / link */
  --color-brand-primary: var(--brand-500);
  --color-brand-primary-hover: var(--brand-600);
  --color-brand-accent: var(--aqua-500);
  --color-brand-link: var(--brand-600);
  --color-brand-link-hover: var(--brand-700);

  /* Primary action buttons */
  --color-action: var(--brand-500);
  --color-on-action: #ffffff;
  --action-from: #3a6dff;
  --action-to: #1f4fe6;
  --action-hover-from: #4b7aff;
  --action-hover-to: #2858f0;
  --action-border: #1c48d4;
  --action-glow: rgba(47, 99, 255, 0.45);
  --color-on-brand: #ffffff;
  --color-on-danger: #ffffff;

  /* ------------------------------------------------------------- Surfaces */
  --color-page-bg: #f2f4f9;
  --color-page-wash: radial-gradient(1100px 520px at 8% -12%, rgba(47, 99, 255, 0.08), transparent 62%),
    radial-gradient(900px 460px at 96% -6%, rgba(15, 181, 204, 0.08), transparent 60%);
  --color-page-grid: rgba(10, 20, 48, 0.035);
  --color-surface: #ffffff;
  --color-surface-raised: #ffffff;
  --color-surface-muted: #f5f7fb;
  --color-surface-inset: #f6f8fc;
  --color-surface-sunken: #edf0f7;
  --color-surface-hover: #f7f9fe;
  --color-surface-selected: #eef3ff;
  --color-surface-header: linear-gradient(180deg, #fbfcff 0%, #f5f7fc 100%);
  --color-surface-glass: rgba(255, 255, 255, 0.78);
  --card-spot: rgba(47, 99, 255, 0.07);
  --card-edge: rgba(255, 255, 255, 0.9);

  /* ----------------------------------------------------------------- Text */
  --color-text-primary: #0a1430;
  --color-text-secondary: #3f4c69;
  --color-text-muted: #5b6886;
  --color-text-faint: #6b7896;
  --color-text-inverse: #f5f8ff;
  --color-text-sidebar: #9cadc7;

  /* -------------------------------------------------------------- Borders */
  --color-border: #e2e7f1;
  --color-border-soft: #edf0f6;
  --color-border-strong: #c9d2e3;
  --color-border-accent: rgba(47, 99, 255, 0.35);
  --color-focus-ring: rgba(47, 99, 255, 0.28);

  /* ===================================================== Accent families
     ops        → customers, receiving, shipments      (cobalt)
     transport  → air/sea loads, arrival               (aqua)
     delivery   → drivers, deliveries                  (violet)
     finance    → accounts, ledger, expenses, profit   (emerald)
     system     → sync, settings, meta                 (slate)
     ===================================================================== */
  --accent-ops-fg: #1f4fe6;
  --accent-ops-bg: #eef3ff;
  --accent-ops-bg-strong: #dfe8ff;
  --accent-ops-border: #c6d5ff;
  --accent-ops-solid: #2f63ff;
  --accent-ops-glow: rgba(47, 99, 255, 0.22);
  --accent-ops-grad: linear-gradient(135deg, #4f7dff, #2448e0);

  --accent-transport-fg: #0a7d93;
  --accent-transport-bg: #e5f8fb;
  --accent-transport-bg-strong: #cff1f7;
  --accent-transport-border: #a8e3ee;
  --accent-transport-solid: #0fb5cc;
  --accent-transport-glow: rgba(15, 181, 204, 0.22);
  --accent-transport-grad: linear-gradient(135deg, #34d6e8, #0b93b8);

  --accent-delivery-fg: #6d3fe0;
  --accent-delivery-bg: #f3efff;
  --accent-delivery-bg-strong: #e8e0ff;
  --accent-delivery-border: #d6c9ff;
  --accent-delivery-solid: #7c4dff;
  --accent-delivery-glow: rgba(124, 77, 255, 0.2);
  --accent-delivery-grad: linear-gradient(135deg, #9b7bff, #6a3cf0);

  --accent-finance-fg: #04745a;
  --accent-finance-bg: #e7f8f1;
  --accent-finance-bg-strong: #d1f1e4;
  --accent-finance-border: #a6e2cb;
  --accent-finance-solid: #10a37f;
  --accent-finance-glow: rgba(16, 163, 127, 0.2);
  --accent-finance-grad: linear-gradient(135deg, #2fd09f, #0b8a6b);

  --accent-system-fg: #46536e;
  --accent-system-bg: #eff2f8;
  --accent-system-bg-strong: #e3e8f2;
  --accent-system-border: #d3dae8;
  --accent-system-solid: #64728f;
  --accent-system-glow: rgba(70, 83, 110, 0.16);
  --accent-system-grad: linear-gradient(135deg, #8592ad, #4f5b78);

  --accent-warning-grad: linear-gradient(135deg, #fbbf3c, #e88a0c);

  /* ------------------------------------------------------ Semantic status */
  --color-success-bg: #e7f8f0;
  --color-success-bg-strong: #d0f1e2;
  --color-success-text: #04704f;
  --color-success-border: #a6e2c8;
  --color-success-dot: #12b886;
  --color-success: #0c9c6f;

  --color-info-bg: #ecf2ff;
  --color-info-bg-strong: #dce7ff;
  --color-info-text: #1a46d1;
  --color-info-border: #bfd0fd;
  --color-info-dot: #2f63ff;

  --color-warning-bg: #fff7e6;
  --color-warning-bg-strong: #feedc7;
  --color-warning-text: #935606;
  --color-warning-border: #f8d999;
  --color-warning-dot: #f5a524;

  --color-partial-bg: #fff2e8;
  --color-partial-text: #ae4607;
  --color-partial-border: #fbcfad;
  --color-partial-dot: #f97316;

  --color-danger-bg: #fdeeee;
  --color-danger-bg-strong: #fbdada;
  --color-danger-text: #b3261e;
  --color-danger-border: #f5c0bc;
  --color-danger: #dc3426;
  --color-danger-hover: #b8281c;
  --color-danger-dot: #ef4444;

  --color-neutral-bg: #eff2f8;
  --color-neutral-text: #46536e;
  --color-neutral-border: #dbe1ec;
  --color-neutral-dot: #94a0b8;

  /* --------------------------------------------------- Financial polarity */
  --color-positive: #04704f;
  --color-positive-bg: #e7f8f0;
  --color-negative: #b3261e;
  --color-negative-bg: #fdeeee;
  --color-currency-chip-bg: #eef1f8;
  --color-currency-chip-text: #53607c;

  --color-kpi-blue-bg: var(--accent-ops-bg);
  --color-kpi-green-bg: var(--accent-finance-bg);
  --color-kpi-yellow-bg: var(--color-warning-bg);

  /* ------------------------------------------------------------ Charts */
  --chart-1: #2f63ff;
  --chart-2: #0fb5cc;
  --chart-3: #7c4dff;
  --chart-4: #10a37f;
  --chart-5: #f5a524;
  --chart-6: #ef5f6b;
  --chart-in: #2f63ff;
  --chart-cost: #f08a3c;
  --chart-grid: #e8ecf4;
  --chart-axis: #7a86a1;
  --chart-track: #edf0f7;

  /* ----------------------------------------------------------- Typography */
  --font-display: 'Plus Jakarta Sans Variable', 'Inter', ui-sans-serif, system-ui, sans-serif;
  --font-mono: 'JetBrains Mono', ui-monospace, 'SFMono-Regular', Menlo, monospace;
  --type-display: 2rem;
  --type-page-title: 1.5rem;
  --type-section-title: 0.96875rem;
  --type-card-title: 0.875rem;
  --type-body: 0.875rem;
  --type-table: 0.8125rem;
  --type-label: 0.75rem;
  --type-meta: 0.6875rem;
  --type-kpi: 2rem;
  --type-kpi-lg: 2.75rem;
  --leading-tight: 1.2;
  --leading-snug: 1.375;
  --leading-normal: 1.5;
  --type-tracking-label: 0.04em;
  --type-tracking-meta: 0.09em;
  --type-tracking-tight: -0.022em;

  /* --------------------------------------------------------------- Radius */
  --radius-xs: 5px;
  --radius-sm: 8px;
  --radius-md: 11px;
  --radius-lg: 16px;
  --radius-xl: 20px;
  --radius-2xl: 26px;
  --radius-pill: 9999px;

  /* -------------------------------------------------------------- Shadows */
  --shadow-xs: 0 1px 2px rgba(10, 20, 48, 0.05);
  --shadow-sm: 0 1px 2px rgba(10, 20, 48, 0.04), 0 3px 8px -3px rgba(10, 20, 48, 0.08);
  --shadow-card: 0 1px 2px rgba(10, 20, 48, 0.04), 0 8px 24px -14px rgba(10, 20, 48, 0.14);
  --shadow-card-hover: 0 2px 6px -2px rgba(10, 20, 48, 0.08), 0 22px 44px -20px rgba(31, 79, 230, 0.28);
  --shadow-md: 0 6px 18px -6px rgba(10, 20, 48, 0.12);
  --shadow-lg: 0 18px 40px -14px rgba(10, 20, 48, 0.2);
  --shadow-dropdown: 0 16px 40px -10px rgba(10, 20, 48, 0.22), 0 2px 6px rgba(10, 20, 48, 0.06);
  --shadow-drawer: -24px 0 60px -24px rgba(10, 20, 48, 0.3);
  --shadow-modal: 0 32px 70px -20px rgba(10, 20, 48, 0.35), 0 4px 12px rgba(10, 20, 48, 0.08);
  --shadow-inset: inset 0 1px 2px rgba(10, 20, 48, 0.04);
  --shadow-header: 0 10px 30px -22px rgba(10, 20, 48, 0.3);
  --shadow-sticky: 4px 0 12px -8px rgba(10, 20, 48, 0.28);
  --shadow-focus: 0 0 0 4px var(--color-focus-ring);
  --shadow-dark: 0 24px 50px -24px rgba(10, 20, 48, 0.6);

  --surface-sheen-top: rgba(255, 255, 255, 0.95);
  --surface-sheen-bottom: rgba(248, 250, 255, 0.95);
  --color-scroll-fade: rgba(255, 255, 255, 0.96);
  --color-skeleton-mid: #e5eaf4;
  --metric-accent-glow-default: rgba(47, 99, 255, 0.1);

  /* --------------------------------------------------------------- Motion */
  --motion-micro: 90ms;
  --motion-fast: 150ms;
  --motion-base: 240ms;
  --motion-normal: 240ms;
  --motion-slow: 360ms;
  --motion-page: 320ms;

  --ease-out: cubic-bezier(0.16, 1, 0.3, 1);
  --ease-in-out: cubic-bezier(0.4, 0, 0.2, 1);
  --ease-hover: cubic-bezier(0.2, 0.8, 0.2, 1);
  --ease-press: cubic-bezier(0.4, 0, 0.6, 1);
  --ease-enter: cubic-bezier(0.16, 1, 0.3, 1);
  --ease-exit: cubic-bezier(0.4, 0, 1, 1);
  --ease-drawer: cubic-bezier(0.22, 1, 0.28, 1);
  --ease-modal: cubic-bezier(0.18, 0.92, 0.28, 1);
  --ease-spring: cubic-bezier(0.34, 1.4, 0.64, 1);

  /* --------------------------------------------------------------- Layout */
  --sidebar-width: 272px;
  --sidebar-collapsed-width: 84px;
  --header-height: 72px;
  --drawer-width: 540px;
  --drawer-width-wide: 660px;
  --page-padding: 1.25rem;
  --content-max-width: 1640px;
  --table-row-height: 54px;
  --bottom-nav-height: 0px;

  /* ------------------------------------------------------------- Controls */
  --control-height-sm: 34px;
  --control-height: 40px;
  --control-height-lg: 46px;
}

@media (max-width: 767px) {
  :root {
    --page-padding: 0.875rem;
    --drawer-width: 100%;
    --bottom-nav-height: 68px;
  }
}

@media (min-width: 768px) and (max-width: 1023px) {
  :root {
    --page-padding: 1.25rem;
    --drawer-width: min(92vw, 540px);
  }
}

@media (min-width: 1024px) {
  :root {
    --page-padding: 1.75rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  :root {
    --motion-micro: 0ms;
    --motion-fast: 0ms;
    --motion-base: 0ms;
    --motion-normal: 0ms;
    --motion-slow: 0ms;
    --motion-page: 0ms;
  }
}
```

### theme-dark.css  
_source: src/styles/theme-dark.css_

```css
/* ==========================================================================
   SKY CARGO — Dark theme ("Night operations")
   A deep ink cockpit: surfaces step up in lightness per layer, data colours
   glow without turning neon, text keeps AA contrast on every surface.
   Selected with  <html data-theme="dark">  (see ThemeProvider).
   ========================================================================== */

:root[data-theme='dark'] {
  color-scheme: dark;

  --brand-gradient: linear-gradient(135deg, #4a78ff 0%, #3f8cff 45%, #22c7dd 100%);
  --brand-gradient-soft: linear-gradient(135deg, rgba(93, 134, 255, 0.18), rgba(45, 212, 230, 0.12));
  --hero-gradient: radial-gradient(900px 380px at 85% -20%, rgba(45, 212, 230, 0.28), transparent 60%),
    radial-gradient(700px 360px at 0% 120%, rgba(93, 134, 255, 0.4), transparent 60%),
    linear-gradient(125deg, #0b1636 0%, #142a66 50%, #1d3e9c 100%);

  /* ------------------------------------------------------------- Sidebar */
  --sb-bg: rgba(12, 20, 44, 0.88);
  --sb-border: rgba(148, 170, 220, 0.1);
  --sb-text: #9fb0d2;
  --sb-text-strong: #eef3ff;
  --sb-muted: #6f81a8;
  --sb-hover: rgba(143, 176, 255, 0.08);
  --sb-active-bg: linear-gradient(135deg, #3d6bff 0%, #3a7eff 60%, #1fb0d8 100%);
  --sb-active-text: #ffffff;
  --sb-sub-active: #a9c2ff;
  --sb-sub-active-bg: rgba(93, 134, 255, 0.14);
  --sb-track: rgba(148, 170, 220, 0.14);
  --sb-shadow: 0 1px 0 rgba(255, 255, 255, 0.04) inset, 0 24px 60px -30px rgba(0, 0, 0, 0.8);

  --color-sidebar-bg: #07091a;
  --color-sidebar-bg-gradient: linear-gradient(180deg, #0c1128 0%, #07091a 46%, #050714 100%);
  --color-sidebar-divider: rgba(148, 163, 184, 0.1);

  /* ------------------------------------------------------- Brand / link */
  --color-brand-primary: #5d86ff;
  --color-brand-primary-hover: #7b9cff;
  --color-brand-accent: #2dd4e6;
  --color-brand-link: #8fb0ff;
  --color-brand-link-hover: #b3caff;

  --color-action: #3d6bff;
  --color-on-action: #ffffff;
  --action-from: #4d7bff;
  --action-to: #2f5cf0;
  --action-hover-from: #5f88ff;
  --action-hover-to: #3a66f5;
  --action-border: #2f5cf0;
  --action-glow: rgba(77, 123, 255, 0.55);
  --color-on-brand: #06102a;
  --color-on-danger: #2a0808;

  /* ------------------------------------------------------------ Surfaces */
  --color-page-bg: #070c1d;
  --color-page-wash: radial-gradient(1300px 600px at 10% -14%, rgba(77, 123, 255, 0.13), transparent 62%),
    radial-gradient(1000px 520px at 96% -4%, rgba(45, 212, 230, 0.07), transparent 60%);
  --color-page-grid: rgba(148, 170, 220, 0.04);
  --color-surface: #0f1832;
  --color-surface-raised: #15203f;
  --color-surface-muted: #141f3c;
  --color-surface-inset: #0b1329;
  --color-surface-sunken: #091024;
  --color-surface-hover: #18254a;
  --color-surface-selected: #1a2b5c;
  --color-surface-header: linear-gradient(180deg, #14203f 0%, #111b37 100%);
  --color-surface-glass: rgba(9, 15, 34, 0.78);
  --card-spot: rgba(110, 150, 255, 0.11);
  --card-edge: rgba(160, 190, 255, 0.07);

  /* ---------------------------------------------------------------- Text */
  --color-text-primary: #edf2ff;
  --color-text-secondary: #b1bfdc;
  --color-text-muted: #8ea0c4;
  --color-text-faint: #7487ad;
  --color-text-inverse: #f7faff;
  --color-text-sidebar: #93a8c4;

  /* ------------------------------------------------------------- Borders */
  --color-border: #213160;
  --color-border-soft: #19264b;
  --color-border-strong: #33467c;
  --color-border-accent: rgba(143, 176, 255, 0.45);
  --color-focus-ring: rgba(110, 150, 255, 0.4);

  /* ------------------------------------------------------ Accent families */
  --accent-ops-fg: #a9c2ff;
  --accent-ops-bg: rgba(77, 123, 255, 0.15);
  --accent-ops-bg-strong: rgba(77, 123, 255, 0.26);
  --accent-ops-border: rgba(110, 150, 255, 0.32);
  --accent-ops-solid: #6b93ff;
  --accent-ops-glow: rgba(107, 147, 255, 0.3);
  --accent-ops-grad: linear-gradient(135deg, #6b93ff, #3557e8);

  --accent-transport-fg: #7ee6f3;
  --accent-transport-bg: rgba(15, 181, 204, 0.15);
  --accent-transport-bg-strong: rgba(15, 181, 204, 0.26);
  --accent-transport-border: rgba(45, 212, 230, 0.3);
  --accent-transport-solid: #2dd4e6;
  --accent-transport-glow: rgba(45, 212, 230, 0.26);
  --accent-transport-grad: linear-gradient(135deg, #4fe0ee, #0c97bb);

  --accent-delivery-fg: #c9b6ff;
  --accent-delivery-bg: rgba(124, 77, 255, 0.16);
  --accent-delivery-bg-strong: rgba(124, 77, 255, 0.27);
  --accent-delivery-border: rgba(167, 139, 250, 0.32);
  --accent-delivery-solid: #a183ff;
  --accent-delivery-glow: rgba(161, 131, 255, 0.26);
  --accent-delivery-grad: linear-gradient(135deg, #b199ff, #6e43f2);

  --accent-finance-fg: #74e8c1;
  --accent-finance-bg: rgba(16, 163, 127, 0.15);
  --accent-finance-bg-strong: rgba(16, 163, 127, 0.26);
  --accent-finance-border: rgba(52, 211, 153, 0.3);
  --accent-finance-solid: #34d3a0;
  --accent-finance-glow: rgba(52, 211, 160, 0.24);
  --accent-finance-grad: linear-gradient(135deg, #46e0ad, #0c8f6e);

  --accent-system-fg: #c6d1e8;
  --accent-system-bg: rgba(148, 163, 184, 0.12);
  --accent-system-bg-strong: rgba(148, 163, 184, 0.2);
  --accent-system-border: rgba(148, 163, 184, 0.26);
  --accent-system-solid: #98a6c2;
  --accent-system-glow: rgba(148, 163, 184, 0.16);
  --accent-system-grad: linear-gradient(135deg, #8d9bb8, #4f5c7c);

  /* ------------------------------------------------------ Semantic status */
  --color-success-bg: rgba(18, 184, 134, 0.15);
  --color-success-bg-strong: rgba(18, 184, 134, 0.26);
  --color-success-text: #74e3bd;
  --color-success-border: rgba(52, 211, 153, 0.34);
  --color-success-dot: #34d399;
  --color-success: #34d399;

  --color-info-bg: rgba(77, 123, 255, 0.16);
  --color-info-bg-strong: rgba(77, 123, 255, 0.27);
  --color-info-text: #a9c2ff;
  --color-info-border: rgba(110, 150, 255, 0.36);
  --color-info-dot: #6b93ff;

  --color-warning-bg: rgba(245, 165, 36, 0.15);
  --color-warning-bg-strong: rgba(245, 165, 36, 0.26);
  --color-warning-text: #f9cf72;
  --color-warning-border: rgba(251, 191, 36, 0.34);
  --color-warning-dot: #fbbf24;

  --color-partial-bg: rgba(249, 115, 22, 0.15);
  --color-partial-text: #fdb98a;
  --color-partial-border: rgba(251, 146, 60, 0.34);
  --color-partial-dot: #fb923c;

  --color-danger-bg: rgba(239, 68, 68, 0.15);
  --color-danger-bg-strong: rgba(239, 68, 68, 0.26);
  --color-danger-text: #fda4a4;
  --color-danger-border: rgba(248, 113, 113, 0.38);
  --color-danger: #f87171;
  --color-danger-hover: #fca5a5;
  --color-danger-dot: #f87171;

  --color-neutral-bg: rgba(148, 163, 184, 0.13);
  --color-neutral-text: #c4cee3;
  --color-neutral-border: #2e3d68;
  --color-neutral-dot: #94a3b8;

  --color-positive: #74e3bd;
  --color-positive-bg: rgba(18, 184, 134, 0.15);
  --color-negative: #fda4a4;
  --color-negative-bg: rgba(239, 68, 68, 0.15);
  --color-currency-chip-bg: #182553;
  --color-currency-chip-text: #aebde0;

  /* ------------------------------------------------------------ Charts */
  --chart-1: #6b93ff;
  --chart-2: #2dd4e6;
  --chart-3: #a183ff;
  --chart-4: #34d3a0;
  --chart-5: #f7b955;
  --chart-6: #f6828c;
  --chart-in: #6b93ff;
  --chart-cost: #f59a55;
  --chart-grid: #1b2850;
  --chart-axis: #7d8fb6;
  --chart-track: #18244a;

  /* ------------------------------------------------------------- Shadows */
  --shadow-xs: 0 1px 2px rgba(0, 0, 0, 0.4);
  --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.35), 0 3px 8px -3px rgba(0, 0, 0, 0.45);
  --shadow-card: 0 1px 1px rgba(0, 0, 0, 0.3), 0 12px 30px -16px rgba(0, 0, 0, 0.75);
  --shadow-card-hover: 0 2px 4px -1px rgba(0, 0, 0, 0.4), 0 26px 50px -22px rgba(30, 70, 220, 0.5);
  --shadow-md: 0 6px 18px -6px rgba(0, 0, 0, 0.55);
  --shadow-lg: 0 18px 40px -12px rgba(0, 0, 0, 0.7);
  --shadow-dropdown: 0 16px 40px -8px rgba(0, 0, 0, 0.75), 0 2px 8px rgba(0, 0, 0, 0.45);
  --shadow-drawer: -24px 0 60px -20px rgba(0, 0, 0, 0.8);
  --shadow-modal: 0 32px 70px -18px rgba(0, 0, 0, 0.85), 0 4px 14px rgba(0, 0, 0, 0.5);
  --shadow-inset: inset 0 1px 3px rgba(0, 0, 0, 0.35);
  --shadow-header: 0 12px 30px -22px rgba(0, 0, 0, 0.9);
  --shadow-sticky: 4px 0 14px -8px rgba(0, 0, 0, 0.65);
  --shadow-dark: 0 24px 50px -22px rgba(0, 0, 0, 0.85);

  --surface-sheen-top: rgba(255, 255, 255, 0.045);
  --surface-sheen-bottom: rgba(255, 255, 255, 0.015);
  --color-scroll-fade: rgba(15, 24, 50, 0.97);
  --color-skeleton-mid: #1c2a52;
  --metric-accent-glow-default: rgba(110, 150, 255, 0.12);
}

:root[data-theme='dark'] .ui-card-dark {
  border-color: rgba(143, 176, 255, 0.22);
}

/* Native form controls, scrollbars and autofill follow the theme. */
:root[data-theme='dark'] input,
:root[data-theme='dark'] select,
:root[data-theme='dark'] textarea {
  color-scheme: dark;
}
:root[data-theme='dark'] ::selection {
  background: rgba(110, 150, 255, 0.38);
  color: #fff;
}
:root[data-theme='dark'] input:-webkit-autofill,
:root[data-theme='dark'] input:-webkit-autofill:hover,
:root[data-theme='dark'] input:-webkit-autofill:focus {
  -webkit-text-fill-color: var(--color-text-primary);
  box-shadow: 0 0 0 1000px var(--color-surface-inset) inset;
  transition: background-color 9999s ease-out 0s;
}

/* Smooth theme change (not applied on first load, see ThemeProvider). */
:root.theme-transition,
:root.theme-transition *,
:root.theme-transition *::before,
:root.theme-transition *::after {
  transition:
    background-color 260ms var(--ease-out),
    border-color 260ms var(--ease-out),
    color 260ms var(--ease-out),
    fill 260ms var(--ease-out),
    stroke 260ms var(--ease-out),
    box-shadow 260ms var(--ease-out) !important;
}
@media (prefers-reduced-motion: reduce) {
  :root.theme-transition,
  :root.theme-transition *,
  :root.theme-transition *::before,
  :root.theme-transition *::after {
    transition: none !important;
  }
}
```

### shell.css  
_source: src/styles/shell.css_

```css
/* ==========================================================================
   SKY CARGO — Shell: floating sidebar dock, command bar, module tabs,
   mobile bottom bar, and shared "lit" interactions.
   ========================================================================== */

/* Active navigation pill: brand gradient with a highlight that drifts across it. */
.sc-nav-active {
  background: var(--sb-active-bg);
}
.sc-nav-active::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(105deg, transparent 30%, rgba(255, 255, 255, 0.28) 50%, transparent 70%);
  background-size: 260% 100%;
  background-position: 130% 0;
  animation: sc-drift 5.5s var(--ease-in-out) infinite;
  pointer-events: none;
}
@keyframes sc-drift {
  0%, 60% { background-position: 130% 0; }
  100% { background-position: -130% 0; }
}

/* Icon tile on a lit pill */
.sc-tile-on {
  background: rgba(255, 255, 255, 0.2) !important;
  color: #fff !important;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.28) !important;
}
.sc-tile-on::after,
.sc-tile::after {
  opacity: 0.5;
}
.group:hover .sc-tile {
  transform: translateY(-1px) rotate(-4deg);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.16), 0 8px 16px -6px var(--chip-glow);
}

/* Brand mark: the flight arc is drawn as a moving dashed line. */
.sc-mark-dash {
  animation: sc-dash 1.6s linear infinite;
}
@keyframes sc-dash {
  to { stroke-dashoffset: -12.4; }
}

/* Command bar ---------------------------------------------------------- */
.sc-commandbar {
  background: var(--color-surface-glass);
  border: 1px solid var(--color-border);
  box-shadow: var(--shadow-header), inset 0 1px 0 var(--card-edge);
  backdrop-filter: saturate(1.6) blur(18px);
  -webkit-backdrop-filter: saturate(1.6) blur(18px);
}

.sc-crumb {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-text-faint);
}

/* Module tabs ---------------------------------------------------------- */
.sc-tabs {
  position: relative;
  display: flex;
  gap: 4px;
  padding: 4px;
  border-radius: var(--radius-md);
  background: var(--color-surface-sunken);
  border: 1px solid var(--color-border-soft);
  overflow-x: auto;
  scrollbar-width: none;
}
.sc-tabs::-webkit-scrollbar {
  display: none;
}
.sc-tab {
  position: relative;
  z-index: 1;
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  height: 32px;
  padding: 0 0.85rem;
  border-radius: 8px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--color-text-muted);
  white-space: nowrap;
  transition: color var(--motion-fast) var(--ease-out);
}
.sc-tab:hover {
  color: var(--color-text-primary);
}
.sc-tab.is-active {
  color: var(--color-text-primary);
}
.sc-tab-indicator {
  position: absolute;
  z-index: 0;
  top: 4px;
  height: 32px;
  border-radius: 8px;
  background: var(--color-surface);
  box-shadow: var(--shadow-sm), 0 0 0 1px var(--color-border);
  transition:
    transform var(--motion-slow) var(--ease-spring),
    width var(--motion-slow) var(--ease-spring);
}
.sc-tab-indicator::after {
  content: '';
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: 3px;
  height: 2px;
  border-radius: 2px;
  background: var(--brand-gradient);
}

/* Mobile bottom bar ---------------------------------------------------- */
.sc-bottombar {
  background: var(--color-surface-glass);
  border-top: 1px solid var(--color-border);
  box-shadow: 0 -14px 30px -24px rgba(10, 20, 48, 0.4);
  backdrop-filter: saturate(1.6) blur(18px);
  -webkit-backdrop-filter: saturate(1.6) blur(18px);
  padding-bottom: env(safe-area-inset-bottom);
}
.sc-bottom-item {
  position: relative;
  display: flex;
  flex: 1 1 0;
  min-width: 0;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  height: 60px;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--color-text-muted);
  transition: color var(--motion-fast) var(--ease-out);
}
.sc-bottom-item.is-active {
  color: var(--color-brand-primary);
}
.sc-bottom-item.is-active::before {
  content: '';
  position: absolute;
  top: 0;
  left: 28%;
  right: 28%;
  height: 3px;
  border-radius: 0 0 4px 4px;
  background: var(--brand-gradient);
  box-shadow: 0 2px 10px var(--action-glow);
}
.sc-bottom-item .sc-bottom-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 26px;
  border-radius: 999px;
  transition: background-color var(--motion-fast) var(--ease-out), transform var(--motion-base) var(--ease-spring);
}
.sc-bottom-item.is-active .sc-bottom-icon {
  background: var(--accent-ops-bg);
  transform: translateY(-1px);
}

/* Main scroll area leaves room for the bottom bar on phones. */
.sc-main {
  padding-bottom: var(--bottom-nav-height);
}

/* Shimmering primary buttons: a light sweep runs across on hover. */
.sc-sheen {
  position: relative;
  overflow: hidden;
  isolation: isolate;
}
.sc-sheen::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  background: linear-gradient(105deg, transparent 35%, rgba(255, 255, 255, 0.32) 50%, transparent 65%);
  background-size: 260% 100%;
  background-position: 140% 0;
  transition: background-position 700ms var(--ease-out);
  pointer-events: none;
}
.sc-sheen:hover::after {
  background-position: -60% 0;
}

@media (prefers-reduced-motion: reduce) {
  .sc-nav-active::after,
  .sc-mark-dash,
  .ui-card-dark::after {
    animation: none;
  }
  .sc-tab-indicator {
    transition: none;
  }
  .sc-sheen::after {
    transition: none;
  }
}

/* ==========================================================================
   Workspace components (module pages)
   ========================================================================== */

/* KPI tile: a lit accent line along the top that brightens on hover. */
.sc-kpi-line {
  position: absolute;
  top: 0;
  left: 18px;
  right: 18px;
  height: 2px;
  border-radius: 0 0 3px 3px;
  background: linear-gradient(90deg, transparent, var(--card-accent, var(--accent-ops-solid)), transparent);
  opacity: 0.55;
  transition: opacity var(--motion-base) var(--ease-out), left var(--motion-slow) var(--ease-out), right var(--motion-slow) var(--ease-out);
}
.sc-kpi:hover .sc-kpi-line {
  opacity: 1;
  left: 0;
  right: 0;
}

/* Status tabs reuse the module-tab rail; they may grow wider than the screen. */
.sc-status-tabs {
  width: fit-content;
  max-width: 100%;
}

/* Module insight band */
.sc-insight-glow {
  position: absolute;
  top: -120px;
  left: -80px;
  width: 360px;
  height: 260px;
  border-radius: 999px;
  background: radial-gradient(closest-side, var(--metric-accent-glow, rgba(47, 99, 255, 0.12)), transparent);
  pointer-events: none;
}
.sc-dist {
  display: flex;
  gap: 3px;
  height: 14px;
  border-radius: 999px;
  overflow: hidden;
  background: var(--chart-track);
}
.sc-dist-part {
  min-width: 6px;
  border-radius: 3px;
  transform-origin: left;
  animation: step-fill 900ms var(--ease-out) both;
  transition: filter var(--motion-fast) var(--ease-out), opacity var(--motion-fast) var(--ease-out);
}
.sc-dist:hover .sc-dist-part:not(:hover) {
  opacity: 0.55;
}
.sc-dist-part.is-active {
  box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.7);
}
.sc-dist-empty {
  flex: 1;
  background: repeating-linear-gradient(135deg, transparent 0 6px, var(--color-border-soft) 6px 12px);
}
.sc-chip {
  display: inline-flex;
  max-width: 100%;
  align-items: center;
  gap: 0.4rem;
  height: 28px;
  padding: 0 0.6rem;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-secondary);
  background: var(--color-surface-inset);
  border: 1px solid var(--color-border-soft);
  transition: border-color var(--motion-fast) var(--ease-out), background-color var(--motion-fast) var(--ease-out), transform var(--motion-base) var(--ease-spring);
}
button.sc-chip:hover {
  border-color: var(--color-border-accent);
  transform: translateY(-1px);
}
.sc-chip.is-active {
  border-color: var(--color-brand-primary);
  background: var(--color-surface-selected);
  box-shadow: 0 0 0 3px var(--color-focus-ring);
}

/* Table shell: toolbar band and tighter header integration. */
.sc-table-shell > .sc-filter-band,
.ui-card > .sc-filter-band {
  border-bottom: 1px solid var(--color-border-soft);
  background: linear-gradient(180deg, var(--color-surface-inset), transparent);
  padding: 0.875rem 1rem;
}

/* Drawers and dialogs: lit header band. */
.sc-overlay-head {
  position: relative;
  overflow: hidden;
  background: linear-gradient(180deg, var(--color-surface-inset), var(--color-surface));
}
.sc-overlay-head::before {
  content: '';
  position: absolute;
  inset: 0 0 auto 0;
  height: 3px;
  background: var(--brand-gradient);
}
.sc-overlay-head::after {
  content: '';
  position: absolute;
  top: -80px;
  right: -60px;
  width: 220px;
  height: 160px;
  border-radius: 999px;
  background: radial-gradient(closest-side, rgba(47, 99, 255, 0.1), transparent);
  pointer-events: none;
}
.sc-overlay-foot {
  background: var(--color-surface-glass);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
}

@media (prefers-reduced-motion: reduce) {
  .sc-dist-part {
    animation: none;
  }
  .sc-kpi-line {
    transition: none;
  }
}

/* Workflow strip */
.sc-flow-step {
  position: relative;
  z-index: 1;
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 0.65rem;
  height: 100%;
  padding: 0.6rem 0.75rem;
  border-radius: var(--radius-md);
  border: 1px solid transparent;
  transition: background-color var(--motion-fast) var(--ease-out), border-color var(--motion-fast) var(--ease-out), transform var(--motion-base) var(--ease-spring);
}
a.sc-flow-step:hover {
  background: var(--color-surface-hover);
  border-color: var(--color-border);
  transform: translateY(-1px);
}
.sc-flow-step.is-current {
  background: var(--color-surface-selected);
  border-color: var(--color-border-accent);
  box-shadow: 0 10px 22px -16px var(--action-glow);
}
.sc-flow-num {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 800;
  color: var(--color-text-muted);
  background: var(--color-surface);
  box-shadow: inset 0 0 0 1.5px var(--color-border-strong);
}
.sc-flow-num.is-current {
  color: #fff;
  background: var(--brand-gradient);
  box-shadow: 0 0 0 4px var(--color-focus-ring);
}
.sc-flow-num.is-done {
  color: #fff;
  background: var(--accent-finance-grad);
  box-shadow: none;
}
.sc-flow-rail {
  display: none;
}
@media (min-width: 640px) {
  .sc-flow-rail {
    display: block;
    position: absolute;
    top: 50%;
    right: -0.5rem;
    width: 0.5rem;
    height: 2px;
    background: linear-gradient(90deg, var(--color-border-strong), var(--color-border));
  }
}

/* Filter row under the search bar: even columns that wrap. */
.sc-filter-row {
  padding-top: 0.75rem;
  border-top: 1px dashed var(--color-border);
}
.sc-filter-row > * {
  flex: 1 1 180px;
  min-width: 160px;
  max-width: 300px;
}

/* Record codes and record links in tables never break mid-number (SHP-00388, C-1322). */
.ui-table td > a,
.ui-table td > button.cell-primary,
.ui-table .font-mono {
  white-space: nowrap;
}
```

### dashboard.css  
_source: src/styles/dashboard.css_

```css
/* ==========================================================================
   SKY CARGO — Control Tower dashboard
   ========================================================================== */

/* Hero ------------------------------------------------------------------ */
.ct-hero {
  position: relative;
  overflow: hidden;
  isolation: isolate;
  border-radius: var(--radius-2xl);
  background: var(--hero-gradient);
  color: #f3f7ff;
  border: 1px solid rgba(143, 176, 255, 0.28);
  box-shadow: 0 30px 60px -32px rgba(16, 40, 120, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.12);
}
.ct-hero::before {
  /* fine radar grid */
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  background:
    linear-gradient(rgba(255, 255, 255, 0.05) 1px, transparent 1px) 0 0 / 28px 28px,
    linear-gradient(90deg, rgba(255, 255, 255, 0.05) 1px, transparent 1px) 0 0 / 28px 28px;
  mask-image: radial-gradient(ellipse 80% 90% at 70% 30%, #000 20%, transparent 75%);
}
.ct-hero::after {
  /* slow light sweep */
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  background: linear-gradient(110deg, transparent 35%, rgba(255, 255, 255, 0.08) 50%, transparent 65%);
  background-size: 250% 100%;
  animation: ct-sweep 9s var(--ease-in-out) infinite;
}
@keyframes ct-sweep {
  0%, 45% { background-position: 130% 0; }
  100% { background-position: -130% 0; }
}

.ct-glass {
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.14);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
}

.ct-dock-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  height: 38px;
  padding: 0 0.85rem 0 0.4rem;
  border-radius: 12px;
  font-size: 12.5px;
  font-weight: 600;
  color: #f3f7ff;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.14);
  transition:
    background-color var(--motion-fast) var(--ease-out),
    transform var(--motion-base) var(--ease-spring),
    border-color var(--motion-fast) var(--ease-out);
  white-space: nowrap;
}
.ct-dock-btn:hover {
  background: rgba(255, 255, 255, 0.16);
  border-color: rgba(255, 255, 255, 0.3);
  transform: translateY(-2px);
}
.ct-dock-btn .ct-dock-ico {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.16);
}

/* Route corridor -------------------------------------------------------- */
.ct-route-path {
  stroke-dasharray: 6 8;
  animation: ct-route-flow 2.2s linear infinite;
}
@keyframes ct-route-flow {
  to { stroke-dashoffset: -28; }
}
.ct-plane {
  offset-rotate: auto;
  animation: ct-fly 7s var(--ease-in-out) infinite;
}
.ct-ship {
  offset-rotate: auto;
  animation: ct-fly 14s linear infinite;
}
@keyframes ct-fly {
  0% { offset-distance: 0%; opacity: 0; }
  8% { opacity: 1; }
  92% { opacity: 1; }
  100% { offset-distance: 100%; opacity: 0; }
}
.ct-pulse {
  animation: ct-pulse 2.4s var(--ease-out) infinite;
  transform-origin: center;
  transform-box: fill-box;
}
@keyframes ct-pulse {
  0% { transform: scale(0.6); opacity: 0.8; }
  100% { transform: scale(2.6); opacity: 0; }
}

/* Station track */
.ct-station {
  position: relative;
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 6px;
  padding: 12px 12px 12px;
  border-radius: 14px;
  text-align: left;
  color: #f3f7ff;
  background: rgba(255, 255, 255, 0.07);
  border: 1px solid rgba(255, 255, 255, 0.12);
  transition:
    background-color var(--motion-fast) var(--ease-out),
    border-color var(--motion-fast) var(--ease-out),
    transform var(--motion-base) var(--ease-spring),
    box-shadow var(--motion-base) var(--ease-out);
}
.ct-station:hover,
.ct-station:focus-visible {
  background: rgba(255, 255, 255, 0.15);
  border-color: rgba(255, 255, 255, 0.32);
  transform: translateY(-3px);
  box-shadow: 0 16px 30px -18px rgba(0, 0, 0, 0.6);
}
.ct-station-bar {
  height: 4px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.12);
  overflow: hidden;
}
.ct-station-bar > span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, #8fb0ff, #2dd4e6);
  transform-origin: left;
  animation: step-fill 900ms var(--ease-out) both;
}
.ct-station-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: var(--ct-dot, #8fb0ff);
  box-shadow: 0 0 0 4px rgba(255, 255, 255, 0.08), 0 0 12px var(--ct-dot, #8fb0ff);
}
.ct-connector {
  position: absolute;
  top: 22px;
  right: -12px;
  width: 12px;
  height: 2px;
  background: linear-gradient(90deg, rgba(255, 255, 255, 0.35), rgba(255, 255, 255, 0.05));
}

/* Ring gauge ---------------------------------------------------------- */
.ct-ring-arc {
  transition: stroke-dashoffset 1100ms var(--ease-out);
}

/* Chart cards --------------------------------------------------------- */
.ct-legend-dot {
  width: 10px;
  height: 10px;
  border-radius: 3px;
  flex: none;
}
.ct-chart .recharts-cartesian-grid line {
  stroke: var(--chart-grid);
}
.ct-chart .recharts-text {
  fill: var(--chart-axis);
  font-size: 11px;
  font-weight: 500;
}
.ct-chart .recharts-tooltip-cursor {
  fill: var(--color-surface-selected);
}
.ct-chart-tooltip {
  min-width: 170px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  box-shadow: var(--shadow-dropdown);
  font-size: 12px;
}

/* Load board card */
.ct-load-card {
  position: relative;
  overflow: hidden;
}
.ct-load-card .ct-load-glow {
  position: absolute;
  top: -40px;
  right: -40px;
  width: 140px;
  height: 140px;
  border-radius: 999px;
  background: radial-gradient(circle, var(--card-accent-glow, rgba(47, 99, 255, 0.18)), transparent 70%);
  pointer-events: none;
  transition: transform var(--motion-slow) var(--ease-out);
}
.ct-load-card:hover .ct-load-glow {
  transform: scale(1.35);
}

/* Section reveal: cards rise in one after another as the page opens. */
.ct-rise > * {
  animation: page-enter 520ms var(--ease-enter) both;
}
.ct-rise > *:nth-child(1) { animation-delay: 40ms; }
.ct-rise > *:nth-child(2) { animation-delay: 100ms; }
.ct-rise > *:nth-child(3) { animation-delay: 160ms; }
.ct-rise > *:nth-child(4) { animation-delay: 220ms; }
.ct-rise > *:nth-child(5) { animation-delay: 280ms; }
.ct-rise > *:nth-child(n + 6) { animation-delay: 320ms; }

@media (prefers-reduced-motion: reduce) {
  .ct-hero::after,
  .ct-route-path,
  .ct-plane,
  .ct-ship,
  .ct-pulse,
  .ct-station-bar > span,
  .ct-rise > * {
    animation: none;
  }
  .ct-ring-arc {
    transition: none;
  }
  .ct-plane,
  .ct-ship {
    offset-distance: 55%;
  }
}
```

### components.css (global component layer; from index.css, @import lines removed)  
_source: src/index.css_

```css
@theme {
  --font-sans: 'Inter', ui-sans-serif, system-ui, sans-serif;
  --font-display: 'Plus Jakarta Sans Variable', 'Inter', ui-sans-serif, system-ui, sans-serif;
  --font-mono: 'JetBrains Mono', ui-monospace, monospace;
}

h1,
h2,
h3,
.font-display,
.page-title,
.section-title,
.metric-value {
  font-family: var(--font-display);
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

html,
body,
#root {
  width: 100%;
  max-width: 100%;
  min-width: 0;
  height: 100%;
  margin: 0;
  overflow-x: clip;
}

body {
  font-family: var(--font-sans);
  font-size: var(--type-body);
  line-height: var(--leading-normal);
  font-feature-settings: 'cv02', 'cv03', 'cv04', 'cv11', 'ss01';
  color: var(--color-text-primary);
  background-color: var(--color-page-bg);
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  text-rendering: optimizeLegibility;
}

/* Workspace wash — gives the neutral canvas depth instead of flat gray */
.app-canvas {
  position: relative;
  display: flex;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  background-color: var(--color-page-bg);
}
.app-canvas::before {
  content: '';
  position: fixed;
  inset: 0;
  pointer-events: none;
  background:
    var(--color-page-wash),
    linear-gradient(var(--color-page-grid) 1px, transparent 1px) 0 0 / 32px 32px,
    linear-gradient(90deg, var(--color-page-grid) 1px, transparent 1px) 0 0 / 32px 32px;
  mask-image: linear-gradient(180deg, #000 0%, rgba(0, 0, 0, 0.35) 55%, transparent 100%);
  z-index: 0;
}
.app-canvas > :not(.fixed):not(.absolute) {
  position: relative;
  z-index: 1;
}

/* ==========================================================================
   NUMERALS / MONEY
   ========================================================================== */
.tabular-nums,
.amount,
.ui-table td.amount,
.ui-table th.amount {
  font-variant-numeric: tabular-nums;
}

.amount {
  font-weight: 600;
  letter-spacing: -0.01em;
}

.amount-muted {
  font-variant-numeric: tabular-nums;
  color: var(--color-text-muted);
  font-weight: 500;
}

.amount-positive {
  color: var(--color-positive);
}
.amount-negative {
  color: var(--color-negative);
}

.currency-chip {
  display: inline-flex;
  align-items: center;
  height: 16px;
  padding: 0 5px;
  border-radius: var(--radius-xs);
  background: var(--color-currency-chip-bg);
  color: var(--color-currency-chip-text);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  font-variant-numeric: tabular-nums;
}

/* ==========================================================================
   SCROLLBARS
   ========================================================================== */
.scrollbar-thin {
  scrollbar-width: thin;
  scrollbar-color: var(--color-border-strong) transparent;
}
.scrollbar-thin::-webkit-scrollbar {
  height: 8px;
  width: 8px;
}
.scrollbar-thin::-webkit-scrollbar-thumb {
  background: var(--color-border-strong);
  border-radius: var(--radius-pill);
  border: 2px solid transparent;
  background-clip: padding-box;
}
.scrollbar-thin::-webkit-scrollbar-thumb:hover {
  background: var(--color-text-faint);
  background-clip: padding-box;
}
.scrollbar-thin::-webkit-scrollbar-track {
  background: transparent;
}

/* ==========================================================================
   SURFACE SYSTEM — multiple meaningful levels
   ========================================================================== */
.ui-card {
  position: relative;
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  background:
    radial-gradient(520px circle at var(--mx, 50%) var(--my, -200%), var(--card-spot), transparent 42%),
    linear-gradient(180deg, var(--color-surface) 0%, var(--color-surface-muted) 260%);
  box-shadow: var(--shadow-card), inset 0 1px 0 var(--card-edge);
  transition:
    box-shadow var(--motion-base) var(--ease-hover),
    border-color var(--motion-base) var(--ease-hover),
    transform var(--motion-base) var(--ease-hover);
}

/* Raised / metric block: subtle top sheen, no decorative geometry */
.ui-card-metric {
  overflow: hidden;
  background:
    radial-gradient(520px circle at var(--mx, 50%) var(--my, -200%), var(--card-spot), transparent 42%),
    linear-gradient(180deg, var(--surface-sheen-top) 0%, var(--surface-sheen-bottom) 100%),
    var(--color-surface);
  box-shadow: var(--shadow-card);
}

/* Accent-edge card: a 3px colored rail on the leading edge */
.ui-card-accent::before {
  /* Lit line along the top (was a left rail): same language as the KPI tiles. */
  content: '';
  position: absolute;
  top: 0;
  left: 18px;
  right: 18px;
  height: 2px;
  border-radius: 0 0 3px 3px;
  background: linear-gradient(90deg, transparent, var(--card-accent, var(--accent-ops-solid)), transparent);
  opacity: 0.55;
  pointer-events: none;
  transition: opacity var(--motion-base) var(--ease-out), left var(--motion-slow) var(--ease-out), right var(--motion-slow) var(--ease-out);
}
.ui-card-accent:hover::before {
  opacity: 1;
  left: 0;
  right: 0;
}

/* Inset / recessed panel — for grouped sub-content inside cards */
.ui-inset {
  border-radius: var(--radius-md);
  background: var(--color-surface-inset);
  border: 1px solid var(--color-border-soft);
  box-shadow: var(--shadow-inset);
}

/* Sunken well — used behind grouped form sections and lists */
.ui-well {
  border-radius: var(--radius-lg);
  background: var(--color-surface-sunken);
  border: 1px solid var(--color-border-soft);
}

/* Dark navy feature surface — for the most important financial figure */
.ui-card-dark {
  /* Accent text on the deep feature surface must stay readable in both themes. */
  --color-brand-accent: #8fe7f3;
  --color-text-secondary: #c7d6f5;
  position: relative;
  overflow: hidden;
  border-radius: var(--radius-lg);
  border: 1px solid rgba(93, 134, 255, 0.35);
  background: var(--hero-gradient);
  box-shadow: var(--shadow-dark);
  color: var(--color-text-inverse);
}
.ui-card-dark::after {
  content: '';
  position: absolute;
  inset: 0;
  background-image: linear-gradient(
    115deg,
    transparent 38%,
    rgba(255, 255, 255, 0.09) 50%,
    transparent 62%
  );
  background-size: 250% 100%;
  background-position: 120% 0;
  pointer-events: none;
  animation: sheen-sweep 7s var(--ease-in-out) infinite;
}
@keyframes sheen-sweep {
  0%, 55% { background-position: 120% 0; }
  100% { background-position: -120% 0; }
}

/* Interactive card motion */
.ui-card-interactive {
  transition:
    transform var(--motion-base) var(--ease-hover),
    box-shadow var(--motion-base) var(--ease-hover),
    border-color var(--motion-base) var(--ease-hover),
    background-color var(--motion-base) var(--ease-hover);
  will-change: transform;
}
.ui-card-interactive:hover {
  transform: translateY(-3px);
  box-shadow: var(--shadow-card-hover);
  border-color: var(--color-border-strong);
}
.ui-card-interactive:active {
  transform: translateY(0);
  transition-duration: var(--motion-micro);
}

/* Top-edge colour highlight that sweeps in on hover — premium SaaS micro-interaction */
.ui-card-interactive::after {
  content: '';
  position: absolute;
  inset: 0 0 auto 0;
  height: 2px;
  border-radius: var(--radius-lg) var(--radius-lg) 0 0;
  background: linear-gradient(
    90deg,
    transparent 0%,
    var(--card-accent, var(--accent-ops-solid)) 35%,
    var(--card-accent, var(--accent-ops-solid)) 65%,
    transparent 100%
  );
  opacity: 0;
  pointer-events: none;
  transition: opacity var(--motion-base) var(--ease-out);
}
.ui-card-interactive:hover::after {
  opacity: 0.9;
}
.ui-card-interactive:focus-visible::after {
  opacity: 0.6;
}

.ui-card-kpi {
  box-shadow: var(--shadow-card);
}

/* Persistent selected state for cards acting as filters */
.ui-card-selected {
  border-color: var(--card-accent, var(--accent-ops-solid));
  box-shadow: 0 0 0 1px var(--card-accent, var(--accent-ops-solid)),
    var(--shadow-card-hover);
}

@media (prefers-reduced-motion: reduce) {
  .ui-card-interactive:hover,
  .ui-card-interactive:active {
    transform: none;
  }
  .ui-card-metric:hover::after {
    transform: none;
  }
}

/* ==========================================================================
   ICON CONTAINERS — squircle chips with tinted surfaces
   ========================================================================== */
/* `display` is kept at zero specificity so Tailwind visibility utilities win */
:where(.icon-chip) {
  display: inline-flex;
}
.icon-chip {
  position: relative;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-md);
  background: var(--chip-bg, var(--accent-system-bg));
  color: var(--chip-fg, var(--accent-system-fg));
  box-shadow: inset 0 0 0 1px var(--chip-border, var(--accent-system-border));
  transition:
    transform var(--motion-base) var(--ease-hover),
    background-color var(--motion-base) var(--ease-out),
    box-shadow var(--motion-base) var(--ease-out),
    color var(--motion-base) var(--ease-out);
}
.icon-chip::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: linear-gradient(160deg, rgba(255, 255, 255, 0.55), transparent 62%);
  pointer-events: none;
  opacity: 0.85;
}
.icon-chip > svg {
  position: relative;
  z-index: 1;
  transition: transform var(--motion-base) var(--ease-spring);
}

.icon-chip-sm {
  width: 26px;
  height: 26px;
  border-radius: var(--radius-sm);
}
.icon-chip-md {
  width: 34px;
  height: 34px;
}
.icon-chip-lg {
  width: 42px;
  height: 42px;
  border-radius: var(--radius-lg);
}
.icon-chip-xl {
  width: 52px;
  height: 52px;
  border-radius: var(--radius-xl);
}

/* Hover treatments driven by the parent (group) hover */
.group:hover .icon-chip-lift {
  transform: translateY(-2px);
  box-shadow: inset 0 0 0 1px var(--chip-border, var(--accent-system-border)),
    0 6px 14px -6px var(--chip-glow, var(--accent-system-glow));
}
.group:hover .icon-chip-lift > svg {
  transform: scale(1.08);
}
.group:hover .icon-chip-tilt > svg {
  transform: rotate(-6deg) scale(1.06);
}
.group:hover .icon-chip-nudge > svg {
  transform: translateX(2px);
}
.icon-chip-solid {
  background: var(--chip-grad, var(--chip-solid, var(--accent-system-solid)));
  color: #fff;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.16),
    0 4px 12px -4px var(--chip-glow, var(--accent-system-glow));
}
.icon-chip-solid::after {
  background: linear-gradient(160deg, rgba(255, 255, 255, 0.28), transparent 58%);
}

@media (prefers-reduced-motion: reduce) {
  .group:hover .icon-chip-lift,
  .group:hover .icon-chip-lift > svg,
  .group:hover .icon-chip-tilt > svg,
  .group:hover .icon-chip-nudge > svg {
    transform: none;
  }
}

/* ==========================================================================
   SECTION HEADINGS / GROUPED SURFACES
   ========================================================================== */
.section-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  font-size: var(--type-meta);
  font-weight: 700;
  letter-spacing: var(--type-tracking-meta);
  text-transform: uppercase;
  color: var(--color-text-muted);
}
.section-eyebrow::before {
  content: '';
  width: 14px;
  height: 4px;
  border-radius: var(--radius-pill);
  background: var(--section-accent, var(--accent-system-solid));
  box-shadow: 0 0 10px var(--section-accent, transparent);
}

.panel-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 1rem 1.25rem;
  border-bottom: 1px solid var(--color-border-soft);
  background: transparent;
  border-radius: var(--radius-lg) var(--radius-lg) 0 0;
}

/* ==========================================================================
   STATUS CAPSULES
   ========================================================================== */
.status-capsule {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  height: 24px;
  padding: 0 0.6rem;
  border-radius: var(--radius-pill);
  border: 1px solid transparent;
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  transition:
    background-color var(--motion-base) var(--ease-out),
    color var(--motion-base) var(--ease-out),
    border-color var(--motion-base) var(--ease-out);
}
.status-dot {
  position: relative;
  width: 6px;
  height: 6px;
  flex: none;
  border-radius: 50%;
}
.status-dot-live::after {
  content: '';
  position: absolute;
  inset: -3px;
  border-radius: 50%;
  background: inherit;
  opacity: 0.45;
  animation: status-ping 1.9s var(--ease-in-out) infinite;
}
@keyframes status-ping {
  0% {
    transform: scale(0.6);
    opacity: 0.5;
  }
  70%,
  100% {
    transform: scale(1.5);
    opacity: 0;
  }
}

/* Badge morph when a status value changes */
@keyframes status-morph {
  0% {
    opacity: 0;
    transform: scale(0.9);
  }
  60% {
    opacity: 1;
    transform: scale(1.04);
  }
  100% {
    opacity: 1;
    transform: scale(1);
  }
}
.status-morph {
  animation: status-morph var(--motion-base) var(--ease-spring) both;
}

/* Compact lifecycle rail (Preparing → Loading → On The Way → Arrived → Closed) */
.lifecycle {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}
.lifecycle-seg {
  width: 16px;
  height: 4px;
  border-radius: var(--radius-pill);
  background: var(--color-border-strong);
  transition: background-color var(--motion-base) var(--ease-out),
    width var(--motion-base) var(--ease-out);
}
.lifecycle-seg.is-done {
  background: var(--lifecycle-accent, var(--accent-transport-solid));
  opacity: 0.45;
}
.lifecycle-seg.is-current {
  width: 22px;
  background: var(--lifecycle-accent, var(--accent-transport-solid));
}

/* ==========================================================================
   SEGMENTED CONTROL
   ========================================================================== */
.segmented {
  position: relative;
  display: inline-flex;
  padding: 3px;
  gap: 2px;
  border-radius: var(--radius-md);
  background: var(--color-surface-sunken);
  border: 1px solid var(--color-border-soft);
  box-shadow: var(--shadow-inset);
}
.segmented-item {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  height: 28px;
  padding: 0 0.625rem;
  border-radius: var(--radius-sm);
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-muted);
  white-space: nowrap;
  transition:
    color var(--motion-fast) var(--ease-out),
    background-color var(--motion-fast) var(--ease-out),
    box-shadow var(--motion-fast) var(--ease-out);
}
.segmented-item:hover {
  color: var(--color-text-primary);
}
.segmented-item[aria-selected='true'],
.segmented-item.is-active {
  background: var(--color-surface);
  color: var(--color-text-primary);
  box-shadow: var(--shadow-xs), 0 0 0 1px var(--color-border);
}

/* ==========================================================================
   TABLES — advanced ERP treatment
   ========================================================================== */
.ui-table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  font-size: var(--type-table);
  font-variant-numeric: tabular-nums;
}

.ui-table thead th {
  position: sticky;
  top: 0;
  z-index: 2;
  height: 46px;
  padding: 0.7rem 1.125rem;
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-text-faint);
  background: var(--color-surface-header);
  border-bottom: 1px solid var(--color-border);
  box-shadow: 0 1px 0 var(--color-border);
  white-space: nowrap;
  backdrop-filter: blur(8px);
}

.ui-table thead th.is-sortable {
  cursor: pointer;
  transition: color var(--motion-fast) var(--ease-out),
    background-color var(--motion-fast) var(--ease-out);
}
.ui-table thead th.is-sortable:hover {
  color: var(--color-text-primary);
  background: var(--color-surface-muted);
}
.ui-table thead th.is-sorted {
  color: var(--accent-ops-fg);
}

.ui-table tbody td {
  height: var(--table-row-height);
  padding: 0.75rem 1.125rem;
  color: var(--color-text-primary);
  border-bottom: 1px solid var(--color-border-soft);
  vertical-align: middle;
}

.ui-table tbody tr {
  cursor: default;
  position: relative;
  transition:
    background-color var(--motion-fast) var(--ease-out),
    box-shadow var(--motion-fast) var(--ease-out);
}

.ui-table tbody tr:nth-child(even) {
  background: color-mix(in oklab, var(--color-surface-inset) 40%, transparent);
}

.ui-table tbody tr:hover {
  background: linear-gradient(90deg, var(--color-surface-selected) 0%, var(--color-surface-hover) 40%);
  box-shadow: inset 3px 0 0 var(--row-accent, var(--accent-ops-solid));
}

.ui-table tbody tr.is-selected {
  background: var(--color-surface-selected);
  box-shadow: inset 3px 0 0 var(--accent-ops-solid);
}

.ui-table tbody tr.is-clickable {
  cursor: pointer;
}
.ui-table tbody tr.is-clickable:hover td:first-child {
  color: var(--accent-ops-fg);
}
.ui-table tbody tr.is-clickable:active {
  background: var(--color-surface-selected);
}

.ui-table tbody tr:last-child td {
  border-bottom: none;
}

.ui-table .col-actions {
  width: 2.75rem;
  text-align: right;
}

.ui-table .col-numeric,
.ui-table td.col-numeric,
.ui-table th.col-numeric {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

/* Primary cell text hierarchy */
.cell-primary {
  font-weight: 600;
  color: var(--color-text-primary);
  transition: color var(--motion-fast) var(--ease-out);
}
.cell-secondary {
  color: var(--color-text-muted);
  font-size: var(--type-meta);
}

/* Row action reveal — visible on hover/focus, always visible on touch */
.row-actions {
  display: inline-flex;
  align-items: center;
  gap: 0.125rem;
  opacity: 0;
  transform: translateX(4px);
  transition:
    opacity var(--motion-fast) var(--ease-out),
    transform var(--motion-fast) var(--ease-out);
}
tr:hover .row-actions,
tr:focus-within .row-actions,
.row-actions:focus-within,
.row-actions.is-open {
  opacity: 1;
  transform: translateX(0);
}
@media (hover: none) {
  .row-actions {
    opacity: 1;
    transform: none;
  }
}

/* Sticky first column where justified */
.ui-table .col-sticky {
  position: sticky;
  left: 0;
  z-index: 1;
  background: var(--color-surface);
  box-shadow: var(--shadow-sticky);
}
.ui-table tbody tr:hover .col-sticky {
  background: var(--color-surface-hover);
}

/* Horizontal scroll fades on both edges */
.table-scroll {
  position: relative;
}
.table-scroll::before,
.table-scroll::after {
  content: '';
  pointer-events: none;
  position: absolute;
  top: 0;
  bottom: 0;
  width: 32px;
  opacity: 0;
  z-index: 3;
  transition: opacity var(--motion-base) var(--ease-out);
}
.table-scroll::before {
  left: 0;
  background: linear-gradient(to left, transparent, var(--color-scroll-fade));
}
.table-scroll::after {
  right: 0;
  background: linear-gradient(to right, transparent, var(--color-scroll-fade));
}
.table-scroll.is-scrollable-right::after {
  opacity: 1;
}
.table-scroll.is-scrollable-left::before {
  opacity: 1;
}

/* ==========================================================================
   MOTION — page, panels, modals, drawers, feedback
   ========================================================================== */
@keyframes page-enter {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
.page-enter {
  width: 100%;
  max-width: 100%;
  min-width: 0;
  animation: page-enter var(--motion-page) var(--ease-enter) both;
}

/* Major sections of a routed page enter with a small stagger behind the shell */
.page-enter > .page-container > *,
.page-enter > .page-shell > * {
  animation: page-enter var(--motion-base) var(--ease-enter) both;
}
.page-enter > .page-container > *:nth-child(1) {
  animation-delay: 30ms;
}
.page-enter > .page-container > *:nth-child(2) {
  animation-delay: 70ms;
}
.page-enter > .page-container > *:nth-child(3) {
  animation-delay: 105ms;
}
.page-enter > .page-container > *:nth-child(4) {
  animation-delay: 135ms;
}
.page-enter > .page-container > *:nth-child(n + 5) {
  animation-delay: 160ms;
}

/* Thin route-change progress rail */
@keyframes route-progress {
  0% {
    transform: scaleX(0);
    opacity: 1;
  }
  75% {
    transform: scaleX(0.82);
    opacity: 1;
  }
  100% {
    transform: scaleX(1);
    opacity: 0;
  }
}
.route-progress {
  position: absolute;
  top: 0;
  left: 0;
  height: 2px;
  width: 100%;
  transform-origin: 0 50%;
  z-index: 40;
  background: linear-gradient(
    90deg,
    var(--accent-ops-solid),
    var(--accent-transport-solid) 55%,
    var(--color-brand-accent)
  );
  animation: route-progress 420ms var(--ease-out) both;
}

@keyframes page-exit {
  from {
    opacity: 1;
    transform: translateY(0);
  }
  to {
    opacity: 0;
    transform: translateY(-4px);
  }
}
.page-exit {
  animation: page-exit 120ms var(--ease-exit) both;
}

/* Staggered section entrance for major page blocks */
.stagger-in > * {
  animation: page-enter var(--motion-page) var(--ease-enter) both;
}
.stagger-in > *:nth-child(1) {
  animation-delay: 0ms;
}
.stagger-in > *:nth-child(2) {
  animation-delay: 45ms;
}
.stagger-in > *:nth-child(3) {
  animation-delay: 85ms;
}
.stagger-in > *:nth-child(4) {
  animation-delay: 115ms;
}
.stagger-in > *:nth-child(5) {
  animation-delay: 140ms;
}
.stagger-in > *:nth-child(n + 6) {
  animation-delay: 160ms;
}

@keyframes panel-enter {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
.panel-enter {
  animation: panel-enter var(--motion-base) var(--ease-enter) both;
}

@keyframes dialog-fade-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes table-enter {
  from {
    opacity: 0;
    transform: translateY(4px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
.table-enter {
  animation: table-enter var(--motion-base) var(--ease-enter) both;
}

@keyframes backdrop-enter {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
@keyframes modal-enter {
  from {
    opacity: 0;
    transform: scale(0.97) translateY(10px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
@keyframes drawer-left-enter {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: none;
  }
}
.drawer-left-enter {
  animation: drawer-left-enter var(--motion-slow) var(--ease-drawer) both;
}
@keyframes drawer-enter {
  from {
    transform: translateX(100%);
  }
  to {
    transform: none;
  }
}
@keyframes toast-enter {
  from {
    opacity: 0;
    transform: translateY(-10px) scale(0.98);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
@keyframes skeleton-shimmer {
  0% {
    background-position: 100% 0;
  }
  100% {
    background-position: -100% 0;
  }
}

.backdrop-enter {
  animation: backdrop-enter var(--motion-base) var(--ease-out) both;
}
.modal-enter {
  animation: modal-enter var(--motion-base) var(--ease-modal) forwards;
}
.drawer-panel-enter {
  animation: drawer-enter var(--motion-slow) var(--ease-drawer) both;
}
.toast-enter {
  animation: toast-enter var(--motion-fast) var(--ease-spring) both;
}

/* Content inside dialogs staggers very slightly behind the shell.
   Opacity-only — avoid lingering transforms that break fixed/click coords. */
.dialog-stagger > * {
  animation: dialog-fade-in var(--motion-base) var(--ease-enter) both;
}
.dialog-stagger > *:nth-child(1) {
  animation-delay: 60ms;
}
.dialog-stagger > *:nth-child(2) {
  animation-delay: 95ms;
}
.dialog-stagger > *:nth-child(n + 3) {
  animation-delay: 125ms;
}

/* Skeletons: shimmer + staggered appearance */
.skeleton-pulse {
  background: linear-gradient(
    90deg,
    var(--color-surface-muted) 0%,
    var(--color-skeleton-mid) 45%,
    var(--color-surface-muted) 90%
  );
  background-size: 200% 100%;
  animation: skeleton-shimmer 1.5s var(--ease-in-out) infinite;
}
@keyframes skeleton-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
.skeleton-row {
  animation: skeleton-in var(--motion-base) var(--ease-out) both;
}

/* Action feedback */
@keyframes feedback-success {
  0% {
    opacity: 0;
    transform: scale(0.7);
  }
  55% {
    opacity: 1;
    transform: scale(1.08);
  }
  100% {
    opacity: 1;
    transform: scale(1);
  }
}
.feedback-success {
  animation: feedback-success var(--motion-base) var(--ease-spring) both;
}

@keyframes feedback-shake {
  0%,
  100% {
    transform: translateX(0);
  }
  20% {
    transform: translateX(-3px);
  }
  45% {
    transform: translateX(3px);
  }
  70% {
    transform: translateX(-2px);
  }
}
.feedback-shake {
  animation: feedback-shake 260ms var(--ease-in-out) both;
}

@keyframes field-error-in {
  from {
    opacity: 0;
    transform: translateY(-3px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
.field-error-in {
  animation: field-error-in var(--motion-fast) var(--ease-out) both;
}

@keyframes sync-spin {
  to {
    transform: rotate(360deg);
  }
}
.sync-spin {
  animation: sync-spin 1.1s linear infinite;
}

@keyframes soft-pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.55;
  }
}
.soft-pulse {
  animation: soft-pulse 1.8s var(--ease-in-out) infinite;
}

/* Tooltip */
@keyframes tooltip-in {
  from {
    opacity: 0;
    transform: scale(0.94) translateY(3px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
.tooltip-surface {
  position: absolute;
  z-index: 60;
  max-width: 240px;
  padding: 0.35rem 0.6rem;
  border-radius: var(--radius-sm);
  background: var(--navy-800);
  color: var(--color-text-inverse);
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.35;
  letter-spacing: 0.01em;
  box-shadow: var(--shadow-dropdown);
  pointer-events: none;
  animation: tooltip-in var(--motion-fast) var(--ease-spring) both;
}

@media (prefers-reduced-motion: reduce) {
  .page-enter,
  .page-exit,
  .panel-enter,
  .table-enter,
  .backdrop-enter,
  .modal-enter,
  .drawer-panel-enter,
  .drawer-left-enter,
  .toast-enter,
  .stagger-in > *,
  .dialog-stagger > *,
  .page-enter > .page-container > *,
  .page-enter > .page-shell > *,
  .route-progress,
  .skeleton-row,
  .feedback-success,
  .feedback-shake,
  .field-error-in,
  .status-morph,
  .tooltip-surface,
  .sync-spin,
  .soft-pulse,
  .status-dot-live::after {
    animation: none;
  }
  .skeleton-pulse {
    animation: none;
    background: var(--color-surface-muted);
    opacity: 0.7;
  }
}

/* ==========================================================================
   EMPTY STATES — geometric backdrop composition
   ========================================================================== */
.empty-deco {
  position: relative;
  isolation: isolate;
}
.empty-deco::before {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  width: 260px;
  height: 260px;
  transform: translate(-50%, -62%);
  border-radius: 50%;
  background:
    radial-gradient(circle at 50% 50%, rgba(59, 91, 219, 0.07), transparent 66%);
  z-index: -1;
}
.empty-deco::after {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  width: 118px;
  height: 118px;
  transform: translate(-50%, -132%) rotate(45deg);
  border: 1px dashed var(--color-border-strong);
  border-radius: var(--radius-xl);
  opacity: 0.55;
  z-index: -1;
}

/* ==========================================================================
   RIGHT DRAWER — portaled to document.body, viewport-locked
   ========================================================================== */
.ui-drawer-root {
  position: fixed;
  inset: 0;
  z-index: 1300;
  width: 100%;
  max-width: 100%;
  height: 100dvh;
  max-height: 100dvh;
  overflow: hidden;
  pointer-events: none;
}
.ui-drawer-root > * {
  pointer-events: auto;
}
.ui-drawer-backdrop {
  position: absolute;
  inset: 0;
}
.ui-drawer-panel {
  position: absolute;
  top: 0;
  right: 0;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  min-width: 0;
  width: 100%;
  max-width: 100%;
  height: 100%;
  max-height: 100%;
  overflow: hidden;
}
@media (min-width: 768px) {
  .ui-drawer-panel {
    width: min(520px, 92vw);
    max-width: 92vw;
  }
  .ui-drawer-panel.is-wide {
    width: min(640px, 92vw);
    max-width: 92vw;
  }
}
@media (min-width: 1024px) {
  .ui-drawer-panel {
    width: min(520px, calc(100vw - 24px));
    max-width: calc(100vw - 24px);
  }
  .ui-drawer-panel.is-wide {
    width: min(640px, calc(100vw - 24px));
    max-width: calc(100vw - 24px);
  }
}
.ui-drawer-body {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scroll-padding-bottom: 1.5rem;
}
.ui-drawer-body input:not([type='checkbox']):not([type='radio']),
.ui-drawer-body select,
.ui-drawer-body textarea {
  box-sizing: border-box;
  width: 100%;
  max-width: 100%;
  min-width: 0;
}
/* Tick boxes keep their own size inside forms (they used to be stretched to the full width). */
.ui-drawer-body input[type='checkbox'],
.ui-drawer-body input[type='radio'] {
  flex: none;
  width: 1rem;
  height: 1rem;
}

/* ==========================================================================
   MODAL — portaled to document.body, viewport-centered
   ========================================================================== */
.ui-modal-root {
  position: fixed;
  inset: 0;
  z-index: 1400;
  box-sizing: border-box;
  display: flex;
  width: 100%;
  max-width: 100%;
  height: 100dvh;
  max-height: 100dvh;
  align-items: center;
  justify-content: center;
  padding: 12px;
  overflow: hidden;
}
.ui-modal-root.is-sheet {
  align-items: flex-end;
}
.ui-modal-backdrop {
  position: absolute;
  inset: 0;
}
.ui-modal-panel {
  position: relative;
  z-index: 1;
  box-sizing: border-box;
  display: flex;
  min-width: 0;
  width: min(460px, calc(100vw - 24px));
  max-width: calc(100vw - 24px);
  max-height: min(90dvh, calc(100dvh - 24px));
  flex-direction: column;
  overflow: hidden;
}
@media (min-width: 768px) {
  .ui-modal-root {
    padding: 16px;
  }
  .ui-modal-root.is-sheet {
    align-items: center;
  }
  .ui-modal-panel {
    width: min(460px, calc(100vw - 32px));
    max-width: calc(100vw - 32px);
    max-height: min(90dvh, calc(100dvh - 32px));
  }
}

/* ==========================================================================
   PAGE LAYOUT + TYPOGRAPHY
   ========================================================================== */
.page-container {
  padding: var(--page-padding);
  max-width: min(var(--content-max-width), 100%);
  margin: 0 auto;
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
}

/* Grid/flex children default to min-content width; tables blow out the page without this. */
.page-container .grid > *,
.page-shell .grid > * {
  min-width: 0;
}

.page-title {
  font-size: var(--type-page-title);
  font-weight: 800;
  line-height: var(--leading-tight);
  letter-spacing: -0.028em;
  color: var(--color-text-primary);
}

.page-subtitle {
  font-size: var(--type-label);
  line-height: var(--leading-snug);
  color: var(--color-text-muted);
}

.section-title {
  font-size: var(--type-section-title);
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--color-text-primary);
}

.metric-label {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--color-text-secondary);
}

.metric-value {
  font-size: var(--type-kpi);
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.03em;
  font-variant-numeric: tabular-nums;
  color: var(--color-text-primary);
}

/* ==========================================================================
   FOCUS
   ========================================================================== */
:focus-visible {
  outline: 2px solid var(--color-brand-primary);
  outline-offset: 2px;
}

button:focus:not(:focus-visible),
input:focus:not(:focus-visible),
select:focus:not(:focus-visible),
textarea:focus:not(:focus-visible) {
  outline: none;
}

/* Animated focus ring for form controls */
.focus-ring-animated {
  transition:
    border-color var(--motion-fast) var(--ease-out),
    box-shadow var(--motion-base) var(--ease-out),
    background-color var(--motion-fast) var(--ease-out);
}
.focus-ring-animated:focus-visible,
.focus-ring-animated:focus {
  outline: none;
  border-color: var(--color-brand-primary);
  box-shadow: var(--shadow-focus);
}

/* Progress steps fill from the left, so a status change reads as movement. */
@keyframes step-fill {
  from { transform: scaleX(0); }
  to { transform: scaleX(1); }
}
.step-bar {
  transform-origin: left;
  animation: step-fill var(--motion-slow) var(--ease-out) both;
}
/* Toast timer: a thin line that shrinks while the message is on screen. */
@keyframes toast-timer {
  from { transform: scaleX(1); }
  to { transform: scaleX(0); }
}
.toast-timer {
  transform-origin: left;
  animation: toast-timer var(--toast-life, 4500ms) linear both;
}
@media (prefers-reduced-motion: reduce) {
  .step-bar,
  .toast-timer {
    animation: none;
  }
}

/* Section tabs: the underline slides in under the active tab. */
.workspace-tab::after {
  content: '';
  position: absolute;
  inset-inline: 0.875rem;
  bottom: -1px;
  height: 2px;
  border-radius: 2px;
  background: var(--color-brand-link);
  transform: scaleX(0);
  transform-origin: center;
  transition: transform var(--motion-base) var(--ease-out);
}
.workspace-tab.is-active::after {
  transform: scaleX(1);
}
@media (prefers-reduced-motion: reduce) {
  .workspace-tab::after {
    transition: none;
  }
}
```

---
End of prompt. Build the new application's screens from these tokens, classes and component specifications.
