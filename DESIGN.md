# DESIGN.md — "Media Cinematic" theme

> The app's visual system (`app/`) — the **how it looks**. Strategy, users, and
> principles (the **why**) live in [`PRODUCT.md`](PRODUCT.md). The source of truth
> for the tokens is [`app/src/app/globals.css`](app/src/app/globals.css)
> (`@theme inline` + `:root/.dark`); the fonts live in
> [`app/src/app/layout.tsx`](app/src/app/layout.tsx). This doc maps the mockup → app tokens.

## Chosen direction

Among the mockups we explored, we picked **Media Cinematic** (prototype:
`design-mockups/4-media-cinematic.html`, kept **gitignored** as a reference).
The idea: **the media is the hero**. A rich near-black background washed with
glows tinted by the color of the media, "glassy" surfaces floating on top, and a
band of warm colors (coral→magenta) with a violet spark — used **sparingly**, as
if "pulled" from the videos. **Dark by default**, with an opt-in light twin
(see [Light theme](#light-theme)).

## Typography

| Role | Font | Where | Variable |
|---|---|---|---|
| Display — titles, hero, @profiles | **Clash Display** (600/700) | headings, handles | `--font-clash` / `font-heading` |
| Text/UI — body, labels, buttons | **Hanken Grotesque** | `<html>` base | `--font-hanken` / `font-sans` |
| Data — numbers, durations, paths, ids | **JetBrains Mono** | metrics, paths | `--font-jetbrains` / `font-mono` |

Clash is self-hosted (Fontshare, `app/src/fonts/clash/*.woff2`) so it works
offline/in Docker; the others come from `next/font/google`.

## Palette

The brand "sparks" (coral/magenta/violet) appear on primary buttons, progress
bars, focus, and the brand separator — **never** as the background of large
areas. Green = success. The hex is the mockup's; the app uses the **oklch
equivalent** (wider gamut, mixes better).

| Token | Tailwind | Mockup (hex) | App (oklch) | Use |
|---|---|---|---|---|
| Coral | `coral` / `primary` | `#ff4d6d` | `oklch(0.665 0.214 12)` | primary accent, CTAs, focus, note links |
| Magenta | `magenta` | `#ff5ca8` | `oklch(0.69 0.205 350)` | middle of the gradient, "live" |
| Violet | `violet` | `#8b5cf6` | `oklch(0.62 0.205 285)` | cool spark, end of the gradient |
| Green | `good` | `#4ade80` | `oklch(0.78 0.16 152)` | done / success |
| Amber | `chart-5` | `#ffb84d` | `oklch(0.8 0.14 80)` | warnings / count in progress |
| Background | `background` | `#0b0a0e` | `oklch(0.145 0.012 295)` | near-black with a faint violet undertone |
| Card | `card` | `rgba(28,24,34,.55)` | `oklch(0.185 0.016 295)` | surfaces (with `.glass`) |
| Text | `foreground` | `#f2f0f5` | `oklch(0.955 0.006 300)` | main text |
| Faint text | `muted-foreground` | `#a59fb0` | `oklch(0.715 0.022 295)` | secondary |
| Line | `border` | `rgba(255,255,255,.08)` | `oklch(1 0 0 / 9%)` | neutral borders/dividers |

### Signature gradient

`coral → magenta → violet` (`linear-gradient(90deg, …)`). It paints the primary
button, the progress bar, and the **`BrandRule`** (the hairline that separates
sections — see [`app/src/components/BrandRule.tsx`](app/src/components/BrandRule.tsx)),
which fades out at both ends via `mask-image`.

## Surfaces and atmosphere

- **`.glass`** — `color-mix` of the card at 64% + `backdrop-filter: blur(20px) saturate(1.4)` + a `--border` border. This is how the panels "float".
- **`body` atmosphere** — two tinted `radial-gradient`s (coral top-right, violet left) over the `background`, via `--glow-coral`/`--glow-violet`, `background-attachment: fixed`.
- **Radii** — base `--radius: 0.9rem`, scaled across `--radius-sm…4xl`.
- **Motion** — `animate-live` (the "live" pulse), `hero-tile` (the hero media-wall drift), the loading shimmer; all respect `prefers-reduced-motion`.

## Light theme

A sun/moon button at the top of every page (`ThemeToggle`) flips between dark
and light. The app **starts dark**, and the choice is saved in the browser
(`next-themes`, `localStorage["theme"]`). A small inline script applies it
before the first paint, so a reload doesn't flash dark. `next-themes` sets the
class on `<html>`: `:root` holds the **light** values (plus shared tokens like
`--radius`), and `.dark` overrides the colors. Tailwind's `dark:` variant
follows the same class.

Light is the daytime twin of Media Cinematic, not a generic white theme. The
background is an off-white tinted toward the brand violet (not cream). Panels
are white glass. The two glows stay, but fainter. The brand hues go one step
deeper so text clears WCAG AA (≥4.5:1, measured on `card`).

| Token | Light (oklch) | Dark (oklch) |
|---|---|---|
| `background` | `0.975 0.005 295` | `0.145 0.012 295` |
| `card` | `0.995 0.003 295` | `0.185 0.016 295` |
| `foreground` | `0.2 0.02 295` | `0.955 0.006 300` |
| `muted-foreground` | `0.47 0.022 295` | `0.715 0.022 295` |
| `primary` | `0.58 0.215 12` | `0.665 0.214 12` |
| `coral` / `magenta` / `violet` | `0.57 0.21 12` / `0.57 0.21 350` / `0.52 0.21 285` | `0.665 0.214 12` / `0.69 0.205 350` / `0.62 0.205 285` |
| `good` / `amber` / `cyan` | `0.52 0.14 152` / `0.56 0.12 70` / `0.52 0.1 218` | `0.78 0.16 152` / `0.82 0.135 75` / `0.72 0.11 218` |
| `border` | `0.2 0.02 295 / 11%` | `1 0 0 / 9%` |
| `--glow-coral` / `--glow-violet` | alpha `0.1` / `0.09` | alpha `0.16` / `0.14` |
| `--shadow-color` | `0.3 0.04 295 / 0.22` | `0 0 0 / 0.85` |

**What stays the same in both themes:** anything drawn **on top of the media**.
That covers the tile badges (`bg-black/55 text-white`), the play button, and
`text-white` over brand or network gradients (avatars, logo, `NetworkCard`).
They sit on the video, not on the page.

## Usage rules

1. Brand color is an **accent**, not a fill — large backgrounds stay `background`/`card`.
2. Numbers/paths/ids always in **mono** (they read as "machine output").
3. Titles and @profiles in **Clash**; everything else in Hanken.
4. Divider between sections = **`BrandRule`** (gradient); a neutral divider inside a card = a `--border` border.
5. **Both themes, always.** Dark is the default and the signature look, and
   light is the opt-in twin. Every new color token goes in **both** `:root`
   (light) and `.dark`. On page chrome, never use a fixed `white/x`, `black/x`
   or `-400` status shade. Use a token (`bg-foreground/[0.04]`,
   `var(--shadow-color)`), or pair a shade with its `dark:` twin
   (`text-amber-800 dark:text-amber-400`). Media overlays are the exception
   (see [Light theme](#light-theme)).
