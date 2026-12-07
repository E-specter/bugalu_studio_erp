---
id: diseno-figma-v2-guia-brutalista-v1
titulo: Figma V2 — Guía brutalista V1 (86:20)
estado: borrador
depende_de: [diseno-figma-v2]
---

---
version: alpha
name: "bugalu_studio_erp"
description: "Design tokens extracted by DesignAgent from 1 Figma frame."
colors:
  color-brand-primary: "#e1c9e3"
  color-ink-950: "#231f20"
  color-mist-100: "#ebebff"
  color-text-primary: "#231f20"
  color-text-secondary: "#262757"
typography:
  display:
    fontFamily: "Unbounded"
    fontSize: 48px
    fontWeight: 900
    lineHeight: 1
    letterSpacing: "0"
  headline:
    fontFamily: "Unbounded"
    fontSize: 28px
    fontWeight: 900
    letterSpacing: "-0.01"
  headline-2:
    fontFamily: "Unbounded"
    fontSize: 24px
    fontWeight: 800
    letterSpacing: "0"
  title:
    fontFamily: "Unbounded"
    fontSize: 22px
    fontWeight: 900
    letterSpacing: "0"
  body-lg:
    fontFamily: "Unbounded"
    fontSize: 18px
    fontWeight: 800
    letterSpacing: "0"
  body-lg-2:
    fontFamily: "Unbounded"
    fontSize: 16px
    fontWeight: 800
    letterSpacing: "0"
  body-lg-3:
    fontFamily: "Geist"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0"
  body:
    fontFamily: "Geist Mono"
    fontSize: 14px
    fontWeight: 700
    letterSpacing: "0"
spacing:
  xs: 4px
  sm: 6px
  md: 8px
  lg: 12px
  xl: 16px
  xxl: 20px
  xxxl: 24px
rounded:
  none: 0px
components:
  logo-icon-texto:
  logo-icon:
  logo-texto:
---

## Overview

**bugalu_studio_erp** — tokens and guidance derived from 1 Figma frame: `bugalu-brutalist-design-guide`.

The YAML frontmatter above holds the normative token values; the prose below is context for applying them. Token values are inferred from the design, so verify names before relying on them as a formal system.

## Colors

- `color-brand-primary` — #e1c9e3
- `color-ink-950` — #231f20
- `color-mist-100` — #ebebff
- `color-text-primary` — #231f20
- `color-text-secondary` — #262757

## Typography

- `display` — Unbounded, 48px, weight 900
- `headline` — Unbounded, 28px, weight 900
- `headline-2` — Unbounded, 24px, weight 800
- `title` — Unbounded, 22px, weight 900
- `body-lg` — Unbounded, 18px, weight 800
- `body-lg-2` — Unbounded, 16px, weight 800
- `body-lg-3` — Geist, 16px, weight 400
- `body` — Geist Mono, 14px, weight 700

## Layout

- `bugalu-brutalist-design-guide`: vertical auto-layout, gap 48

## Elevation & Depth

Flat — no drop shadows detected. Use borders and surface contrast for depth.

## Shapes

Square corners throughout (no corner radius detected).

## Components

- `logo-icon-texto`
- `logo-icon`
- `logo-texto`

## Do's and Don'ts

- **Do** use the token values in the frontmatter verbatim; treat them as the source of truth.
- **Do** reference color tokens (e.g. `{colors.primary}`) rather than hardcoding hexes.
- **Don't** introduce new colors, type sizes, or spacing values outside the scales above without reason.
