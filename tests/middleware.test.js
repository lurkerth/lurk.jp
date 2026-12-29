import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { onRequest as middleware } from "../functions/_middleware.js";
import { onRequest as site } from "../functions/index.js";

function request(url, headers = {}, method = "GET") {
  return new Request(url, { method, headers });
}

async function dispatch(url, headers = {}, method = "GET") {
  const req = request(url, headers, method);
  return middleware({
    request: req,
    next: async () =>
      site({
        request: req,
        env: {
          ASSETS: {
            fetch: async (input) => {
              const pathname = new URL(typeof input === "string" ? input : input.url)
                .pathname;
              if (pathname === "/blog/index.xml") {
                return new Response("<rss></rss>", {
                  status: 200,
                  headers: { "content-type": "application/xml" },
                });
              }
              return new Response("asset", { status: 200 });
            },
          },
        },
        next: async () =>
          new Response("<!doctype html><html lang=en><body>en home</body></html>", {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
      }),
  });
}

function locationOf(response) {
  const location = response.headers.get("location");
  assert.ok(location, "missing Location");
  return new URL(location, "https://lurk.jp");
}

describe("Pages middleware", () => {
  it("redirects pages.dev hosts to the same path and query on https://lurk.jp", async () => {
    const home = await dispatch("https://lurk-jp.pages.dev/?lang=ja");
    assert.equal(home.status, 301);
    const homeTarget = locationOf(home);
    assert.equal(homeTarget.origin, "https://lurk.jp");
    assert.equal(homeTarget.pathname, "/");
    assert.equal(homeTarget.searchParams.get("lang"), "ja");

    const preview = await dispatch(
      "https://608581f8.lurk-jp.pages.dev/blog/?season=summer",
    );
    assert.equal(preview.status, 301);
    const previewTarget = locationOf(preview);
    assert.equal(previewTarget.origin, "https://lurk.jp");
    assert.equal(previewTarget.pathname, "/blog/");
    assert.equal(previewTarget.searchParams.get("season"), "summer");

    const asset = await dispatch("https://lurk-jp.pages.dev/favicon.ico");
    assert.equal(asset.status, 301);
    assert.equal(locationOf(asset).href, "https://lurk.jp/favicon.ico");
  });

  it("keeps pages.dev redirects on https://lurk.jp when the path starts with //", async () => {
    for (const path of [
      "//evil.example/phish",
      "/\\evil.example/phish",
      "///evil.example/phish",
    ]) {
      const response = await dispatch(`https://lurk-jp.pages.dev${path}?x=1`);
      assert.equal(response.status, 301, path);
      const target = locationOf(response);
      assert.equal(target.origin, "https://lurk.jp", path);
      assert.equal(target.searchParams.get("x"), "1", path);
    }
  });

  it("leaves lurk.jp and www.lurk.jp on the existing handlers", async () => {
    const apex = await dispatch("https://lurk.jp/", {
      "Accept-Language": "en",
      "user-agent": "Mozilla/5.0",
      accept: "text/html",
    });
    assert.equal(apex.status, 200);
    assert.match(await apex.text(), /en home/);

    const www = await dispatch("https://www.lurk.jp/", {
      "Accept-Language": "en",
      "user-agent": "Mozilla/5.0",
      accept: "text/html",
    });
    assert.equal(www.status, 200);
    assert.equal(www.headers.get("location"), null);
  });

  it("redirects /rss.xml to /blog/index.xml and keeps the query", async () => {
    const english = await dispatch("https://lurk.jp/rss.xml");
    assert.equal(english.status, 301);
    const englishTarget = locationOf(english);
    assert.equal(englishTarget.pathname, "/blog/index.xml");
    assert.equal(englishTarget.search, "");

    const japanese = await dispatch("https://lurk.jp/rss.xml?lang=ja");
    assert.equal(japanese.status, 301);
    const japaneseTarget = locationOf(japanese);
    assert.equal(japaneseTarget.pathname, "/blog/index.xml");
    assert.equal(japaneseTarget.searchParams.get("lang"), "ja");
  });
});
