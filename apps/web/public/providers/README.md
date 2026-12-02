# Provider icons

One SVG per provider, named by its `UPSTREAM_CATALOG` id. `UpstreamLogo` loads
`/providers/<id>.svg` for the ids in `PROVIDER_LOGOS` (`catalog.ts`); a provider
with no file here, or a file that fails to load, gets the generic server icon.
The dashboard asks no logo service at runtime. Until MAG-4269 it asked
Clearbit's, which shut down on 1 Dec 2025, so every provider wore the server
icon.

## House style

The chain icons' (see [`../chains/README.md`](../chains/README.md)): 24×24, a
brand-coloured circle, the glyph scaled 0.72 and centred. The one exception is
`quicknode`, a square for its brand rules (notes below). The glyph is white on
a dark circle and `#111` on a light one, by the chain-resync skill's rule: white
when its contrast against the circle, `1.05 / (L + 0.05)`, is at least 2.5.

```svg
<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="...">
  <circle cx="12" cy="12" r="12" fill="#BRAND"/>
  <g transform="translate(12 12) scale(0.72) translate(-12 -12)">
    <g transform="matrix(s 0 0 s tx ty)">…the mark's own path data…</g>
  </g>
</svg>
```

The mark's path data is the source's, unchanged. The inner `matrix` scales the
mark's bounding box to 18 units on its longer side, the span web3icons' glyphs
take in their 24-unit box, and centres it on 12,12. Each file holds only the
circle, the two groups and path data: no styles, links or scripts.

## Provenance

web3icons, the chain icons' first source, has none of these providers. Each mark
is therefore the provider's own, from its brand page, press kit or website,
fetched on 2026-12-02. The colours are the source's own; none is invented.

**Licence: none of these is open-licensed.** Each logo is its company's
trademark, used here only to identify the provider a router node belongs to.

| id | mark from | circle | glyph |
|---|---|---|---|
| `alchemy` | `media.alchemy.com/1699253173-alchemy-logo.svg`, the icon alchemy.com's pages link | `#363FF9`, that logo's own circle | its white mark |
| `ankr` | `ankr.com/static/favicon/safari-pinned-tab.svg` | `#356DF3`, the `theme-color` ankr.com declares | white |
| `blockdaemon` | `BD Logo BG.svg`, the mark blockdaemon.com serves from its CDN | `#5025B8`, the purple of blockdaemon.com's `Purple-Logo Lockup.svg` | white |
| `chainstack` | `chainstack-logo-blue.svg` from chainstack.com/press-kit | `#007BFF`, that file's own blue | white |
| `drpc` | the mark in `drpc.org/images/drpc_logo/full/svg/dRPC_fullcollor_white.svg` | `#0F0F0F`, the `theme-color` drpc.org declares | the mark's own three greens |
| `getblock` | `Icon/White/GetBlock-inverted-primary-icon.svg` in getblock.io's media kit | `#2772F5`, the kit's primary icon | the inverted icon's white faces, at its own opacities |
| `infura` | `infura.io/favicon/safari-pinned-tab.svg` | `#FF6B4A`, that file's own square and infura.io's `theme-color` | white |
| `nodereal` | the mark in nodereal.io's header logo | `#1E2026`, the logo's own dark | the mark's own four purples |
| `quicknode` | `Logo.svg` on quicknode.com/brand | a `#6CFF75` **square**, "Quicknode Green", as in QuickNode's own app icon | `#2B2B2B`, the mark's own dark, as in that icon |
| `tatum` | `tatum_icon.svg` from tatum.io | `#4F37FD`, that file's dominant colour | white |

Notes:

- **`infura`.** Its own file puts a black mark on the orange. The house rule
  takes white, since `#FF6B4A` gives white 2.8:1, the case `#03A2E5` (2.9)
  covers in the chains README.
- **`quicknode` is a square, the one exception to the circle.** Its brand page
  says "Never tint, outline, stretch, distort, rotate, or apply effects to the
  marks" and "Do not place the mark inside rounded containers". So the icon is
  QuickNode's own app icon (`quicknode.com/icon.png`): the "Q" in that icon's
  `#2B2B2B` on its `#6CFF75` square, with no rounding and no tint. `Logo.svg`
  holds the whole lockup, the "Q" and the word, and a clip-path shows only the
  "Q"; the icon keeps the two subpaths inside that clip.
- **`ankr`.** The pinned-tab file is potrace output under
  `translate(0 700) scale(0.1 -0.1)`, kept as an inner group. ankr.com also
  declares `#006dff` as the pinned tab's colour. The circle uses the site-wide
  `theme-color`.
- **`drpc` and `nodereal`** keep their marks' own colours, on the dark their
  logos stand on, as `canton` keeps its lime on its logo's black. Both marks
  are faceted, and a one-colour glyph would flatten each to a plain hexagon.
  nodereal.io clips its mark to its own 22.65×25 box; the icon drops one
  zero-width white sliver at the mark's edge.
- **`getblock`.** The kit's inverted icon draws the cube's three faces in white
  at opacities 1, 0.5 and 0.25. The icon keeps them, so the cube still reads
  as a cube at 18px.
- **`tatum`.** The mark is three blocks, two purple and one green. The glyph
  is white, which keeps the "T".
- **Brand rules found.** Besides QuickNode's:
  - Chainstack's 2023 guideline forbids the white logo on bright photos or
    backgrounds, the blue one on dark ones, detaching its elements, mirroring
    and multi-colour versions. Its kit ships a white mark for its own blue,
    which is this icon.
  - Tatum's forbids recolouring outside its palette of purple, black and
    white, and shows the mark on purple.
  - No rules turned up for the others. Re-check these before changing a logo.
- **`blockpi`** has no file. It is in the catalogue but not in MAG-4269's ten,
  and keeps the server icon.
