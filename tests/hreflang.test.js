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
  assert.equal(hrefFor(html, /hreflang\s*=\s*"?es"?/i), es);
  assert.equal(hrefFor(html, /hreflang\s*=\s*"?x-default"?/i), en);
  for (const href of [en, ja, es]) {
    assert.equal(href.includes("?"), false, `${href} must not carry a query`);
  }
}

describe("hreflang and canonical permalinks", () => {
  it("points home alternates at each language URL", () => {
    const html = page("index.html");
    assert.equal(hrefFor(html, /rel\s*=\s*"?canonical"?/i), "https://lurk.jp/");
    assertAlternates(html, {
      en: "https://lurk.jp/",
      ja: "https://lurk.jp/ja/",
      es: "https://lurk.jp/es/",
    });
  });

  it("keeps Japanese and Spanish homepages canonical to their own path", () => {
    const ja = page("ja/index.html");
    assert.equal(hrefFor(ja, /rel\s*=\s*"?canonical"?/i), "https://lurk.jp/ja/");
    assertAlternates(ja, {
      en: "https://lurk.jp/",
      ja: "https://lurk.jp/ja/",
      es: "https://lurk.jp/es/",
    });

    const es = page("es/index.html");
    assert.equal(hrefFor(es, /rel\s*=\s*"?canonical"?/i), "https://lurk.jp/es/");
    assertAlternates(es, {
      en: "https://lurk.jp/",
      ja: "https://lurk.jp/ja/",
      es: "https://lurk.jp/es/",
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
      ja: "https://lurk.jp/ja/blog/",
      es: "https://lurk.jp/es/blog/",
    });

    const ja = page("ja/blog/index.html");
    assert.equal(
      hrefFor(ja, /rel\s*=\s*"?canonical"?/i),
      "https://lurk.jp/ja/blog/",
    );
    assertAlternates(ja, {
      en: "https://lurk.jp/blog/",
      ja: "https://lurk.jp/ja/blog/",
      es: "https://lurk.jp/es/blog/",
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
      ja: "https://lurk.jp/ja/blog/junos-vlan-irb-routing-instances/",
      es: "https://lurk.jp/es/blog/junos-vlan-irb-routing-instances/",
    });

    const ja = page(`ja/${slug}`);
    assert.equal(
      hrefFor(ja, /rel\s*=\s*"?canonical"?/i),
      "https://lurk.jp/ja/blog/junos-vlan-irb-routing-instances/",
    );

    const es = page(`es/${slug}`);
    assert.equal(
      hrefFor(es, /rel\s*=\s*"?canonical"?/i),
      "https://lurk.jp/es/blog/junos-vlan-irb-routing-instances/",
    );
  });
});
