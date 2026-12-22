# [lurk.jp](https://lurk.jp)

Source for the personal site at https://lurk.jp. Hugo builds the Markdown, templates, and CSS in this repository into a static site.

## Layout

```
.
├── assets/
│   └── css/
│       └── style.css
├── content/
│   ├── _index.md
│   ├── about.md
│   ├── rss.md
│   └── blog/
│       ├── _index.md
│       ├── hello-world.md
│       ├── mikrotik-dual-wan-failover.md
│       └── mikrotik-wireguard-pbr.md
├── layouts/
│   ├── 404.html
│   ├── index.html
│   ├── _default/
│   │   ├── list.html
│   │   ├── rss.xml
│   │   ├── single.html
│   │   └── _markup/
│   │       └── render-codeblock.html
│   ├── blog/
│   │   ├── list.html
│   │   └── single.html
│   └── partials/
│       ├── footer.html
│       ├── head.html
│       └── nav.html
├── static/
│   ├── .well-known/
│   │   ├── mta-sts.txt
│   │   └── security.txt
│   ├── _headers
│   ├── apple-touch-icon.png
│   ├── favicon.ico
│   ├── favicon.svg
│   └── robots.txt
├── generate_redirects.sh
├── hugo.toml
├── LICENSE
└── README.md
```

`.gitignore` excludes `public/`, `.hugo_build.lock`, `.env`, and `.env.*`.

`hugo.toml` sets `baseURL` to `https://lurk.jp/`, enables `buildFuture`, and publishes RSS for sections. The blog feed is `/blog/index.xml`. Tags use the `tags` taxonomy.

`layouts/partials/head.html` loads `assets/css/style.css` through Hugo Pipes (`resources.Get`, minify, fingerprint). Fenced code blocks render through `layouts/_default/_markup/render-codeblock.html`.

## Local preview

Hugo is required. No Hugo version is pinned in this repository.

```
hugo server
```

## Build

```
hugo --minify
bash generate_redirects.sh
```

`hugo --minify` writes the site to `public/`. `generate_redirects.sh` then writes `public/_redirects`.

Redirect rules come from the `REDIRECTS_JSON` environment variable. The value is a JSON array of objects with `route` and `target` fields. No redirects are stored in this repository. When `REDIRECTS_JSON` is set, the script parses it with `node` and writes one `301` rule per object. When the variable is unset or empty, the script writes an empty `public/_redirects`.

## Headers

`static/_headers` is copied into the publish directory with the rest of `static/`. It defines these response headers:

```
/*
  Content-Security-Policy: default-src 'none'; script-src https://static.cloudflareinsights.com; style-src 'self'; img-src 'self'; font-src 'none'; connect-src 'self' https://cloudflareinsights.com; frame-ancestors 'none'; base-uri 'self'; form-action 'none'; object-src 'none'; upgrade-insecure-requests
  Permissions-Policy: accelerometer=(),autoplay=(),browsing-topics=(),camera=(),display-capture=(),encrypted-media=(),fullscreen=(),geolocation=(),gyroscope=(),hid=(),magnetometer=(),microphone=(),midi=(),payment=(),picture-in-picture=(),publickey-credentials-get=(),screen-wake-lock=(),serial=(),sync-xhr=(),usb=()
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Strict-Transport-Security: max-age=31536000; includeSubDomains; preload
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Embedder-Policy: require-corp
  Cross-Origin-Resource-Policy: same-origin

/css/*
  Cache-Control: public, max-age=31536000, immutable

/images/*
  Cache-Control: public, max-age=2592000

/favicon.*
  Cache-Control: public, max-age=2592000, immutable

/apple-touch-icon.png
  Cache-Control: public, max-age=2592000, immutable
```

`static/.well-known/security.txt` and `static/.well-known/mta-sts.txt` are published at `/.well-known/`.

## License

[GPL-3.0](LICENSE)
