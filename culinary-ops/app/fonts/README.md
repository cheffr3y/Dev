# Bundled fonts

The workspace and printed culinary packets use these checked-in WOFF2 assets
through `next/font/local`. Builds must not fetch Google Fonts: its occasional
extensionless font URLs trigger the Next.js 16.2.7 parser failure reported in
[vercel/next.js#99114](https://github.com/vercel/next.js/issues/99114).

These are the Latin subsets used by the application, downloaded from Google
Fonts on October 29, 2026. The existing CSS variable names, font families,
weight ranges, and normal/italic selections are retained.

Fraunces replaced Playfair Display as the display serif (`--font-serif`) for
the angryshallot identity in November 2026. Its WOFF2 files are the Latin
`opsz` variable subsets from the `@fontsource-variable/fraunces` 5.3.0 npm
package, which repackages the Google Fonts build.

Geist became the typeface for every screen in December 2026 (`--font-geist`,
from the `@fontsource-variable/geist` 6.0.1 npm package). Fraunces stays on
screen only in the wordmark. Inter, IBM Plex Mono and Fraunces headings are now
for printed packets and their previews; see `app/styles/paper.css`.

| Family | Weights | Styles | License |
| --- | --- | --- | --- |
| Fraunces (variable: wght, opsz) | 100–900 | Normal, italic | [OFL](fraunces-OFL.txt) |
| Geist (variable: wght) | 100–900 | Normal | [OFL](geist-OFL.txt) |
| Inter | 100–900 | Normal | [OFL](inter-OFL.txt) |
| IBM Plex Mono | 400, 500, 600 | Normal | [OFL](ibm-plex-mono-OFL.txt) |

`sources.json` records each stylesheet URL, asset URL, SHA-256 hash, and license
source. When updating a font, replace its asset and provenance entry together,
retain the license, and verify `npm run build` without network access. The seven
font assets total approximately 250 KiB.
