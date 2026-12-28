# Blog and RSS

The blog lists dated posts, each post links its tags, and readers can subscribe through `/rss/` or `/blog/index.xml`.

## Sub-features

- `blog-list` shows `/blog/` grouped posts with titles and dates.
- `blog-post` opens a post such as `/blog/hello-world/`.
- `blog-heading-anchors` adds `#` links on `h2` and `h3` in posts that have those headings.
- `blog-tags` lists tags at `/tags/` and posts on a tag page.
- `blog-rss-page` explains the feed at `/rss/`.
- `blog-rss-feed` serves RSS 2.0 at `/blog/index.xml`.

## How to get to it (user POV)

- Choose `blog` in the primary nav.
- Open a post title from `/blog/`.
- Open a `#tag` link on a post.
- Open `rss` from `/about/`, then follow the feed URL.
- Use the RSS alternate link in the page head, `/blog/index.xml`.

## Driving it with verify-lurk-jp

Preconditions:

- `verify-lurk-jp doctor` reports `ok: true`.

- **Open the list.** Run `node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs inspect --path /blog/ --pretty`. Status is 200 and `h1` is `blog`.
- **Open a post.** Run `node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs inspect --path /blog/hello-world/ --pretty`. Status is 200 and `h1` is `Hello, world`.
- **Heading anchors.** Run `node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs inspect --path /blog/mikrotik-dual-wan-failover/ --pretty`. Status is 200. The body includes `heading-anchor` links on section headings.
- **Rendered post.** `check --feature all` writes `blog-post-desktop.png` and `blog-post-mobile.png` from `/blog/junos-vlan-irb-routing-instances/`, which has `h2` and `h3` headings.
- **Check blog and RSS.** Run `node .cursor/skills/verify-lurk-jp/verify-lurk-jp.mjs check --feature blog-and-rss --pretty`. JSON `ok` is true. The checker requires the four current post paths, the meta tag link, RSS item `Hello, world`, `/rss/` linking `/blog/index.xml`, and `/tags/mikrotik/` listing the dual-WAN post.
- **Proof.** Keep `check-blog-and-rss.json` in the run evidence directory.

## Gotchas

- `/rss/` is an HTML page. The feed itself is `/blog/index.xml`.
- RSS item links are absolute `https://lurk.jp/...` URLs from `hugo.toml` `baseURL`. Local fetches still use the isolated server for HTML pages.
- Tag pages live at `/tags/<tag>/`. The nav does not link to `/tags/`.
- Post heading anchors exist on `h2` and `h3` in blog posts. Assert the post `h1`, body, and `heading-anchor` markup. Hover only changes the `#` visibility.
