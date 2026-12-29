import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { applyScene } from "../functions/_scene.js";
import {
  BUDGET,
  pageWeight,
  referencedAssets,
  walkHtml,
} from "./page-weight.js";

const ROOT = new URL("..", import.meta.url).pathname;
const PUBLIC = join(ROOT, "public");

describe("page weight budget", () => {
  it("keeps every HTML page under 100 KiB and rejects duplicate assets", () => {
    assert.equal(existsSync(join(PUBLIC, "favicon.ico")), true);
    const report = [];
    for (const htmlPath of walkHtml(PUBLIC)) {
      const raw = readFileSync(htmlPath, "utf8");
      const homePages = new Set([
        join(PUBLIC, "index.html"),
        join(PUBLIC, "ja", "index.html"),
        join(PUBLIC, "es", "index.html"),
      ]);
      const pages = homePages.has(htmlPath)
        ? ["winter", "spring", "summer", "autumn"].flatMap((season) =>
            ["day", "night"].map((time) => ({
              label: `home ${htmlPath.slice(PUBLIC.length)} ${season}/${time}`,
              html: applyScene(raw, season, time),
            })),
          )
        : [{ label: htmlPath.slice(PUBLIC.length), html: raw }];

      for (const page of pages) {
        const refs = referencedAssets(page.html);
        assert.equal(
          refs.some((ref) => ref.includes("favicon.ico")),
          false,
          `${page.label} links favicon.ico`,
        );
        if (!page.label.startsWith("home ")) {
          assert.equal(
            refs.some((ref) => ref.includes("homestead")),
            false,
            `${page.label} loads house CSS`,
          );
        }
        const weight = pageWeight(PUBLIC, htmlPath, page.html);
        assert.deepEqual(
          weight.duplicates,
          [],
          `${page.label} references an asset twice: ${weight.duplicates.join(", ")}`,
        );
        assert.ok(
          weight.bytes < BUDGET,
          `${page.label} is ${weight.bytes} bytes, over ${BUDGET}`,
        );
        report.push(`${page.label}: ${weight.bytes} bytes`);
      }
    }
    console.log(report.join("\n"));
  });

  it("shows a contents list only on articles with four or more h2 sections", () => {
    const longPost = readFileSync(
      join(PUBLIC, "blog", "junos-vlan-irb-routing-instances", "index.html"),
      "utf8",
    );
    const shortPost = readFileSync(
      join(PUBLIC, "blog", "hello-world", "index.html"),
      "utf8",
    );
    assert.match(longPost, /<div class="?toc"?>/);
    assert.match(longPost, /class="?toc-label"?>contents</);
    assert.match(longPost, /id="?TableOfContents"?/);
    assert.equal(shortPost.includes("toc-label"), false);
    assert.equal(shortPost.includes("TableOfContents"), false);

    const jaLong = readFileSync(
      join(PUBLIC, "ja", "blog", "junos-vlan-irb-routing-instances", "index.html"),
      "utf8",
    );
    const esLong = readFileSync(
      join(PUBLIC, "es", "blog", "junos-vlan-irb-routing-instances", "index.html"),
      "utf8",
    );
    assert.match(jaLong, /class="?toc-label"?>目次</);
    assert.match(esLong, /class="?toc-label"?>contenidos</);
  });
});
