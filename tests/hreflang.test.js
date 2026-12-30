import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

const PUBLIC = new URL("../public", import.meta.url).pathname;

function page(rel) {
  const path = join(PUBLIC, rel);
  assert.equal(existsSync(path), true, `${rel} missing; run hugo --minify first`);
  return readFileSync(path, "utf8");
}

function links(html) {
  return [...html.matchAll(/<link\b[^>]*>/gi)].map((match) => match[0]);
}

function hrefFor(html, pattern) {
  const tag = links(html).find((item) => pattern.test(item));
  assert.ok(tag, `missing link ${pattern}`);
  const href = /href\s*=\s*"([^"]+)"|href\s*=\s*'([^']+)'|href\s*=\s*([^\s>]+)/i.exec(
    tag,
  );
  assert.ok(href, `missing href on ${tag}`);
  return href[1] || href[2] || href[3];
}

function assertAlternates(html, { en, ja, es }) {
  assert.equal(hrefFor(html, /hreflang\s*=\s*"?en"?/i), en);
  assert.equal(hrefFor(html, /hreflang\s*=\s*"?ja"?/i), ja);
  assert.equal(hrefFor(html, /hreflang\s*=\s*"?x-default"?/i), en);
  if (es) {
    assert.equal(hrefFor(html, /hreflang\s*=\s*"?es-ES"?/i), es);
    assert.equal(es.includes("/es/"), false, `${es} must not use a /es/ path`);
    assert.equal(es.includes("/es-es/"), false, `${es} must not use a /es-es/ path`);
    assert.equal(es.endsWith("?lang=es"), true, `${es} must use ?lang=es`);
  } else {
    assert.equal(
      links(html).some((item) => /hreflang\s*=\s*"?es/i.test(item)),
      false,
    );
  }
  assert.equal(en.includes("?"), false, `${en} must not carry a query`);
  assert.equal(ja.includes("/ja/"), false, `${ja} must not use a /ja/ path`);
  assert.equal(ja.endsWith("?lang=ja"), true, `${ja} must use ?lang=ja`);
  for (const tag of links(html)) {
    if (!/hreflang|canonical|rss\+xml/i.test(tag)) continue;
    assert.equal(/\/ja(\/|"|'|\s|>)/.test(tag), false, tag);
    assert.equal(/\/_?es(\/|"|'|\s|>)/.test(tag), false, tag);
  }
}

describe("hreflang and canonical permalinks", () => {
  it("points home alternates at each language URL", () => {
    const html = page("index.html");
    assert.equal(hrefFor(html, /rel\s*=\s*"?canonical"?/i), "https://lurk.jp/");
    assertAlternates(html, {
      en: "https://lurk.jp/",
      ja: "https://lurk.jp/?lang=ja",
    });
  });

  it("keeps the Japanese homepage canonical to its own path", () => {
    const ja = page("ja/index.html");
    assert.equal(hrefFor(ja, /rel\s*=\s*"?canonical"?/i), "https://lurk.jp/?lang=ja");
    assertAlternates(ja, {
      en: "https://lurk.jp/",
      ja: "https://lurk.jp/?lang=ja",
    });
  });

  it("uses language paths for /blog/ in every language", () => {
    const en = page("blog/index.html");
    assert.equal(
      hrefFor(en, /rel\s*=\s*"?canonical"?/i),
      "https://lurk.jp/blog/",
    );
    assertAlternates(en, {
      en: "https://lurk.jp/blog/",
      ja: "https://lurk.jp/blog/?lang=ja",
      es: "https://lurk.jp/blog/?lang=es",
    });

    const ja = page("ja/blog/index.html");
    assert.equal(
      hrefFor(ja, /rel\s*=\s*"?canonical"?/i),
      "https://lurk.jp/blog/?lang=ja",
    );
    assertAlternates(ja, {
      en: "https://lurk.jp/blog/",
      ja: "https://lurk.jp/blog/?lang=ja",
      es: "https://lurk.jp/blog/?lang=es",
    });

    const es = page("es-es/blog/index.html");
    assert.equal(
      hrefFor(es, /rel\s*=\s*"?canonical"?/i),
      "https://lurk.jp/blog/?lang=es",
    );
    assert.match(es, /<html lang="?es-ES"?/);
    assertAlternates(es, {
      en: "https://lurk.jp/blog/",
      ja: "https://lurk.jp/blog/?lang=ja",
      es: "https://lurk.jp/blog/?lang=es",
    });
  });

  it("uses language paths for the Junos article", () => {
    const slug = "blog/junos-vlan-irb-routing-instances/index.html";
    const en = page(slug);
    assert.equal(
      hrefFor(en, /rel\s*=\s*"?canonical"?/i),
      "https://lurk.jp/blog/junos-vlan-irb-routing-instances/",
    );
    assertAlternates(en, {
      en: "https://lurk.jp/blog/junos-vlan-irb-routing-instances/",
      ja: "https://lurk.jp/blog/junos-vlan-irb-routing-instances/?lang=ja",
      es: "https://lurk.jp/blog/junos-vlan-irb-routing-instances/?lang=es",
    });

    const ja = page(`ja/${slug}`);
    assert.equal(
      hrefFor(ja, /rel\s*=\s*"?canonical"?/i),
      "https://lurk.jp/blog/junos-vlan-irb-routing-instances/?lang=ja",
    );
    assertAlternates(ja, {
      en: "https://lurk.jp/blog/junos-vlan-irb-routing-instances/",
      ja: "https://lurk.jp/blog/junos-vlan-irb-routing-instances/?lang=ja",
      es: "https://lurk.jp/blog/junos-vlan-irb-routing-instances/?lang=es",
    });
  });

  it("adds Spanish alternates on about and keeps home without them", () => {
    const about = page("about/index.html");
    assertAlternates(about, {
      en: "https://lurk.jp/about/",
      ja: "https://lurk.jp/about/?lang=ja",
      es: "https://lurk.jp/about/?lang=es",
    });
    const esAbout = page("es-es/about/index.html");
    assert.equal(
      hrefFor(esAbout, /rel\s*=\s*"?canonical"?/i),
      "https://lurk.jp/about/?lang=es",
    );
    assert.match(esAbout, /<html lang="?es-ES"?/);
    assert.match(esAbout, /Me dedico a NetSecOps/);

    const tools = page("tools/index.html");
    assertAlternates(tools, {
      en: "https://lurk.jp/tools/",
      ja: "https://lurk.jp/tools/?lang=ja",
    });
  });

  it("keeps Japanese feed and sitemap URLs public", () => {
    const feed = page("ja/blog/index.xml");
    assert.match(feed, /https:\/\/lurk\.jp\/blog\/index\.xml\?lang=ja/);
    assert.match(feed, /https:\/\/lurk\.jp\/\?lang=ja/);
    assert.match(feed, /https:\/\/lurk\.jp\/blog\/hello-world\/\?lang=ja/);
    assert.equal(/<link>https:\/\/lurk\.jp\/ja\//.test(feed), false);
    assert.equal(/<guid>https:\/\/lurk\.jp\/ja\//.test(feed), false);

    const esFeed = page("es-es/blog/index.xml");
    assert.match(esFeed, /https:\/\/lurk\.jp\/blog\/index\.xml\?lang=es/);
    assert.match(esFeed, /https:\/\/lurk\.jp\/blog\/hello-world\/\?lang=es/);
    assert.equal(/<(?:link|guid)>https:\/\/lurk\.jp\/es-es\//.test(esFeed), false);

    const sitemap = page("sitemap.xml");
    assert.equal(sitemap.includes("/ja/"), false);
    assert.equal(sitemap.includes("/es/"), false);
    assert.equal(sitemap.includes("/es-es/"), false);
    assert.match(sitemap, /https:\/\/lurk\.jp\/about\/\?lang=es/);
    assert.match(sitemap, /https:\/\/lurk\.jp\/blog\/\?lang=es/);
    assert.equal(sitemap.includes("https://lurk.jp/?lang=es"), false);
    assert.equal(sitemap.includes("https://lurk.jp/tools/?lang=es"), false);
    assert.equal(existsSync(join(PUBLIC, "ja", "sitemap.xml")), false);
    assert.equal(existsSync(join(PUBLIC, "es")), false);
    assert.equal(existsSync(join(PUBLIC, "_es")), false);
    assert.equal(existsSync(join(PUBLIC, "es-es", "about", "index.html")), true);
    if (existsSync(join(PUBLIC, "en", "sitemap.xml"))) {
      assert.equal(page("en/sitemap.xml").includes("/ja/"), false);
      assert.equal(page("en/sitemap.xml").includes("/es/"), false);
      assert.equal(page("en/sitemap.xml").includes("/es-es/"), false);
      assert.match(page("en/sitemap.xml"), /https:\/\/lurk\.jp\/about\/\?lang=es/);
    }
  });
});
