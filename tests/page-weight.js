import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

export const BUDGET = 102400;

const LINK_RE = /<link\b[^>]*>/gi;
const IMG_RE = /<img\b[^>]*>/gi;

function attr(tag, name) {
  const re = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    "i",
  );
  const match = tag.match(re);
  return match ? match[1] || match[2] || match[3] || "" : "";
}

function localPath(url) {
  if (!url || url.startsWith("data:") || url.startsWith("mailto:")) return null;
  if (/^https?:\/\//i.test(url)) {
    try {
      const parsed = new URL(url);
      if (parsed.hostname !== "lurk.jp") return null;
      return parsed.pathname;
    } catch {
      return null;
    }
  }
  if (url.startsWith("//")) return null;
  return url.split("#")[0].split("?")[0];
}

export function referencedAssets(html) {
  const refs = [];
  for (const tag of html.match(LINK_RE) || []) {
    const rel = attr(tag, "rel").toLowerCase();
    if (
      rel.split(/\s+/).includes("stylesheet") ||
      rel.split(/\s+/).includes("icon") ||
      rel.split(/\s+/).includes("apple-touch-icon")
    ) {
      const href = localPath(attr(tag, "href"));
      if (href) refs.push(href);
    }
  }
  for (const tag of html.match(IMG_RE) || []) {
    const src = localPath(attr(tag, "src"));
    if (src) refs.push(src);
  }
  return refs;
}

export function walkHtml(publicDir) {
  const files = [];
  const stack = [publicDir];
  while (stack.length) {
    const dir = stack.pop();
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      const stat = statSync(path);
      if (stat.isDirectory()) stack.push(path);
      else if (name.endsWith(".html")) files.push(path);
    }
  }
  return files.sort();
}

export function pageWeight(publicDir, htmlPath, html = readFileSync(htmlPath, "utf8")) {
  const refs = referencedAssets(html);
  const seen = new Set();
  const duplicates = [];
  for (const ref of refs) {
    if (seen.has(ref)) duplicates.push(ref);
    seen.add(ref);
  }
  let bytes = Buffer.byteLength(html);
  const assets = [];
  for (const ref of seen) {
    const file = join(publicDir, ref.replace(/^\//, ""));
    const size = statSync(file).size;
    bytes += size;
    assets.push({ ref, size });
  }
  return {
    page: "/" + relative(publicDir, htmlPath).replace(/index\.html$/, ""),
    htmlBytes: Buffer.byteLength(html),
    bytes,
    refs,
    duplicates,
    assets,
  };
}
