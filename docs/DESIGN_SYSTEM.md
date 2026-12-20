# Flowmetrics Design System

Restrained, professional color hierarchy and component guidelines for the Flowmetrics marketing site and Operational Intelligence Workspace.

## 1. Brand Palette

| Name | Hex | Approved Role |
| --- | --- | --- |
| Deep Plum | `#190019` | Sidebar background (both themes), light-mode headings & primary text |
| Royal Violet | `#2B124C` | Active sidebar navigation surface, primary button hover (light), dark highlight |
| Muted Purple | `#522B5B` | Solid primary buttons, progress bars, brand mark |
| Dusty Mauve | `#854F6C` | Links, selected controls, active accents, primary button hover (dark) |
| Rose Mauve | `#DFB6B2` | Sparing strong borders, dark-mode links & active accents |
| Warm Blush | `#FBE4D8` | Sparing soft tints & hero/CTA subtle highlight wash |
| Soft Cream | `#FFE9DF` | Text on Deep Plum sidebar & Muted Purple buttons, dark-mode headings |

## 2. Color Hierarchy & Restraint Rules

1. **Main workspace backgrounds**: Warm white (`#FCF8F5`) in light mode; deep obsidian (`#140417`) in dark mode.
2. **Cards, tables, forms, dialogs**: Solid white (`#FFFFFF`) in light mode; solid deep plum-neutral (`#1F0B26`) in dark mode. Never mix blush/purple/mauve tints across every card.
3. **Sidebar**: Always solid Deep Plum (`#190019`) with Soft Cream (`#FFE9DF`) text, regardless of light/dark toggle.
4. **Active sidebar item**: Restrained Royal Violet (`#2B124C`) surface with Soft Cream text and Rose Mauve (`#DFB6B2`) icon highlight.
5. **Primary buttons**: Solid Muted Purple (`#522B5B`) with Soft Cream (`#FFE9DF`) text.
6. **Secondary buttons**: Solid white (`#FFFFFF`) or neutral surface with subtle border (`--color-line`).
7. **Headings & important text**: Deep Plum (`#190019`) in light mode; Soft Cream (`#FFE9DF`) in dark mode.
8. **Links, active states, selected controls**: Dusty Mauve (`#854F6C`) in light mode; Rose Mauve (`#DFB6B2`) in dark mode.
9. **Rose Mauve, Warm Blush, Soft Cream**: Used sparingly for soft highlights, subtle borders, and hero/CTA accents — never as noisy full-page backgrounds.
10. **Gradients**: Strictly limited to `.fm-hero-bg` (landing hero) and `.fm-highlight-bg` (landing CTA highlight). Never use gradients on buttons, cards, tables, avatars, logo marks, progress bars, or navigation items.
11. **Semantic status colors**: Kept distinct and accessible across both themes:
    - Success: `#245D47` (light) / `#6FC2A2` (dark)
    - Warning: `#8A4F14` (light) / `#E5B07A` (dark)
    - Danger: `#9B233F` (light) / `#F0829B` (dark)
    - Info: `#522B5B` (light) / `#DFB6B2` (dark)
12. **Tokens only**: Always use centralized CSS/Tailwind tokens (`bg-ink`, `bg-surface`, `bg-signal`, `text-signal-text`, `text-link`, `border-line`, `bg-sidebar-bg`, `text-sidebar-text`, etc.) — avoid hardcoded hex values or arbitrary Tailwind colors (`emerald-*`, `rose-*`, `amber-*`, `slate-*`, `text-white`, `bg-black`).

## 3. Centralized Tokens (`app/globals.css`)

- Surfaces: `--color-ink`, `--color-surface`, `--color-surface-2`, `--color-surface-subtle`
- Borders: `--color-line`, `--color-line-strong`
- Text: `--color-text`, `--color-muted`
- Actions & links: `--color-signal`, `--color-signal-hover`, `--color-signal-text`, `--color-link`, `--color-accent`
- Sidebar: `--color-sidebar-bg`, `--color-sidebar-surface`, `--color-sidebar-border`, `--color-sidebar-text`, `--color-sidebar-muted`, `--color-sidebar-hover`, `--color-sidebar-active`, `--color-sidebar-accent`
- Status: `--color-success`, `--color-warning`, `--color-danger`, `--color-info`
- Reserved gradients: `--gradient-hero` (`.fm-hero-bg`), `--gradient-highlight` (`.fm-highlight-bg`)

## 4. Shared Components

- `components/ui/Button.tsx` — Solid `primary`, `secondary`, `ghost`, `danger` variants.
- `components/ui/Icons.tsx` — 1.75px stroke SVG icon set.
- `components/ui/AdminPrimitives.tsx` — `PageHeader`, `Card`, `StatCard`, `Badge`, `StatusDot`, `EmptyState`, `ErrorState`, `LoadingSkeleton`, `TableSkeleton`, `Modal`.
- `components/ui/ThemeToggle.tsx` — Supports `default` (workspace) and `sidebar` (on Deep Plum) styling variants.

## 5. Accessibility & Motion

- Contrast verified for `#FFE9DF` on `#522B5B` / `#190019` / `#2B124C`, `#190019` on `#FFFFFF` / `#FCF8F5`, and `#854F6C` on `#FFFFFF`.
- `:focus-visible` uses `--color-link` outline rings.
- Active sidebar navigation sets `aria-current="page"`.
- Modals close on `Escape` and declare `role="dialog" aria-modal="true"`.
- `prefers-reduced-motion` disables transitions and pulse animations.
