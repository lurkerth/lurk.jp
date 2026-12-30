import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { rewriteResponseHtml } from "../functions/_lang.js";

const PUBLIC = new URL("../public", import.meta.url).pathname;

function walkHtml(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walkHtml(path, out);
    else if (name.endsWith(".html")) out.push(path);
  }
  return out;
}

describe("built HTML link rewriting", () => {
  it("needs no runtime rewrite for requests without ?lang=", () => {
    assert.equal(existsSync(PUBLIC), true, "public/ missing; run hugo --minify first");
    const request = new Request("https://lurk.jp/about/", {
      headers: { "Accept-Language": "ja" },
    });
    const files = walkHtml(PUBLIC);
    assert.equal(files.length > 0, true);
    for (const file of files) {
      const html = readFileSync(file, "utf8");
      const rewritten = rewriteResponseHtml(html, request);
      assert.equal(rewritten, html, file.slice(PUBLIC.length));
    }
  });
});
