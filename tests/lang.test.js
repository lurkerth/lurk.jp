import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  langFromAccept,
  localizePath,
  queryLang,
  resolveLang,
  rewriteHref,
  rewriteHtml,
  rewritePublicJaUrls,
  stripLangPrefix,
} from "../functions/_lang.js";
import { onRequest } from "../functions/index.js";

function request(url, headers = {}, method = "GET") {
  return new Request(url, { method, headers });
}

describe("Accept-Language negotiation", () => {
  it("defaults to English when the header is missing or unmatched", () => {
    assert.equal(langFromAccept(null), "en");
    assert.equal(langFromAccept(""), "en");
    assert.equal(langFromAccept("fr-FR,fr;q=0.9"), "en");
    assert.equal(langFromAccept("*"), "en");
  });

  it("matches ja prefixes, including regional tags", () => {
    assert.equal(langFromAccept("ja"), "ja");
    assert.equal(langFromAccept("ja-JP,ja;q=0.9,en;q=0.8"), "ja");
    assert.equal(langFromAccept("en-US"), "en");
  });

  it("ignores Spanish Accept-Language tags and falls back among en and ja", () => {
    assert.equal(langFromAccept("es-ES"), "en");
    assert.equal(langFromAccept("es"), "en");
    assert.equal(langFromAccept("es-MX"), "en");
    assert.equal(langFromAccept("es-ES,ja;q=0.5"), "ja");
    assert.equal(langFromAccept("es-ES,en;q=0.5"), "en");
  });

  it("honors q-values and header order on ties", () => {
    assert.equal(langFromAccept("en;q=0.8,ja;q=0.9"), "ja");
    assert.equal(langFromAccept("ja;q=0.4,en;q=0.7"), "en");
    assert.equal(langFromAccept("en;q=0.8,ja;q=0.8"), "en");
    assert.equal(langFromAccept("ja;q=0.8,en;q=0.8"), "ja");
    assert.equal(langFromAccept("ja;q=0,en;q=0.2"), "en");
  });
});

describe("query and path language", () => {
  it("accepts only explicit lang=en|ja", () => {
    assert.equal(queryLang(request("https://lurk.jp/?lang=ja")), "ja");
    assert.equal(queryLang(request("https://lurk.jp/?lang=JA")), "ja");
    assert.equal(queryLang(request("https://lurk.jp/?lang=en")), "en");
    assert.equal(queryLang(request("https://lurk.jp/?lang=es")), null);
    assert.equal(queryLang(request("https://lurk.jp/?lang=ES")), null);
    assert.equal(queryLang(request("https://lurk.jp/?lang=fr")), null);
    assert.equal(queryLang(request("https://lurk.jp/")), null);
  });

  it("lets ?lang= override Accept-Language and path prefix", () => {
    assert.equal(
      resolveLang(
        request("https://lurk.jp/?lang=en", { "Accept-Language": "ja" }),
      ),
      "en",
    );
    assert.equal(
      resolveLang(
        request("https://lurk.jp/ja/?lang=en", { "Accept-Language": "ja" }),
      ),
      "en",
    );
    assert.equal(resolveLang(request("https://lurk.jp/ja/blog/")), "ja");
    assert.equal(
      resolveLang(request("https://lurk.jp/blog/", { "Accept-Language": "ja-JP" })),
      "ja",
    );
    assert.equal(
      resolveLang(
        request("https://lurk.jp/ja/?lang=es", { "Accept-Language": "ja" }),
      ),
      "ja",
    );
    assert.equal(
      resolveLang(request("https://lurk.jp/blog/", { "Accept-Language": "es-MX" })),
      "en",
    );
  });

  it("maps public paths onto Hugo language prefixes", () => {
    assert.equal(localizePath("/", "ja"), "/ja/");
    assert.equal(localizePath("/blog/", "ja"), "/ja/blog/");
    assert.equal(localizePath("/ja/about/", "en"), "/about/");
    assert.equal(stripLangPrefix("/ja/tools/"), "/tools/");
    assert.equal(stripLangPrefix("/es/tools/"), "/es/tools/");
  });
});

describe("internal link rewriting", () => {
  it("strips language prefixes on negotiated pages", () => {
    assert.equal(
      rewriteHref("/ja/blog/", { stripPrefix: true, explicitLang: null }),
      "/blog/",
    );
    assert.equal(
      rewriteHref("/ja/", { stripPrefix: true, explicitLang: null }),
      "/",
    );
  });

  it("preserves ?lang= only when it was explicit", () => {
    assert.equal(
      rewriteHref("/ja/blog/", { stripPrefix: true, explicitLang: "ja" }),
      "/blog/?lang=ja",
    );
    assert.equal(
      rewriteHref("/blog/?season=summer", {
        stripPrefix: true,
        explicitLang: "ja",
      }),
      "/blog/?season=summer&lang=ja",
    );
    assert.equal(
      rewriteHref("/blog/", { stripPrefix: true, explicitLang: null }),
      "/blog/",
    );
  });

  it("leaves assets, feeds, and external links alone", () => {
    assert.equal(
      rewriteHref("/css/style.css", { stripPrefix: true, explicitLang: "ja" }),
      "/css/style.css",
    );
    assert.equal(
      rewriteHref("/ja/blog/index.xml", {
        stripPrefix: true,
        explicitLang: "ja",
      }),
      "/blog/index.xml?lang=ja",
    );
    assert.equal(
      rewriteHref("https://paste.lurk.jp", {
        stripPrefix: true,
        explicitLang: "ja",
      }),
      "https://paste.lurk.jp",
    );
  });

  it("does not rewrite canonical and hreflang URLs", () => {
    const html = [
      '<link rel="canonical" href="https://lurk.jp/blog/?lang=ja">',
      '<link rel="alternate" hreflang="en" href="https://lurk.jp/blog/">',
      '<link rel="alternate" hreflang="ja" href="https://lurk.jp/blog/?lang=ja">',
      '<link rel="alternate" hreflang="x-default" href="https://lurk.jp/blog/">',
      '<a href="/ja/blog/">blog</a>',
    ].join("");
    const rewritten = rewriteHtml(html, {
      stripPrefix: true,
      explicitLang: "ja",
    });
    assert.match(rewritten, /rel="canonical" href="https:\/\/lurk\.jp\/blog\/\?lang=ja"/);
    assert.match(rewritten, /hreflang="en" href="https:\/\/lurk\.jp\/blog\/"/);
    assert.match(rewritten, /hreflang="ja" href="https:\/\/lurk\.jp\/blog\/\?lang=ja"/);
    assert.match(
      rewritten,
      /hreflang="x-default" href="https:\/\/lurk\.jp\/blog\/"/,
    );
    assert.match(rewritten, /<a href="\/blog\/\?lang=ja">blog<\/a>/);
  });
});

describe("Pages Function language rewrite", () => {
  const pages = {
    "/": "<!doctype html><html lang=en><body><a href=/>home</a><p>en home</p></body></html>",
    "/ja/": "<!doctype html><html lang=ja><body><a href=/ja/>ホーム</a><p>ja home</p></body></html>",
    "/blog/": "<!doctype html><html lang=en><body><h1>blog</h1></body></html>",
    "/ja/blog/": "<!doctype html><html lang=ja><body><h1>ブログ</h1><a href=/ja/blog/hello-world/>x</a></body></html>",
    "/404.html": "<!doctype html><html lang=en><body><h1>404</h1><p>page not found.</p></body></html>",
    "/ja/404.html": "<!doctype html><html lang=ja><body><h1>404</h1><p>ページが見つかりません。</p></body></html>",
  };

  const files = {
    "/blog/index.xml": {
      body: "<rss><channel><title>en feed</title></channel></rss>",
      type: "application/xml",
    },
    "/ja/blog/index.xml": {
      body: "<rss><channel><title>ja feed</title></channel></rss>",
      type: "application/xml",
    },
    "/tags/junos/index.xml": {
      body: "<rss><channel><title>en tag feed</title></channel></rss>",
      type: "application/xml",
    },
    "/sitemap.xml": {
      body: "<urlset><url><loc>https://lurk.jp/</loc></url></urlset>",
      type: "application/xml",
    },
    "/css/style.css": {
      body: "body{color:#fff}",
      type: "text/css; charset=utf-8",
    },
  };

  function assetResponse(url) {
    const pathname = new URL(url).pathname;
    const file = files[pathname];
    if (file) {
      return new Response(file.body, {
        status: 200,
        headers: { "content-type": file.type },
      });
    }
    const html = pages[pathname];
    if (!html) {
      return new Response(pages["/404.html"], {
        status: 404,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
    return new Response(html, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  async function dispatch(url, headers = {}, method = "GET") {
    return onRequest({
      request: request(url, headers, method),
      env: {
        ASSETS: {
          fetch: async (input) => assetResponse(typeof input === "string" ? input : input.url),
        },
      },
      next: async (input) => {
        if (!input) return assetResponse(url);
        return assetResponse(typeof input === "string" ? input : input.url);
      },
    });
  }

  function redirectTarget(response) {
    const location = response.headers.get("location");
    assert.ok(location, "missing Location");
    return new URL(location, "https://lurk.jp");
  }

  it("serves Japanese HTML at the public URL", async () => {
    const ja = await dispatch("https://lurk.jp/blog/", {
      "Accept-Language": "ja",
    });
    const jaBody = await ja.text();
    assert.equal(ja.status, 200);
    assert.match(jaBody, /lang=ja/);
    assert.match(jaBody, /ブログ/);
    assert.match(jaBody, /href=\/blog\/hello-world\//);
    assert.equal(jaBody.includes("lang=ja"), true);
    assert.match(ja.headers.get("vary") || "", /Accept-Language/);
    assert.equal(ja.headers.get("set-cookie"), null);

    const forced = await dispatch("https://lurk.jp/?lang=ja");
    const forcedBody = await forced.text();
    assert.match(forcedBody, /lang=ja/);
    assert.match(forcedBody, /href=\/\?lang=ja/);
    assert.equal(forced.headers.get("set-cookie"), null);
  });

  it("keeps English as the default and honors ?lang=en", async () => {
    const en = await dispatch("https://lurk.jp/", {
      "Accept-Language": "en-US",
    });
    assert.match(await en.text(), /en home/);

    const forced = await dispatch("https://lurk.jp/?lang=en", {
      "Accept-Language": "ja",
    });
    const body = await forced.text();
    assert.match(body, /en home/);
    assert.match(body, /href=\/\?lang=en/);
  });

  it("ignores ?lang=es the same way as an unknown language", async () => {
    const unknown = await dispatch("https://lurk.jp/?lang=es", {
      "Accept-Language": "en",
    });
    const body = await unknown.text();
    assert.equal(unknown.status, 200);
    assert.match(body, /en home/);
    assert.equal(body.includes("lang=es"), false);
  });

  it("returns a localized 404 without setting cookies", async () => {
    const missing = await dispatch("https://lurk.jp/no-such-page/", {
      "Accept-Language": "ja",
    });
    const body = await missing.text();
    assert.equal(missing.status, 404);
    assert.match(body, /ページが見つかりません/);
    assert.equal(missing.headers.get("set-cookie"), null);
  });

  it("never negotiates RSS feeds or other non-HTML files", async () => {
    const english = files["/blog/index.xml"].body;
    for (const headers of [
      {},
      { "Accept-Language": "en" },
      { "Accept-Language": "es-ES" },
      { "Accept-Language": "ja" },
    ]) {
      const feed = await dispatch("https://lurk.jp/blog/index.xml", headers);
      assert.equal(feed.status, 200);
      assert.equal(await feed.text(), english);
      assert.match(feed.headers.get("content-type") || "", /xml/);
    }

    const forced = await dispatch("https://lurk.jp/blog/index.xml?lang=es", {
      "Accept-Language": "ja",
    });
    assert.equal(await forced.text(), english);

    const hidden = await dispatch("https://lurk.jp/ja/blog/index.xml", {
      "Accept-Language": "es-ES",
    });
    assert.equal(hidden.status, 301);
    const hiddenTarget = redirectTarget(hidden);
    assert.equal(hiddenTarget.pathname, "/blog/index.xml");
    assert.equal(hiddenTarget.searchParams.get("lang"), "ja");

    const japanese = await dispatch("https://lurk.jp/blog/index.xml?lang=ja", {
      "Accept-Language": "es-ES",
    });
    assert.equal(japanese.status, 200);
    assert.equal(
      await japanese.text(),
      rewritePublicJaUrls(files["/ja/blog/index.xml"].body),
    );

    const tagFeed = await dispatch("https://lurk.jp/tags/junos/index.xml", {
      "Accept-Language": "es-ES",
    });
    assert.equal(await tagFeed.text(), files["/tags/junos/index.xml"].body);

    const sitemap = await dispatch("https://lurk.jp/sitemap.xml", {
      "Accept-Language": "es-ES",
    });
    assert.equal(sitemap.status, 200);
    assert.equal(await sitemap.text(), files["/sitemap.xml"].body);

    const css = await dispatch("https://lurk.jp/css/style.css", {
      "Accept-Language": "ja",
    });
    assert.equal(await css.text(), files["/css/style.css"].body);
  });

  it("keeps canonical and hreflang stable when ?lang= is present", async () => {
    pages["/ja/blog/"] =
      '<!doctype html><html lang=ja><head><link rel="canonical" href="https://lurk.jp/blog/?lang=ja"><link rel="alternate" hreflang="en" href="https://lurk.jp/blog/"><link rel="alternate" hreflang="ja" href="https://lurk.jp/blog/?lang=ja"><link rel="alternate" hreflang="x-default" href="https://lurk.jp/blog/"></head><body><h1>ブログ</h1><a href="/ja/about/">x</a></body></html>';
    const response = await dispatch("https://lurk.jp/blog/?lang=ja");
    const body = await response.text();
    assert.match(body, /lang=ja/);
    assert.match(body, /rel="canonical" href="https:\/\/lurk\.jp\/blog\/\?lang=ja"/);
    assert.match(body, /hreflang="ja" href="https:\/\/lurk\.jp\/blog\/\?lang=ja"/);
    assert.equal(body.includes("hreflang=\"en\" href=\"https://lurk.jp/blog/?lang="), false);
    assert.equal(body.includes("/ja/"), false);
    assert.match(body, /href="\/about\/\?lang=ja"/);
  });

  it("redirects retired /es paths to the English equivalent", async () => {
    for (const path of ["/es", "/es/"]) {
      const response = await dispatch(`https://lurk.jp${path}`);
      assert.equal(response.status, 301);
      const target = redirectTarget(response);
      assert.equal(target.pathname, "/");
      assert.equal(target.search, "");
    }

    const nested = await dispatch("https://lurk.jp/es/blog/");
    assert.equal(nested.status, 301);
    assert.equal(redirectTarget(nested).pathname, "/blog/");

    const head = await dispatch("https://lurk.jp/es/about/", {}, "HEAD");
    assert.equal(head.status, 301);
    assert.equal(redirectTarget(head).pathname, "/about/");
  });

  it("preserves the query string on /es redirects except lang", async () => {
    const response = await dispatch(
      "https://lurk.jp/es/blog/?season=summer&lang=es&time=day",
    );
    assert.equal(response.status, 301);
    const target = redirectTarget(response);
    assert.equal(target.pathname, "/blog/");
    assert.equal(target.searchParams.get("season"), "summer");
    assert.equal(target.searchParams.get("time"), "day");
    assert.equal(target.searchParams.has("lang"), false);

    const home = await dispatch("https://lurk.jp/es/?lang=ja");
    assert.equal(home.status, 301);
    const homeTarget = redirectTarget(home);
    assert.equal(homeTarget.pathname, "/");
    assert.equal(homeTarget.search, "");
  });

  it("redirects retired /es feed URLs before asset handling", async () => {
    const feed = await dispatch("https://lurk.jp/es/blog/index.xml", {
      "Accept-Language": "ja",
    });
    assert.equal(feed.status, 301);
    const target = redirectTarget(feed);
    assert.equal(target.pathname, "/blog/index.xml");
    assert.equal(target.search, "");
  });

  it("redirects public /ja paths to the same path with ?lang=ja", async () => {
    const home = await dispatch("https://lurk.jp/ja/");
    assert.equal(home.status, 301);
    const homeTarget = redirectTarget(home);
    assert.equal(homeTarget.pathname, "/");
    assert.equal(homeTarget.searchParams.get("lang"), "ja");

    const nested = await dispatch("https://lurk.jp/ja/blog/hello-world/");
    assert.equal(nested.status, 301);
    const nestedTarget = redirectTarget(nested);
    assert.equal(nestedTarget.pathname, "/blog/hello-world/");
    assert.equal(nestedTarget.searchParams.get("lang"), "ja");

    const kept = await dispatch("https://lurk.jp/ja/blog/?season=summer&lang=en");
    const keptTarget = redirectTarget(kept);
    assert.equal(keptTarget.pathname, "/blog/");
    assert.equal(keptTarget.searchParams.get("season"), "summer");
    assert.equal(keptTarget.searchParams.get("lang"), "ja");
  });

  it("does not loop when serving Japanese through ?lang=ja or Accept-Language", async () => {
    const forced = await dispatch("https://lurk.jp/?lang=ja");
    assert.equal(forced.status, 200);
    assert.match(await forced.text(), /ja home/);

    const negotiated = await dispatch("https://lurk.jp/", {
      "Accept-Language": "ja",
    });
    assert.equal(negotiated.status, 200);
    const negotiatedBody = await negotiated.text();
    assert.match(negotiatedBody, /ja home/);
    assert.equal(negotiatedBody.includes("?lang=ja"), false);
    assert.equal(negotiatedBody.includes("/ja/"), false);
  });
});
