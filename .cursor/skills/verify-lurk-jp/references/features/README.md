# lurk.jp verification map

This directory is the maintained source for verifying the user-facing behavior of lurk.jp. Read this index, then use the matching feature file as the recipe.

## Baseline preconditions

- Launch with `node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs launch --pretty`.
- Keep the printed `runId`. Pass `--run-id` on later commands when more than one run exists.
- The isolated server listens on `http://127.0.0.1:<port>` from the launch JSON.
- Run `node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs doctor --pretty` and require `ok: true`.
- Drive only an instance started by this verification run.

## Driving conventions

- Start every recipe from a healthy launched instance unless its preconditions say otherwise.
- Prefer route paths, heading text, and `aria-label=primary` over CSS position.
- Treat every command as literal.
- The site has no client-side JavaScript. Drive HTTP checks through `verify-lurk-jp`.
- Rendered layout proof comes from `check --feature all`, which captures desktop and mobile screenshots in one Playwright pass.
- Keep proof artifacts during cleanup.

## Proof and skip reporting

- Capture the requested path and the resulting status, title, and heading.
- Record the feature id with every artifact.
- Report an unreachable path with the attempted command and the unmet precondition.
- Do not report a skipped entry point as verified through a different path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses exactly four H2 sections in this order.

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with verify-lurk-jp` starts with `Preconditions:` and pairs each user action with an exact command and observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

## Features

- [Home](./home.md) covers the homepage copy, primary nav, skip link, and seasonal homestead scene.
- [Blog and RSS](./blog-and-rss.md) covers the post list, a post page, tags, the RSS page, and `/blog/index.xml`.
- [Tools](./tools.md) covers the `/tools/` directory of utilities and lightning links.
- [About and colophon](./about-and-colophon.md) covers `/about/`, `/colophon/`, and the RSS pointer from about.
- [Error pages and headers](./error-pages-and-headers.md) covers the custom 404 page, security headers, `robots.txt`, `security.txt`, and the sitemap.
