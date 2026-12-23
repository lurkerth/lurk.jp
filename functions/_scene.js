export const SEASONS = ["winter", "spring", "summer", "autumn"];
export const TIMES = ["day", "night"];
export const DEFAULT_TZ = "Europe/Madrid";

const DAYLIGHT = {
  winter: [8, 17],
  spring: [7, 19],
  summer: [6, 21],
  autumn: [7, 19],
};

export function seasonFromDate(month, day) {
  const md = month * 100 + day;
  if (md >= 1221 || md <= 319) return "winter";
  if (md <= 620) return "spring";
  if (md <= 921) return "summer";
  return "autumn";
}

export function timeFromHour(hour, season) {
  const [start, end] = DAYLIGHT[season] || DAYLIGHT.spring;
  return hour >= start && hour < end ? "day" : "night";
}

export function zonedParts(date, timeZone) {
  const zone = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TZ;
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(
    fmt.formatToParts(date).map((part) => [part.type, part.value]),
  );
  return {
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    timeZone: zone,
  };
}

export function isValidTimeZone(timeZone) {
  if (!timeZone || typeof timeZone !== "string") return false;
  try {
    Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function resolveScene(request, now = new Date()) {
  const url = new URL(request.url);
  const cfZone = request.cf?.timezone;
  const local = zonedParts(now, cfZone || DEFAULT_TZ);
  let season = seasonFromDate(local.month, local.day);
  let time = timeFromHour(local.hour, season);

  const seasonOverride = url.searchParams.get("season");
  const timeOverride = url.searchParams.get("time");
  if (SEASONS.includes(seasonOverride)) season = seasonOverride;
  if (TIMES.includes(timeOverride)) time = timeOverride;

  return { season, time, timeZone: local.timeZone };
}

export function keepLayer(onlySeason, onlyTime, season, time) {
  if (onlySeason && onlySeason !== season) return false;
  if (onlyTime && onlyTime !== time) return false;
  return true;
}

function attrValue(tag, name) {
  const quoted = tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`, "i"));
  if (quoted) return quoted[1];
  const bare = tag.match(new RegExp(`\\b${name}\\s*=\\s*([^\\s>]+)`, "i"));
  return bare ? bare[1] : null;
}

function tagName(tag) {
  const match = tag.match(/^<\/?([a-zA-Z0-9:-]+)/);
  return match ? match[1].toLowerCase() : "";
}

function skipElement(html, from, name) {
  let depth = 1;
  let i = from;
  const open = new RegExp(`<${name}\\b`, "ig");
  const close = new RegExp(`</${name}\\s*>`, "ig");
  while (i < html.length && depth > 0) {
    open.lastIndex = i;
    close.lastIndex = i;
    const nextOpen = open.exec(html);
    const nextClose = close.exec(html);
    if (!nextClose) return html.length;
    if (nextOpen && nextOpen.index < nextClose.index) {
      const tagEnd = html.indexOf(">", nextOpen.index);
      const raw = html.slice(nextOpen.index, tagEnd + 1);
      if (!raw.endsWith("/>")) depth += 1;
      i = tagEnd + 1;
    } else {
      depth -= 1;
      i = nextClose.index + nextClose[0].length;
    }
  }
  return i;
}

export function applyScene(html, season, time) {
  let next = html.replace(
    /(<section\b[^>]*\bhomestead-section\b[^>]*>)/i,
    (tag) =>
      tag
        .replace(/data-season\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, `data-season="${season}"`)
        .replace(/data-time\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, `data-time="${time}"`),
  );

  let out = "";
  let i = 0;
  while (i < next.length) {
    const start = next.indexOf("<", i);
    if (start === -1) {
      out += next.slice(i);
      break;
    }
    out += next.slice(i, start);
    const end = next.indexOf(">", start);
    if (end === -1) {
      out += next.slice(start);
      break;
    }
    const tag = next.slice(start, end + 1);
    const onlySeason = attrValue(tag, "data-only-season");
    const onlyTime = attrValue(tag, "data-only-time");
    if ((onlySeason || onlyTime) && !keepLayer(onlySeason, onlyTime, season, time)) {
      if (tag.startsWith("</") || tag.endsWith("/>")) {
        i = end + 1;
        continue;
      }
      i = skipElement(next, end + 1, tagName(tag));
      continue;
    }
    out += tag;
    i = end + 1;
  }
  return out;
}
