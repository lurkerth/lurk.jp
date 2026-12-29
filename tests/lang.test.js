import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  langFromAccept,
  localizePath,
  queryLang,
  resolveLang,
  rewriteHref,
  stripLangPrefix,
} from "../functions/_lang.js";
import { onRequest } from "../functions/index.js";

function request(url, headers = {}) {
  return new Request(url, { headers });
}

describe("Accept-Language negotiation", () => {
  it("defaults to English when the header is missing or unmatched", () => {
    assert.equal(langFromAccept(null), "en");
    assert.equal(langFromAccept(""), "en");
    assert.equal(langFromAccept("fr-FR,fr;q=0.9"), "en");
    assert.equal(langFromAccept("*"), "en");
  });

  it("matches ja and es prefixes, including regional tags", () => {
    assert.equal(langFromAccept("ja"), "ja");
    assert.equal(langFromAccept("ja-JP,ja;q=0.9,en;q=0.8"), "ja");
    assert.equal(langFromAccept("es-ES"), "es");
    assert.equal(langFromAccept("es"), "es");
    assert.equal(langFromAccept("es-MX"), "es");
    assert.equal(langFromAccept("en-US"), "en");
  });

  it("honors q-values and header order on ties", () => {
    assert.equal(langFromAccept("en;q=0.8,ja;q=0.9"), "ja");
    assert.equal(langFromAccept("ja;q=0.4,es;q=0.8,en;q=0.7"), "es");
    assert.equal(langFromAccept("es;q=0.8,ja;q=0.8"), "es");
    assert.equal(langFromAccept("ja;q=0.8,es;q=0.8"), "ja");
    assert.equal(langFromAccept("ja;q=0,es;q=0.2"), "es");
  });
});

describe("query and path language", () => {
  it("accepts only explicit lang=en|ja|es", () => {
    assert.equal(queryLang(request("https://lurk.jp/?lang=ja")), "ja");
    assert.equal(queryLang(request("https://lurk.jp/?lang=ES")), "es");
    assert.equal(queryLang(request("https://lurk.jp/?lang=en")), "en");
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
        request("https://lurk.jp/ja/?lang=es", { "Accept-Language": "ja" }),
      ),
      "es",
    );
    assert.equal(resolveLang(request("https://lurk.jp/ja/blog/")), "ja");
    assert.equal(
      resolveLang(request("https://lurk.jp/blog/", { "Accept-Language": "es-MX" })),
      "es",
    );
  });

  it("maps public paths onto Hugo language prefixes", () => {
    assert.equal(localizePath("/", "ja"), "/ja/");
    assert.equal(localizePath("/blog/", "es"), "/es/blog/");
    assert.equal(localizePath("/ja/about/", "en"), "/about/");
    assert.equal(stripLangPrefix("/es/tools/"), "/tools/");
  });
});

describe("internal link rewriting", () => {
  it("strips language prefixes on negotiated pages", () => {
    assert.equal(
      rewriteHref("/ja/blog/", { stripPrefix: true, explicitLang: null }),
      "/blog/",
    );
    assert.equal(
      rewriteHref("/es/", { stripPrefix: true, explicitLang: null }),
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
        explicitLang: "es",
      }),
      "/blog/?season=summer&lang=es",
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
      "/ja/blog/index.xml",
    );
    assert.equal(
      rewriteHref("https://paste.lurk.jp", {
        stripPrefix: true,
        explicitLang: "ja",
      }),
      "https://paste.lurk.jp",
    );
  });
});

describe("Pages Function language rewrite", () => {
  const pages = {
    "/": "<!doctype html><html lang=en><body><a href=/>home</a><p>en home</p></body></html>",
    "/ja/": "<!doctype html><html lang=ja><body><a href=/ja/>ホーム</a><p>ja home</p></body></html>",
    "/es/": "<!doctype html><html lang=es><body><a href=/es/>inicio</a><p>es home</p></body></html>",
    "/blog/": "<!doctype html><html lang=en><body><h1>blog</h1></body></html>",
    "/ja/blog/": "<!doctype html><html lang=ja><body><h1>ブログ</h1><a href=/ja/blog/hello-world/>x</a></body></html>",
    "/es/blog/": "<!doctype html><html lang=es><body><h1>blog</h1><a href=/es/about/>x</a></body></html>",
    "/404.html": "<!doctype html><html lang=en><body><h1>404</h1><p>page not found.</p></body></html>",
    "/ja/404.html": "<!doctype html><html lang=ja><body><h1>404</h1><p>ページが見つかりません。</p></body></html>",
    "/es/404.html": "<!doctype html><html lang=es><body><h1>404</h1><p>página no encontrada.</p></body></html>",
  };

  function assetResponse(url) {
    const pathname = new URL(url).pathname;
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

  async function dispatch(url, headers = {}) {
    return onRequest({
      request: request(url, headers),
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

  it("serves Japanese and Spanish HTML at the public URL", async () => {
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

    const es = await dispatch("https://lurk.jp/?lang=es");
    const esBody = await es.text();
    assert.match(esBody, /lang=es/);
    assert.match(esBody, /href=\/\?lang=es/);
    assert.equal(es.headers.get("set-cookie"), null);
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

  it("returns a localized 404 without setting cookies", async () => {
    const missing = await dispatch("https://lurk.jp/no-such-page/", {
      "Accept-Language": "ja",
    });
    const body = await missing.text();
    assert.equal(missing.status, 404);
    assert.match(body, /ページが見つかりません/);
    assert.equal(missing.headers.get("set-cookie"), null);
  });
});
