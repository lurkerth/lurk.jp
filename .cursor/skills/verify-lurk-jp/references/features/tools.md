# Tools

The tools page lists small utilities and bitcoin or lightning tools as outbound links.

## Sub-features

- `tools-open` loads `/tools/` with heading `tools`.
- `tools-utilities` links paste, short, ip, qr, and cidr on `*.lurk.jp`.
- `tools-lightning` links sats and pay.
- `tools-sats-copy` describes sats as a BTC, sats, EUR and USD converter and mempool fees.

## How to get to it (user POV)

- Choose `tools` in the primary nav.
- Open `/tools/`.

## Driving it with verify-lurk-jp

Preconditions:

- `verify-lurk-jp doctor` reports `ok: true`.

- **Open tools.** Run `node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs inspect --path /tools/ --pretty`. Status is 200 and `h1` is `tools`.
- **Check tools.** Run `node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs check --feature tools --pretty`. JSON `ok` is true. The body includes `https://paste.lurk.jp`, `https://short.lurk.jp`, `https://ip.lurk.jp`, `https://qr.lurk.jp`, `https://cidr.lurk.jp`, `https://sats.lurk.jp`, and `https://pay.lurk.jp`. The sats line reads `BTC, sats, EUR and USD converter and mempool fees`. The pay line stays `pay me over lightning`.
- **Rendered tools.** `check --feature all` writes `tools-desktop.png` and `tools-mobile.png` in the same Playwright pass as the other page shots.
- **Proof.** Keep `check-tools.json`, `tools-desktop.png`, and `tools-mobile.png` in the run evidence directory.

## Gotchas

- Tool targets are other hosts. Verify the links on `/tools/`. Do not treat those remote apps as part of this Hugo site.
- Heading id for the second section is `bitcoin--lightning` because Hugo slugifies `bitcoin & lightning`.
