// Cookie-free language resolution: ?lang= overrides path prefix, then Accept-Language.
// Spanish HTML is built at /es-es. Public ?lang=es selects it. /es and /es-es are not public paths.

export const LANGS = ["en", "ja", "es"];
const LANG_SET = new Set(LANGS);
const PREFIXED = ["ja"];
const INTERNAL_PREFIXES = ["ja", "es-es"];
const ES_ASSET_PREFIX = "es-es";

export function queryLang(request) {
  try {
    const raw = new URL(request.url).searchParams.get("lang");
    if (raw == null || raw === "") return null;
    const value = raw.trim().toLowerCase();
    return LANG_SET.has(value) ? value : null;
  } catch {
    return null;
  }
}

export function pathLang(pathname) {
  for (const lang of PREFIXED) {
    if (pathname === `/${lang}` || pathname.startsWith(`/${lang}/`)) return lang;
  }
  return null;
}

export function internalPrefix(pathname) {
  for (const prefix of INTERNAL_PREFIXES) {
    if (pathname === `/${prefix}` || pathname.startsWith(`/${prefix}/`)) return prefix;
  }
  return null;
}

export function stripLangPrefix(pathname) {
  const prefix = internalPrefix(pathname);
  if (!prefix) return pathname || "/";
  const stripped = pathname.slice(prefix.length + 1);
  return stripped ? stripped : "/";
}

export function localizePath(pathname, lang) {
  const bare = stripLangPrefix(pathname || "/");
  if (lang === "en") return bare;
  const prefix = lang === "es" ? ES_ASSET_PREFIX : lang;
  if (bare === "/") return `/${prefix}/`;
  return `/${prefix}${bare.startsWith("/") ? bare : `/${bare}`}`;
}

export function hasSpanish(pathname) {
  const bare = stripLangPrefix(pathname || "/");
  if (bare === "/about" || bare === "/about/" || bare === "/about/index.html") return true;
  if (bare === "/colophon" || bare === "/colophon/" || bare === "/colophon/index.html") {
    return true;
  }
  if (bare === "/rss" || bare === "/rss/" || bare === "/rss/index.html") return true;
  if (bare === "/blog" || bare === "/blog/" || bare.startsWith("/blog/")) return true;
  if (bare === "/tags" || bare === "/tags/" || bare.startsWith("/tags/")) return true;
  return false;
}

export function isHiddenSpanishPath(pathname) {
  return (
    pathname === "/es" ||
    pathname.startsWith("/es/") ||
    pathname === "/es-es" ||
    pathname.startsWith("/es-es/")
  );
}

function parseAcceptLanguage(header) {
  if (!header) return [];
  const out = [];
  for (const part of String(header).split(",")) {
    const bits = part.trim().split(";");
    const tag = (bits[0] || "").trim().toLowerCase();
    if (!tag) continue;
    let q = 1;
    for (let i = 1; i < bits.length; i += 1) {
      const match = /^\s*q\s*=\s*([0-9]*\.?[0-9]+)\s*$/i.exec(bits[i]);
      if (!match) continue;
      const parsed = Number(match[1]);
      q = Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : 0;
    }
    out.push({ tag, q });
  }
  return out;
}

function bestMatch(entries, prefix) {
  let q = -1;
  let index = Infinity;
  for (let i = 0; i < entries.length; i += 1) {
    const { tag, q: weight } = entries[i];
    if (weight <= 0) continue;
    if (tag === prefix || tag.startsWith(`${prefix}-`)) {
      if (weight > q) {
        q = weight;
        index = i;
      }
    }
  }
  return { q, index };
}

export function langFromAccept(header, langs = LANGS) {
  const entries = parseAcceptLanguage(header);
  let best = { lang: "en", q: -1, index: Infinity };
  for (const lang of langs) {
    const match = bestMatch(entries, lang);
    if (match.q < 0) continue;
    if (match.q > best.q || (match.q === best.q && match.index < best.index)) {
      best = { lang, q: match.q, index: match.index };
    }
  }
  return best.q < 0 ? "en" : best.lang;
}

export function resolveLang(request) {
  return (
    queryLang(request) ||
    pathLang(new URL(request.url).pathname) ||
    langFromAccept(request.headers.get("Accept-Language"))
  );
}

export function servedLang(request) {
  const lang = resolveLang(request);
  if (lang !== "es") return lang;
  const pathname = new URL(request.url).pathname;
  if (hasSpanish(pathname)) return "es";
  if (queryLang(request) === "es") return "en";
  const explicit = queryLang(request);
  if (explicit === "en" || explicit === "ja") return explicit;
  return langFromAccept(request.headers.get("Accept-Language"), ["en", "ja"]);
}

function stripPrefixPath(pathname, prefix) {
  if (pathname === `/${prefix}` || pathname === `/${prefix}/`) return "/";
  if (!pathname.startsWith(`/${prefix}/`)) return null;
  return pathname.slice(prefix.length + 1) || "/";
}

function rewritePublicLangUrls(text, pathPrefix, lang) {
  const pattern = new RegExp(
    `(https:\\/\\/lurk\\.jp)?\\/${pathPrefix}(?=\\/|$|["'\\s<])(\\/[^"'<\\s]*)?`,
    "g",
  );
  return String(text).replace(pattern, (full, host, rest) => {
    const path = rest || "/";
    const prefix = host || "";
    if (/\.(css|xml|png|jpe?g|gif|webp|svg|ico|txt|json|js|map|woff2?)(\?|$)/i.test(path)) {
      return `${prefix}${path}`;
    }
    if (path.includes("?")) return `${prefix}${path}&lang=${lang}`;
    return `${prefix}${path}?lang=${lang}`;
  });
}

export function rewritePublicJaUrls(text) {
  return rewritePublicLangUrls(text, "ja", "ja");
}

function rewriteSpanishPublicUrl(raw) {
  if (!raw) return raw;
  let absolute = false;
  let working = raw;
  if (/^https?:\/\//i.test(raw)) {
    let url;
    try {
      url = new URL(raw);
    } catch {
      return raw;
    }
    if (url.hostname !== "lurk.jp") return raw;
    absolute = true;
    working = `${url.pathname}${url.search}${url.hash}`;
  } else if (!raw.startsWith("/")) {
    return raw;
  }
  const parts = splitHref(working);
  const pathname = parts.path || "/";
  if (pathname !== "/es-es" && !pathname.startsWith("/es-es/")) return raw;
  if (isAssetPath(pathname) && !pathname.endsWith(".xml")) return raw;
  const bare = stripLangPrefix(pathname);
  const params = new URLSearchParams(parts.query);
  params.set("lang", "es");
  const next = `${bare}?${params.toString()}${parts.hash}`;
  return absolute ? `https://lurk.jp${next}` : next;
}

export function rewritePublicEsUrls(text) {
  return String(text)
    .replace(
      /\b(href|src)=("([^"]*)"|'([^']*)')/gi,
      (full, attr, _quoted, d, s) => {
        const value = d ?? s ?? "";
        const next = rewriteSpanishPublicUrl(value);
        if (next === value) return full;
        const quote = d != null ? '"' : "'";
        return `${attr}=${quote}${next}${quote}`;
      },
    )
    .replace(/<(link|guid)>([^<]*)<\/\1>/gi, (full, tag, value) => {
      const next = rewriteSpanishPublicUrl(value.trim());
      if (next === value.trim()) return full;
      return `<${tag}>${next}</${tag}>`;
    });
}

export function publicJaRedirect(request) {
  const method = request.method;
  if (method !== "GET" && method !== "HEAD") return null;
  const url = new URL(request.url);
  const stripped = stripPrefixPath(url.pathname, "ja");
  if (stripped == null) return null;
  url.pathname = stripped;
  url.searchParams.set("lang", "ja");
  return Response.redirect(url.toString(), 301);
}

export function addVary(headers, token) {
  const current = headers.get("Vary") || "";
  const tokens = current
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (!tokens.some((item) => item.toLowerCase() === token.toLowerCase())) {
    tokens.push(token);
  }
  headers.set("Vary", tokens.join(", "));
  return headers;
}

function isInternalHref(href) {
  if (!href) return false;
  if (href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("data:")) {
    return false;
  }
  if (/^https?:\/\//i.test(href)) {
    try {
      return new URL(href).hostname === "lurk.jp";
    } catch {
      return false;
    }
  }
  return href.startsWith("/");
}

function splitHref(href) {
  const hashIndex = href.indexOf("#");
  const hash = hashIndex >= 0 ? href.slice(hashIndex) : "";
  const withoutHash = hashIndex >= 0 ? href.slice(0, hashIndex) : href;
  const queryIndex = withoutHash.indexOf("?");
  const query = queryIndex >= 0 ? withoutHash.slice(queryIndex + 1) : "";
  const path = queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash;
  return { path, query, hash };
}

export function isAssetPath(pathname) {
  return /\.(css|xml|png|jpe?g|gif|webp|svg|ico|txt|json|js|map|woff2?)$/i.test(
    pathname,
  );
}

export function rewriteHref(href, { stripPrefix, explicitLang }) {
  if (!isInternalHref(href)) return href;
  let absolute = false;
  let working = href;
  if (/^https?:\/\//i.test(href)) {
    absolute = true;
    const url = new URL(href);
    working = `${url.pathname}${url.search}${url.hash}`;
  }
  const parts = splitHref(working);
  let pathname = parts.path || "/";
  if (isAssetPath(pathname)) {
    if (pathname.endsWith(".xml")) {
      const prefix = internalPrefix(pathname);
      if (prefix === "ja" || prefix === "es-es") {
        const bare = stripLangPrefix(pathname);
        const lang = prefix === "ja" ? "ja" : "es";
        const next = `${bare}?lang=${lang}${parts.hash}`;
        return absolute ? `https://lurk.jp${next}` : next;
      }
    }
    return href;
  }
  if (stripPrefix) pathname = stripLangPrefix(pathname);
  let query = parts.query;
  if (explicitLang) {
    const params = new URLSearchParams(query);
    params.set("lang", explicitLang);
    query = params.toString();
  }
  const next = `${pathname}${query ? `?${query}` : ""}${parts.hash}`;
  return absolute ? `https://lurk.jp${next}` : next;
}

function isIdentityLink(tag) {
  return /\brel\s*=\s*["']?canonical["']?/i.test(tag) || /\bhreflang\s*=/i.test(tag);
}

export function rewriteHtml(html, options) {
  const held = [];
  const masked = html.replace(/<link\b[^>]*>/gi, (tag) => {
    if (!isIdentityLink(tag)) return tag;
    held.push(tag);
    return `<!--lurk-id-${held.length - 1}-->`;
  });
  const rewritten = masked.replace(
    /\b(href|action)=("([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (full, attr, _quoted, d, s, bare) => {
      const value = d ?? s ?? bare ?? "";
      const next = rewriteHref(value, options);
      if (next === value) return full;
      const quote = d != null ? '"' : s != null ? "'" : "";
      return `${attr}=${quote}${next}${quote}`;
    },
  );
  return rewritten.replace(/<!--lurk-id-(\d+)-->/g, (_, index) => held[Number(index)]);
}

export function rewriteResponseHtml(html, request, servedLang) {
  const url = new URL(request.url);
  const explicit = queryLang(request);
  const stripPrefix = !pathLang(url.pathname);
  if (!stripPrefix && !explicit) return html;
  return rewriteHtml(html, { stripPrefix, explicitLang: explicit });
}
