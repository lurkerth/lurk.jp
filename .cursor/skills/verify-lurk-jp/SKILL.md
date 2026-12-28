---
name: verify-lurk-jp
description: Drive the lurk.jp Hugo static site over local HTTP, check homepage, blog, RSS, tools, about, 404, and headers, and capture desktop and mobile screenshots in one Playwright pass. Use when verifying lurk.jp page, feed, weight, header, Open Graph, or layout behavior after a content, layout, CSS, or Pages Function change.
---

# Verify lurk.jp

lurk.jp is a Hugo static site with HTML, one CSS file, RSS, a custom 404 page, and Cloudflare Pages Functions in `functions/`. Pages ship zero client-side JavaScript. Production redirects come from the runtime secret `REDIRECTS_JSON`. Never commit redirect mappings or secrets.

This skill drives a local isolated build. Read [the feature map](references/features/README.md) before driving a feature.

Helper:

```sh
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs --help
```

Every command prints JSON. Pass `--pretty` for indented JSON. Pass `--run-id` when more than one run exists.

Install Playwright once per checkout before the screenshot pass:

```sh
npm install --prefix .cursor/skills/verify-lurk-jp
```

## Launch

From the repo root:

```sh
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs launch --pretty
```

`launch` builds with `hugo --minify` into `/tmp/verify-lurk-jp/<run-id>/public/`, binds `127.0.0.1` on a free port, and starts a Node server for that run. The server applies `static/_headers`, serves `404.html` with status 404, and invokes `functions/index.js` `onRequest` for `/` and `/index.html`, including streamed bodies. Node fetch is not a terminal client, so homepage checks stay HTML.

Ready means `GET /` returns status 200, the title `lurk's internet corner`, and response header `X-Verify-Lurk-Jp-Run` equal to the run id. The launch JSON includes `runId`, `pid`, `port`, `baseUrl`, and `evidenceDir`.

Optional flags:

```sh
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs launch --run-id demo --port 4173 --pretty
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs launch --dry-run --pretty
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs build --run-id demo --pretty
```

`serve` is an alias of `launch`. Do not drive `hugo server` or the repo `public/` directory. Those instances are not isolated.

Teardown is **Cleanup**.

## Doctor

```sh
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs doctor --pretty
```

Doctor is read-only. It checks that `hugo` runs, the isolated `index.html` exists, the recorded PID is alive, `GET /` succeeds, and the run header matches. If doctor fails, do not drive the instance. Run cleanup for that `--run-id`, then launch again.

Doctor reports whether `REDIRECTS_JSON` is set. It never prints mapping values.

## Drive

Run doctor first. Then drive a mapped feature:

```sh
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs check --feature home --pretty
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs inspect --path /blog/ --pretty
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs routes --pretty
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs links --pretty
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs headers --path / --pretty
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs weight --pretty
```

Stable handles:

- Nav: `nav` with `aria-label=primary`, links `/`, `/blog/`, `/tools/`, `/about/`
- Main: `main#content`
- Homepage heading: `h1` text `lurk`
- Scene: `section.homestead-section` with `data-season` and `data-time`
- Scene overrides: `/?season=summer&time=day` and `/?season=winter&time=night`
- Blog list: `/blog/` with `.post-list`
- Feed: `/blog/index.xml`
- Open Graph card: `/hotlink-ok/og.png`
- Heading anchors: `a.heading-anchor` on blog post `h2` and `h3`
- 404: unknown path returns status 404, `h1` `404`, `meta name=robots content=noindex`

`check --feature all` runs every mapped feature, then captures desktop (`1280x800`) and mobile (`390x844`) screenshots in **one** Playwright browser launch. It writes `home`, `tools`, `blog-post`, and `og` PNGs for both viewports under the run evidence directory. Inspect those files directly. Do not start a second browser or a separate screenshot pass.

```sh
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs check --feature all --pretty
```

Pass `--no-screenshots` to skip the browser pass. Pass `--screenshots` to capture shots during a single-feature check. `screenshots` reruns only the same single browser pass.

`inspect` exits 0 for HTTP 404 when the custom error page is returned. Use `check --feature error-pages-and-headers` to assert that missing paths stay 404.

HTTP checks cover status, copy, headers, and weight. The screenshot pass covers rendered layout, `/tools/`, blog heading anchors, and `/hotlink-ok/og.png`.

## Evidence

Proof lives under `/tmp/verify-lurk-jp/<run-id>/evidence/`. Each drive command writes a JSON artifact there, including `launch.json`, `doctor.json`, `check-<feature>.json`, and `cleanup.json`. `check --feature all` also writes `home-desktop.png`, `home-mobile.png`, `tools-desktop.png`, `tools-mobile.png`, `blog-post-desktop.png`, `blog-post-mobile.png`, `og-desktop.png`, and `og-mobile.png`.

A proof records the command result, status codes, titles, screenshot paths, and failures. Capture the driven path and the resulting body summary. Keep artifacts after cleanup.

Do not copy `/tmp` artifacts into git. Do not commit `public/`, `.hugo_build.lock`, or any `REDIRECTS_JSON` value.

## Cleanup

```sh
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs cleanup --pretty
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs cleanup --dry-run --pretty
```

Cleanup sends `SIGTERM` only to the PID in that run's `state.json`. It never kills by process name. It removes the isolated build and state file. It keeps `/tmp/verify-lurk-jp/<run-id>/evidence/`.

After cleanup, confirm the evidence files still exist and the recorded PID is gone.

## Helpers

```sh
npm install --prefix .cursor/skills/verify-lurk-jp
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs --help
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs build --pretty
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs launch --pretty
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs serve --pretty
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs doctor --pretty
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs check --feature home --pretty
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs check --feature all --pretty
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs screenshots --pretty
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs inspect --path / --pretty
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs routes --pretty
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs links --pretty
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs headers --path / --pretty
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs weight --pretty
node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs cleanup --pretty
```

Repo commands this skill relies on:

```sh
hugo --minify
node --test tests/*.test.js
```

`generate_redirects.sh` writes `public/_redirects` from `REDIRECTS_JSON` during the production build. Local verification does not need that secret.
