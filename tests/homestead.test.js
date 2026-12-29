import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  applyScene,
  resolveScene,
  seasonFromDate,
  timeFromHour,
  zonedParts,
} from "../functions/_scene.js";
import { BUDGET, pageWeight, referencedAssets } from "./page-weight.js";

const ROOT = new URL("..", import.meta.url).pathname;
const PUBLIC = join(ROOT, "public");
const SEASONS = ["winter", "spring", "summer", "autumn"];
const TIMES = ["day", "night"];

function request(url, cf) {
  const req = new Request(url);
  if (cf) req.cf = cf;
  return req;
}

describe("season and day/night calculation", () => {
  it("uses northern-hemisphere season boundaries", () => {
    assert.equal(seasonFromDate(12, 21), "winter");
    assert.equal(seasonFromDate(3, 19), "winter");
    assert.equal(seasonFromDate(3, 20), "spring");
    assert.equal(seasonFromDate(6, 20), "spring");
    assert.equal(seasonFromDate(6, 21), "summer");
    assert.equal(seasonFromDate(9, 21), "summer");
    assert.equal(seasonFromDate(9, 22), "autumn");
    assert.equal(seasonFromDate(12, 20), "autumn");
  });

  it("uses season-appropriate daylight hours", () => {
    assert.equal(timeFromHour(7, "winter"), "night");
    assert.equal(timeFromHour(8, "winter"), "day");
    assert.equal(timeFromHour(16, "winter"), "day");
    assert.equal(timeFromHour(17, "winter"), "night");
    assert.equal(timeFromHour(6, "summer"), "day");
    assert.equal(timeFromHour(21, "summer"), "night");
  });

  it("falls back to Europe/Madrid when timezone is missing", () => {
    const noonUtc = new Date("2026-06-21T12:00:00Z");
    const madrid = zonedParts(noonUtc, undefined);
    assert.equal(madrid.timeZone, "Europe/Madrid");
    const scene = resolveScene(request("https://lurk.jp/"), noonUtc);
    assert.equal(scene.season, "summer");
    assert.equal(scene.time, "day");
  });

  it("uses request.cf.timezone for local month, day, and hour", () => {
    const tokyo = resolveScene(
      request("https://lurk.jp/", { timezone: "Asia/Tokyo" }),
      new Date("2026-12-21T03:00:00Z"),
    );
    assert.equal(tokyo.season, "winter");
    assert.equal(tokyo.time, "day");

    const losAngeles = resolveScene(
      request("https://lurk.jp/", { timezone: "America/Los_Angeles" }),
      new Date("2026-12-21T08:30:00Z"),
    );
    assert.equal(losAngeles.season, "winter");
    assert.equal(losAngeles.time, "night");
  });
});

describe("query parameter overrides", () => {
  const now = new Date("2026-01-15T12:00:00Z");

  it("accepts valid season and time overrides", () => {
    const scene = resolveScene(
      request("https://lurk.jp/?season=autumn&time=day"),
      now,
    );
    assert.equal(scene.season, "autumn");
    assert.equal(scene.time, "day");
  });

  it("ignores invalid override values", () => {
    const scene = resolveScene(
      request("https://lurk.jp/?season=monsoon&time=dusk", {
        timezone: "Europe/Madrid",
      }),
      now,
    );
    assert.equal(scene.season, "winter");
    assert.equal(scene.time, "day");
  });
});

describe("HTML layer filtering", () => {
  const source = readFileSync(
    join(ROOT, "layouts/partials/homestead-scene.html"),
    "utf8",
  );

  it("keeps only the active season and time layers", () => {
    for (const season of SEASONS) {
      for (const time of TIMES) {
        const html = applyScene(
          `<section class="homestead-section" data-season="winter" data-time="night">${source}</section>`,
          season,
          time,
        );
        assert.match(html, new RegExp(`data-season="${season}"`));
        assert.match(html, new RegExp(`data-time="${time}"`));
        for (const other of SEASONS) {
          if (other !== season) {
            assert.equal(html.includes(`data-only-season="${other}"`), false);
          }
        }
        for (const other of TIMES) {
          if (other !== time) {
            assert.equal(html.includes(`data-only-time="${other}"`), false);
          }
        }
        assert.equal(html.includes(`data-only-season="${season}"`), true);
        if (time === "night") {
          assert.equal(html.includes('id="moon"'), true);
          assert.equal(html.includes('id="sun"'), false);
          assert.equal(html.includes('id="sun-glow"'), false);
          assert.equal(html.includes('id="sky-day"'), false);
        } else {
          assert.equal(html.includes('id="sun"'), true);
          assert.equal(html.includes('id="moon"'), false);
          assert.equal(html.includes('id="sun-glow"'), true);
          assert.equal(html.includes('id="sky-day"'), true);
        }
        if (season === "winter") {
          assert.equal(html.includes('class="snow-fall snow-a"'), true);
          assert.equal(/<g class="snow-fall[\s\S]*?<rect /.test(html), false);
        }
      }
    }
  });
});

describe("homepage size budget", () => {
  it("keeps every season/time homepage under 100 KiB uncompressed", () => {
    const homes = [
      ["en", join(PUBLIC, "index.html")],
      ["ja", join(PUBLIC, "ja", "index.html")],
      ["es", join(PUBLIC, "es", "index.html")],
    ];
    const report = [];
    for (const [lang, indexPath] of homes) {
      const html = readFileSync(indexPath, "utf8");
      const refs = referencedAssets(html);
      assert.equal(
        refs.some((ref) => ref.includes("favicon.ico")),
        false,
        `${lang} homepage must not link favicon.ico`,
      );
      assert.equal(
        refs.filter((ref) => ref.includes("homestead")).length,
        1,
        `${lang} homepage must load the house stylesheet once`,
      );

      for (const season of SEASONS) {
        for (const time of TIMES) {
          const filtered = applyScene(html, season, time);
          const weight = pageWeight(PUBLIC, indexPath, filtered);
          report.push(`${lang} ${season}/${time}: ${weight.bytes} bytes`);
          assert.deepEqual(weight.duplicates, []);
          assert.ok(
            weight.bytes < BUDGET,
            `${lang} ${season}/${time} is ${weight.bytes} bytes, over ${BUDGET}`,
          );
          assert.equal(filtered.includes(`data-only-season="${season === "winter" ? "spring" : "winter"}"`), false);
        }
      }
    }
    console.log(report.join("\n"));
  });
});

function pngSize(filePath) {
  const bytes = readFileSync(filePath);
  assert.equal(bytes.subarray(0, 8).toString("binary"), "\x89PNG\r\n\x1a\n");
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

describe("open graph card and page metadata", () => {
  it("ships a 1200x630 og.png and matching social tags", () => {
    const ogPath = join(PUBLIC, "hotlink-ok", "og.png");
    const size = pngSize(ogPath);
    assert.equal(size.width, 1200);
    assert.equal(size.height, 630);
    assert.ok(statSync(ogPath).size < 20_000, "og.png should stay lightweight");

    const home = readFileSync(join(PUBLIC, "index.html"), "utf8");
    assert.match(home, /property="?og:image"? content="?https:\/\/lurk\.jp\/hotlink-ok\/og\.png"?/);
    assert.match(home, /property="?og:image:width"? content="?1200"?/);
    assert.match(home, /property="?og:image:height"? content="?630"?/);
    assert.match(home, /property="?og:image:alt"? content="?lurk\.jp — internet corner"?/);
    assert.match(home, /property="?og:type"? content="?website"?/);
    assert.match(home, /property="?og:site_name"? content="?lurk\.jp"?/);
    assert.match(home, /name="?twitter:card"? content="?summary_large_image"?/);
    assert.match(home, /name="?twitter:image"? content="?https:\/\/lurk\.jp\/hotlink-ok\/og\.png"?/);
    assert.equal(home.includes("og-image.png"), false);
    assert.equal(existsSync(join(PUBLIC, "og-image.png")), false, "legacy og-image.png should not be shipped");
    assert.equal(home.includes("·"), false);

    const post = readFileSync(
      join(PUBLIC, "blog", "mikrotik-dual-wan-failover", "index.html"),
      "utf8",
    );
    assert.match(post, /property="?og:type"? content="?article"?/);
    assert.match(post, /class="?heading-anchor"?/);
    assert.match(post, /aria-label="?Link to /);
  });

  it("serves og.png with a cross-origin resource policy override", () => {
    const headers = readFileSync(join(PUBLIC, "_headers"), "utf8");
    const blocks = headers.split(/\n(?=\S)/);
    const root = blocks.find((b) => b.startsWith("/*\n"));
    const og = blocks.find((b) => b.startsWith("/hotlink-ok/og.png\n"));
    assert.ok(root, "/* header block missing");
    assert.ok(og, "/hotlink-ok/og.png header block missing");
    assert.match(root, /^  Cross-Origin-Resource-Policy: same-origin$/m);
    assert.match(og, /^  ! Cross-Origin-Resource-Policy$/m);
    assert.match(og, /^  Cross-Origin-Resource-Policy: cross-origin$/m);
    assert.doesNotMatch(og, /same-origin/);
  });

  it("describes sats as a converter with mempool fees", () => {
    const tools = readFileSync(join(PUBLIC, "tools", "index.html"), "utf8");
    assert.match(
      tools,
      /BTC, sats, EUR and USD converter and mempool fees/,
    );
    assert.match(tools, /pay me over lightning/);
    assert.equal(tools.includes("heading-anchor"), false);
  });
});
