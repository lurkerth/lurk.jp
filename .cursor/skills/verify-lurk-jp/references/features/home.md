# Home

The homepage introduces lurk, shows the primary nav, and renders a seasonal homestead scene with no client-side JavaScript.

## Sub-features

- `home-open` loads `/` with title `lurk's internet corner` and heading `lurk`.
- `home-nav` shows primary links to home, blog, tools, and about.
- `home-skip` exposes the skip link to `#content`.
- `home-scene` renders `section.homestead-section` for the active season and time.
- `home-scene-override` accepts `season` and `time` query overrides.
- `home-weight` keeps each filtered homepage under 100 KiB uncompressed with CSS and icons.
- `home-og` serves `/hotlink-ok/og.png` and points `og:image` at `https://lurk.jp/hotlink-ok/og.png`.

## How to get to it (user POV)

- Open `https://lurk.jp/` or `/`.
- Choose `home` in the primary nav.

## Driving it with verify-lurk-jp

Preconditions:

- `verify-lurk-jp launch` has started an isolated server.
- `verify-lurk-jp doctor` reports `ok: true`.

- **Open home.** Request `/`. Run `node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs inspect --path / --pretty`. Status is 200, title is `lurk's internet corner`, and `h1` is `lurk`.
- **Check home feature.** Run `node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs check --feature home --pretty`. JSON `ok` is true. The result records the default homepage plus `/?season=summer&time=day` and `/?season=winter&time=night`.
- **Day override.** The summer day body keeps the sun and drops the moon.
- **Night override.** The winter night body keeps the moon and drops the sun.
- **Open Graph card.** Run `node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs inspect --path /hotlink-ok/og.png --pretty`. Status is 200 and the content type is `image/png`.
- **Rendered card.** `check --feature all` writes `og-desktop.png` and `og-mobile.png` in the same Playwright pass.
- **Weight.** Run `node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs weight --pretty`. Every season and time total stays under 102400 bytes. Count HTML plus the stylesheets and icons the page actually links. Do not count `/favicon.ico` unless a link tag references it.
- **Proof.** Keep `check-home.json` and `weight.json` under the run evidence directory.

## Gotchas

- Built HTML is minified, so attributes may be unquoted (`data-season=winter`). Match both quoted and unquoted forms.
- A plain file server of `public/` skips `functions/index.js`. Drive the helper server so `/` and `/index.html` go through `onRequest`, including streamed bodies.
- Node fetch is not a terminal client. Homepage checks stay HTML. `curl` with a terminal User-Agent receives the ANSI card.
- The unfiltered `public/index.html` still contains every season layer. Weight checks must apply `applyScene` first.
- CSS filenames include a fingerprint hash. Discover files under the isolated `css/` directory. The homepage loads `style` and `homestead`; other pages load only `style`.
