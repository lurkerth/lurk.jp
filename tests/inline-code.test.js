import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

const ROOT = new URL("..", import.meta.url).pathname;
const PUBLIC = join(ROOT, "public");

function page(rel) {
  const path = join(PUBLIC, rel);
  assert.equal(existsSync(path), true, `${rel} missing; run hugo --minify first`);
  return readFileSync(path, "utf8");
}

function articleHtml(html) {
  const match = html.match(/<article[\s\S]*?<\/article>/i);
  assert.ok(match, "article missing");
  return match[0];
}

describe("inline code in posts", () => {
  it("keeps entities and repeated snippets, and leaves fenced blocks alone", () => {
    const html = articleHtml(page("blog/junos-vlan-irb-routing-instances/index.html"));
    assert.match(html, /<code><span>vlan\.&lt;id&gt;<\/span><\/code>|<code><span>vlan\.&lt;id><\/span><\/code>/);
    assert.equal((html.match(/<code><span>irb<\/span><\/code>/g) || []).length >= 3, true);
    const pres = html.match(/<pre[\s\S]*?<\/pre>/g) || [];
    assert.equal(pres.length > 0, true);
    assert.equal(pres.some((block) => block.includes("<span>")), false);
    assert.match(pres[0], /<code>set vlans prod vlan-id 10/);
    assert.equal(html.includes("PREBLOCKPLACEHOLDER"), false);
  });

  it("renders every fenced block when a post has more than ten", () => {
    const dir = mkdtempSync(join(tmpdir(), "lurk-inline-code-"));
    try {
      for (const name of [
        "assets",
        "content",
        "i18n",
        "layouts",
        "static",
        "hugo.toml",
      ]) {
        cpSync(join(ROOT, name), join(dir, name), { recursive: true });
      }
      const fences = Array.from({ length: 12 }, (_, i) => `\`\`\`\nBLOCK${i} unique-line-${i}\n\`\`\``);
      writeFileSync(
        join(dir, "content", "blog", "twelve-code-blocks.md"),
        `---\ntitle: twelve code blocks\ndate: 2026-12-30\n---\n\nIntro \`check-gateway=ping\` and \`vlan.<id>\` and \`${"x".repeat(40)}\`.\n\n${fences.join("\n\n")}\n`,
      );
      const build = spawnSync(
        "hugo",
        ["--minify", "--destination", join(dir, "public"), "--cleanDestinationDir"],
        { cwd: dir, encoding: "utf8" },
      );
      assert.equal(build.status, 0, build.stderr || build.stdout);
      const html = articleHtml(
        readFileSync(join(dir, "public", "blog", "twelve-code-blocks", "index.html"), "utf8"),
      );
      assert.equal(html.includes("PREBLOCKPLACEHOLDER"), false);
      assert.equal((html.match(/<pre[\s>]/g) || []).length, 12);
      for (let i = 0; i < 12; i += 1) {
        assert.equal(
          html.includes(`BLOCK${i} unique-line-${i}`),
          true,
          `missing BLOCK${i}`,
        );
      }
      assert.match(html, /<code><span>check-gateway=ping<\/span><\/code>/);
      assert.match(html, /<code><span>vlan\.&lt;id&gt;<\/span><\/code>|<code><span>vlan\.&lt;id><\/span><\/code>/);
      assert.match(html, /<span class="?wrap"?>x{40}<\/span>/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
