# About and colophon

About describes lurk and points to the colophon and RSS page. The colophon records that the site is static HTML and CSS with a 100 KiB homepage budget.

## Sub-features

- `about-open` loads `/about/` with heading `about`.
- `about-contact` shows the GitHub link and contact lines.
- `about-links` points to `/colophon/` and `/rss/`.
- `colophon-open` loads `/colophon/` with heading `colophon`.
- `colophon-build` states Hugo, no client-side JavaScript, and the homepage weight budget.

## How to get to it (user POV)

- Choose `about` in the primary nav.
- From `/about/`, open `colophon` or `rss`.
- Open `/colophon/` directly.

## Driving it with verify-lurk-jp

Preconditions:

- `verify-lurk-jp doctor` reports `ok: true`.

- **Open about.** Run `node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs inspect --path /about/ --pretty`. Status is 200 and `h1` is `about`.
- **Open colophon.** Run `node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs inspect --path /colophon/ --pretty`. Status is 200 and `h1` is `colophon`.
- **Check about and colophon.** Run `node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs check --feature about-and-colophon --pretty`. JSON `ok` is true. About includes `https://github.com/lurkerth`, `/colophon/`, and `/rss/`. Colophon mentions Hugo and `100 KiB`.
- **Proof.** Keep `check-about-and-colophon.json` in the run evidence directory.

## Gotchas

- Colophon and RSS are not in the primary nav. Reach them from `/about/` or by direct path.
- The about page obfuscates email and lightning addresses as text. Assert the visible strings, not `mailto:` links.
