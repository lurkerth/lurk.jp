import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { onRequest } from "../functions/index.js";

const HTML =
  "<!doctype html><html><head><title>lurk's internet corner</title></head><body><h1>lurk</h1></body></html>";

function htmlNext() {
  return async () =>
    new Response(HTML, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
}

function request(url, { method = "GET", headers = {} } = {}) {
  return new Request(url, { method, headers });
}

async function dispatch(url, options) {
  return onRequest({
    request: request(url, options),
    next: htmlNext(),
  });
}

function stripAnsi(text) {
  return text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
}

describe("homepage terminal card", () => {
  it("returns HTML for a browser user agent", async () => {
    const response = await dispatch("https://lurk.jp/", {
      headers: {
        "user-agent":
          "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
        accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
    });
    const body = await response.text();
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") || "", /text\/html/);
    assert.equal(body.includes("lurk's internet corner"), true);
    assert.equal(body.includes("\x1b["), false);
  });

  it("returns HTML for crawler and Open Graph user agents", async () => {
    const agents = [
      "Twitterbot/1.0",
      "facebookexternalhit/1.1",
      "Facebot",
      "Discordbot/2.0",
      "Slackbot-LinkExpanding 1.0",
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "opengraph.xyz",
      "Feedbin feed-id:1 - 1 subscribers",
    ];
    for (const ua of agents) {
      const response = await dispatch("https://lurk.jp/", {
        headers: { "user-agent": ua, accept: "*/*" },
      });
      const body = await response.text();
      assert.match(
        response.headers.get("content-type") || "",
        /text\/html/,
        ua,
      );
      assert.equal(body.includes("lurk's internet corner"), true, ua);
    }
  });

  it("streams a finite ANSI card for curl", async () => {
    const response = await dispatch("https://lurk.jp/", {
      headers: { "user-agent": "curl/8.5.0", accept: "*/*" },
    });
    assert.equal(response.status, 200);
    assert.equal(
      response.headers.get("content-type"),
      "text/plain; charset=utf-8",
    );
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(
      response.headers.get("vary"),
      "Accept-Encoding, User-Agent",
    );
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");

    const started = Date.now();
    const body = await response.text();
    const elapsed = Date.now() - started;
    const plain = stripAnsi(body);

    assert.equal(body.includes("\x1b[?25l"), true);
    assert.equal(body.includes("\x1b[?25h"), true);
    assert.equal(body.includes("\x1b[0m"), true);
    assert.equal(plain.includes("lurk.jp"), true);
    assert.equal(plain.includes("not many people get here. good eye."), true);
    assert.equal(plain.includes("https://lurk.jp"), false);
    assert.equal(plain.includes("curl ip.lurk.jp"), false);
    assert.equal(plain.includes("████"), true);
    assert.ok(elapsed >= 2000, `animation finished in ${elapsed}ms`);
    assert.ok(elapsed < 8000, `animation hung for ${elapsed}ms`);
  });

  it("returns the settled card immediately for static=1", async () => {
    const started = Date.now();
    const response = await dispatch("https://lurk.jp/?static=1", {
      headers: { "user-agent": "curl/8.7.1" },
    });
    const body = await response.text();
    const elapsed = Date.now() - started;
    const plain = stripAnsi(body);

    assert.equal(response.status, 200);
    assert.equal(
      response.headers.get("content-type"),
      "text/plain; charset=utf-8",
    );
    assert.equal(plain.includes("lurk.jp"), true);
    assert.equal(plain.includes("not many people get here. good eye."), true);
    assert.equal(plain.includes("https://lurk.jp"), false);
    assert.equal(plain.includes("curl ip.lurk.jp"), false);
    assert.equal(body.includes("\x1b[?25l"), false);
    assert.ok(elapsed < 500, `static card took ${elapsed}ms`);
  });

  it("returns an empty body for HEAD with a curl user agent", async () => {
    const response = await dispatch("https://lurk.jp/", {
      method: "HEAD",
      headers: { "user-agent": "curl/8.5.0" },
    });
    const body = await response.text();
    assert.equal(response.status, 200);
    assert.equal(
      response.headers.get("content-type"),
      "text/plain; charset=utf-8",
    );
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(
      response.headers.get("vary"),
      "Accept-Encoding, User-Agent",
    );
    assert.equal(body, "");
  });

  it("returns HTML when curl sends Accept: text/html", async () => {
    const response = await dispatch("https://lurk.jp/", {
      headers: {
        "user-agent": "curl/8.5.0",
        accept: "text/html",
      },
    });
    const body = await response.text();
    assert.match(response.headers.get("content-type") || "", /text\/html/);
    assert.equal(body.includes("lurk's internet corner"), true);
  });

  it("includes User-Agent on the HTML homepage Vary header", async () => {
    const response = await dispatch("https://lurk.jp/", {
      headers: {
        "user-agent": "Mozilla/5.0",
        accept: "text/html",
      },
    });
    assert.equal(
      response.headers.get("vary"),
      "Accept-Encoding, User-Agent, Accept-Language",
    );
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  });
});
