import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  applyScene,
  resolveScene,
  seasonFromDate,
  timeFromHour,
  zonedParts,
} from "../functions/_scene.js";

const ROOT = new URL("..", import.meta.url).pathname;
const PUBLIC = join(ROOT, "public");
const BUDGET = 102400;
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
    const indexPath = join(PUBLIC, "index.html");
    const html = readFileSync(indexPath, "utf8");
    const cssFiles = readdirSync(join(PUBLIC, "css")).filter((name) =>
      name.endsWith(".css"),
    );
    assert.equal(cssFiles.length, 1, "expected a single built CSS file");
    const extras =
      statSync(join(PUBLIC, "css", cssFiles[0])).size +
      statSync(join(PUBLIC, "favicon.ico")).size +
      statSync(join(PUBLIC, "favicon.svg")).size +
      statSync(join(PUBLIC, "apple-touch-icon.png")).size;

    const report = [];
    for (const season of SEASONS) {
      for (const time of TIMES) {
        const filtered = applyScene(html, season, time);
        const total = Buffer.byteLength(filtered) + extras;
        report.push(`${season}/${time}: ${total} bytes`);
        assert.ok(
          total < BUDGET,
          `${season}/${time} is ${total} bytes, over ${BUDGET}`,
        );
        assert.equal(filtered.includes(`data-only-season="${season === "winter" ? "spring" : "winter"}"`), false);
      }
    }
    console.log(report.join("\n"));
  });
});
