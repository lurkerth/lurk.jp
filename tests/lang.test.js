import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  langFromAccept,
  localizePath,
  queryLang,
  resolveLang,
  rewriteHref,
  rewriteHtml,
  rewritePublicEsUrls,
  rewritePublicJaUrls,
  servedLang,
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

  it("matches Spanish prefixes, including regional tags", () => {
    assert.equal(langFromAccept("es-ES"), "es");
    assert.equal(langFromAccept("es"), "es");
    assert.equal(langFromAccept("es-MX"), "es");
    assert.equal(langFromAccept("es-ES,ja;q=0.5"), "es");
    assert.equal(langFromAccept("es-ES,en;q=0.5"), "es");
    assert.equal(langFromAccept("ja;q=0.8,es-ES;q=0.4"), "ja");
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
  it("accepts only explicit lang=en|ja|es", () => {
    assert.equal(queryLang(request("https://lurk.jp/?lang=ja")), "ja");
    assert.equal(queryLang(request("https://lurk.jp/?lang=JA")), "ja");
    assert.equal(queryLang(request("https://lurk.jp/?lang=en")), "en");
    assert.equal(queryLang(request("https://lurk.jp/?lang=es")), "es");
    assert.equal(queryLang(request("https://lurk.jp/?lang=ES")), "es");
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
      "es",
    );
    assert.equal(
      resolveLang(request("https://lurk.jp/blog/", { "Accept-Language": "es-MX" })),
      "es",
    );
  });

  it("keeps home, tools, and missing pages on en or ja when Spanish is requested", () => {
    assert.equal(
      servedLang(request("https://lurk.jp/", { "Accept-Language": "es-ES" })),
      "en",
    );
    assert.equal(
      servedLang(request("https://lurk.jp/tools/", { "Accept-Language": "es-MX" })),
      "en",
    );
    assert.equal(
      servedLang(
        request("https://lurk.jp/", { "Accept-Language": "es-ES,ja;q=0.5" }),
      ),
      "ja",
    );
    assert.equal(
      servedLang(request("https://lurk.jp/?lang=es", { "Accept-Language": "ja" })),
      "en",
    );
    assert.equal(
      servedLang(
        request("https://lurk.jp/tools/?lang=es", { "Accept-Language": "ja" }),
      ),
      "en",
    );
    assert.equal(
      servedLang(request("https://lurk.jp/about/?lang=es", { "Accept-Language": "en" })),
      "es",
    );
    assert.equal(
      servedLang(
        request("https://lurk.jp/about/?lang=en", { "Accept-Language": "es-ES" }),
      ),
      "en",
    );
    assert.equal(
      servedLang(
        request("https://lurk.jp/no-such-page/", { "Accept-Language": "es-ES" }),
      ),
      "en",
    );
  });

  it("maps public paths onto Hugo language prefixes", () => {
    assert.equal(localizePath("/", "ja"), "/ja/");
    assert.equal(localizePath("/blog/", "ja"), "/ja/blog/");
    assert.equal(localizePath("/ja/about/", "en"), "/about/");
    assert.equal(stripLangPrefix("/ja/tools/"), "/tools/");
    assert.equal(localizePath("/about/", "es"), "/es-es/about/");
    assert.equal(localizePath("/blog/index.xml", "es"), "/es-es/blog/index.xml");
    assert.equal(stripLangPrefix("/es-es/about/"), "/about/");
    assert.equal(stripLangPrefix("/es/about/"), "/es/about/");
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
      rewriteHref("/es-es/blog/", { stripPrefix: true, explicitLang: "es" }),
      "/blog/?lang=es",
    );
    assert.equal(
      rewriteHref("/es-es/about/", { stripPrefix: true, explicitLang: null }),
      "/about/",
    );
    assert.equal(
      rewritePublicEsUrls('<link>https://lurk.jp/es-es/blog/hello-world/</link>'),
      "<link>https://lurk.jp/blog/hello-world/?lang=es</link>",
    );
    const untouched = [
      "mira /es/ en esta frase",
      '<a href="https://example.com/es/notes">externo</a>',
      '<a href="https://example.com/es-es/blog/">otro</a>',
      "https://lurk.jp/es/about/",
    ].join(" ");
    assert.equal(rewritePublicEsUrls(untouched), untouched);
    assert.equal(
      rewritePublicEsUrls('<a href="https://lurk.jp/es-es/rss/">rss</a>'),
      '<a href="https://lurk.jp/rss/?lang=es">rss</a>',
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
    "/about/": "<!doctype html><html lang=en><body><h1>about</h1><p>I come from a NetSecOps background</p></body></html>",
    "/blog/": "<!doctype html><html lang=en><body><h1>blog</h1></body></html>",
    "/ja/blog/": "<!doctype html><html lang=ja><body><h1>ブログ</h1><a href=/ja/blog/hello-world/>x</a></body></html>",
    "/es-es/about/": "<!doctype html><html lang=es-ES><body><h1>about</h1><p>Me dedico a NetSecOps</p><a href=/es-es/colophon/>colophon</a><a href=/>home</a></body></html>",
    "/es-es/blog/": "<!doctype html><html lang=es-ES><body><h1>blog</h1><a href=/es-es/blog/hello-world/>Hello, world</a></body></html>",
    "/es-es/blog/hello-world/": "<!doctype html><html lang=es-ES><body><h1>Hello, world</h1></body></html>",
    "/blog/english-only/": "<!doctype html><html lang=en><body><h1>English only</h1><p>english post</p></body></html>",
    "/tags/solo/": "<!doctype html><html lang=en><body><h1>#solo</h1><p>english tag</p></body></html>",
    "/tools/": "<!doctype html><html lang=en><body><h1>tools</h1><p>en tools</p></body></html>",
    "/ja/tools/": "<!doctype html><html lang=ja><body><h1>ツール</h1></body></html>",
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
    "/es-es/blog/index.xml": {
      body: "<rss><channel><title>es feed</title><link>https://lurk.jp/es-es/blog/hello-world/</link><description>mira /es/ y https://example.com/es/notes</description></channel></rss>",
      type: "application/xml",
    },
    "/tags/solo/index.xml": {
      body: "<rss><channel><title>en solo feed</title></channel></rss>",
      type: "application/xml",
    },
    "/es/about/": {
      body: "<!doctype html><html lang=es><body><h1>stale spanish cache</h1></body></html>",
      type: "text/html; charset=utf-8",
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

  it("serves Spanish on translated pages and keeps ?lang=es across a home detour", async () => {
    const about = await dispatch("https://lurk.jp/about/", {
      "Accept-Language": "es-ES",
    });
    const aboutBody = await about.text();
    assert.equal(about.status, 200);
    assert.match(aboutBody, /lang=es-ES/);
    assert.match(aboutBody, /Me dedico a NetSecOps/);
    assert.match(aboutBody, /href=\/colophon\//);
    assert.equal(aboutBody.includes("/es/"), false);
    assert.equal(aboutBody.includes("/es-es/"), false);
    assert.match(about.headers.get("vary") || "", /Accept-Language/);
    assert.equal(about.headers.get("set-cookie"), null);

    const mexico = await dispatch("https://lurk.jp/blog/", {
      "Accept-Language": "es-MX",
    });
    assert.match(await mexico.text(), /lang=es-ES/);

    const forced = await dispatch("https://lurk.jp/about/?lang=es");
    const forcedBody = await forced.text();
    assert.match(forcedBody, /href=\/colophon\/\?lang=es/);
    assert.match(forcedBody, /href=\/\?lang=es/);

    const home = await dispatch("https://lurk.jp/?lang=es", {
      "Accept-Language": "es-ES",
    });
    const homeBody = await home.text();
    assert.match(homeBody, /en home/);
    assert.match(homeBody, /lang=en/);
    assert.match(homeBody, /href=\/\?lang=es/);

    const tools = await dispatch("https://lurk.jp/tools/?lang=es", {
      "Accept-Language": "es-ES",
    });
    const toolsBody = await tools.text();
    assert.match(toolsBody, /en tools/);
    assert.match(toolsBody, /lang=en/);

    const homeJa = await dispatch("https://lurk.jp/?lang=es", {
      "Accept-Language": "ja",
    });
    const homeJaBody = await homeJa.text();
    assert.match(homeJaBody, /en home/);
    assert.equal(homeJaBody.includes("ja home"), false);

    const toolsJa = await dispatch("https://lurk.jp/tools/?lang=es", {
      "Accept-Language": "ja",
    });
    assert.match(await toolsJa.text(), /en tools/);

    const english = await dispatch("https://lurk.jp/about/?lang=en", {
      "Accept-Language": "es-ES",
    });
    assert.equal((await english.text()).includes("Me dedico a NetSecOps"), false);
  });

  it("keeps Japanese on untranslated pages when the visitor also accepts Japanese", async () => {
    const home = await dispatch("https://lurk.jp/", {
      "Accept-Language": "es-ES,ja;q=0.5",
    });
    assert.match(await home.text(), /ja home/);

    const tools = await dispatch("https://lurk.jp/tools/", {
      "Accept-Language": "es-ES,ja;q=0.5",
    });
    assert.match(await tools.text(), /ツール/);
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
    const spanishFeed = await forced.text();
    assert.equal(forced.status, 200);
    assert.match(spanishFeed, /es feed/);
    assert.match(spanishFeed, /https:\/\/lurk\.jp\/blog\/hello-world\/\?lang=es/);
    assert.match(spanishFeed, /mira \/es\/ y https:\/\/example\.com\/es\/notes/);
    assert.equal(spanishFeed.includes("/es-es/"), false);

    const missingPost = await dispatch("https://lurk.jp/blog/english-only/?lang=es", {
      "Accept-Language": "es-ES",
    });
    const missingPostBody = await missingPost.text();
    assert.equal(missingPost.status, 200);
    assert.match(missingPostBody, /english post/);
    assert.match(missingPostBody, /lang=en/);

    const missingTag = await dispatch("https://lurk.jp/tags/solo/", {
      "Accept-Language": "es-ES",
    });
    const missingTagBody = await missingTag.text();
    assert.equal(missingTag.status, 200);
    assert.match(missingTagBody, /english tag/);
    assert.match(missingTagBody, /lang=en/);

    const missingFeed = await dispatch("https://lurk.jp/tags/solo/index.xml?lang=es", {
      "Accept-Language": "es-ES",
    });
    assert.equal(missingFeed.status, 200);
    assert.equal(await missingFeed.text(), files["/tags/solo/index.xml"].body);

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

  it("returns the normal 404 for /es and /es-es paths and never serves the stale /es asset", async () => {
    for (const path of [
      "/es",
      "/es/",
      "/es/blog/",
      "/es/about/",
      "/es/blog/index.xml",
      "/es-es/",
      "/es-es/about/",
    ]) {
      const response = await dispatch(`https://lurk.jp${path}`, {
        "Accept-Language": "es-ES",
      });
      assert.equal(response.status, 404, path);
      assert.equal(response.headers.get("location"), null, path);
      const body = await response.text();
      assert.equal(body.includes("stale spanish cache"), false, path);
      assert.match(body, /page not found/);
    }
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
