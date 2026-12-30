import { applyScene, resolveScene } from "./_scene.js";
import { homepageKind, terminalResponse } from "./_curl.js";
import {
  addVary,
  isAssetPath,
  isHiddenSpanishPath,
  localizePath,
  publicJaRedirect,
  queryLang,
  rewriteHref,
  rewritePublicEsUrls,
  rewritePublicJaUrls,
  rewriteResponseHtml,
  servedLang,
} from "./_lang.js";

function isHomepagePath(pathname) {
  const bare = pathname.replace(/^\/ja(?=\/|$)/, "") || "/";
  return bare === "/" || bare === "/index.html";
}

function cacheHeaders(response, homepage) {
  const headers = new Headers(response.headers);
  if (homepage) {
    headers.set("Cache-Control", "private, no-store");
    addVary(headers, "Accept-Encoding");
    addVary(headers, "User-Agent");
  }
  addVary(headers, "Accept-Language");
  return headers;
}

async function fetchAsset(context, pathname) {
  const target = new URL(context.request.url);
  target.pathname = pathname;
  let request = new Request(target, {
    method: context.request.method,
    headers: context.request.headers,
  });

  const load = async (req) => {
    if (context.env && context.env.ASSETS && typeof context.env.ASSETS.fetch === "function") {
      return context.env.ASSETS.fetch(req);
    }
    return context.next(req);
  };

  let response = await load(request);
  for (let hop = 0; hop < 3; hop += 1) {
    if (response.status < 300 || response.status >= 400) break;
    const location = response.headers.get("Location");
    if (!location) break;
    const nextUrl = new URL(location, target);
    if (
      (pathname.startsWith("/ja") && !nextUrl.pathname.startsWith("/ja")) ||
      (pathname.startsWith("/es-es") && !nextUrl.pathname.startsWith("/es-es"))
    ) {
      return new Response("not found", { status: 404 });
    }
    request = new Request(nextUrl, {
      method: context.request.method,
      headers: context.request.headers,
    });
    response = await load(request);
  }
  return response;
}

async function fetchLocalized(context, lang) {
  const url = new URL(context.request.url);
  const targetPath = localizePath(url.pathname, lang);
  if (targetPath === url.pathname) return context.next();
  return fetchAsset(context, targetPath);
}

async function localizedNotFound(context, lang, response) {
  if (response.status !== 404) return response;
  const candidates = lang === "en" ? ["/404.html", "/404"] : [`/${lang}/404`, `/${lang}/404.html`];
  let notFound = null;
  for (const path of candidates) {
    const candidate = await fetchAsset(context, path);
    if (candidate && candidate.status < 400) {
      notFound = candidate;
      break;
    }
  }
  if (!notFound) return response;
  const headers = new Headers(notFound.headers);
  headers.delete("Location");
  return new Response(notFound.body, {
    status: 404,
    headers,
  });
}

async function rewriteLinks(response, request) {
  const type = response.headers.get("content-type") || "";
  if (!type.includes("text/html")) return response;
  if (!queryLang(request)) {
    const headers = new Headers(response.headers);
    const body = await response.arrayBuffer();
    if (!headers.get("content-length")) {
      headers.set("content-length", String(body.byteLength));
    }
    return new Response(body, { status: response.status, headers });
  }
  const html = await response.text();
  const rewritten = rewriteResponseHtml(html, request, servedLang(request));
  return new Response(rewritten, { status: response.status, headers: response.headers });
}

async function applyHomepageScene(context, response) {
  const type = response.headers.get("content-type") || "";
  if (!type.includes("text/html")) return response;

  const { season, time } = resolveScene(context.request);
  const headers = cacheHeaders(response, true);

  if (typeof HTMLRewriter === "function") {
    const rewritten = new HTMLRewriter()
      .on(".homestead-section", {
        element(el) {
          el.setAttribute("data-season", season);
          el.setAttribute("data-time", time);
        },
      })
      .on("[data-only-season]", {
        element(el) {
          if (el.getAttribute("data-only-season") !== season) el.remove();
        },
      })
      .on("[data-only-time]", {
        element(el) {
          if (el.getAttribute("data-only-time") !== time) el.remove();
        },
      })
      .on("a[href]", {
        element(el) {
          const href = el.getAttribute("href");
          if (!href) return;
          const explicit = queryLang(context.request);
          const stripPrefix = !/^\/ja(\/|$)/.test(new URL(context.request.url).pathname);
          el.setAttribute("href", rewriteHref(href, { stripPrefix, explicitLang: explicit }));
        },
      })
      .transform(new Response(response.body, { status: response.status, headers }));

    if (context.request.method === "HEAD") {
      return new Response(null, { status: rewritten.status, headers: rewritten.headers });
    }
    return rewritten;
  }

  let html = applyScene(await response.text(), season, time);
  html = rewriteResponseHtml(html, context.request);
  if (context.request.method === "HEAD") {
    return new Response(null, { status: response.status, headers });
  }
  return new Response(html, { status: response.status, headers });
}

async function handleHtml(context, response) {
  const url = new URL(context.request.url);
  const homepage = isHomepagePath(url.pathname);
  if (homepage) return applyHomepageScene(context, response);

  const headers = cacheHeaders(response, false);
  const length = response.headers.get("content-length");
  if (length) headers.set("content-length", length);
  const rewritten = await rewriteLinks(
    new Response(response.body, { status: response.status, headers }),
    context.request,
  );
  if (context.request.method === "HEAD") {
    const headHeaders = new Headers(rewritten.headers);
    headHeaders.delete("content-length");
    return new Response(null, { status: rewritten.status, headers: headHeaders });
  }
  return rewritten;
}

export async function onRequest(context) {
  const method = context.request.method;
  if (method !== "GET" && method !== "HEAD") return context.next();

  const hiddenJa = publicJaRedirect(context.request);
  if (hiddenJa) return hiddenJa;

  const url = new URL(context.request.url);
  if (isHiddenSpanishPath(url.pathname)) {
    const notFound = await localizedNotFound(
      context,
      "en",
      new Response("not found", { status: 404 }),
    );
    const headers = cacheHeaders(notFound, false);
    return new Response(context.request.method === "HEAD" ? null : notFound.body, {
      status: 404,
      headers,
    });
  }
  if (isHomepagePath(url.pathname)) {
    const kind = homepageKind(context.request);
    if (kind !== "html") return terminalResponse(kind);
  }

  if (isAssetPath(url.pathname)) {
    const feedLang = queryLang(context.request);
    if (
      (feedLang === "ja" || feedLang === "es") &&
      url.pathname.endsWith(".xml") &&
      url.pathname !== "/sitemap.xml"
    ) {
      let feed = await fetchAsset(context, localizePath(url.pathname, feedLang));
      let spanish = feedLang === "es";
      if (spanish && feed.status === 404) {
        feed = await fetchAsset(context, url.pathname);
        spanish = false;
      }
      const raw = await feed.text();
      const body =
        feedLang === "ja"
          ? rewritePublicJaUrls(raw)
          : spanish
            ? rewritePublicEsUrls(raw)
            : raw;
      return new Response(context.request.method === "HEAD" ? null : body, {
        status: feed.status,
        headers: feed.headers,
      });
    }
    return context.next();
  }

  const lang = servedLang(context.request);
  let response = await fetchLocalized(context, lang);
  if (lang === "es" && response.status === 404) {
    response = await fetchLocalized(context, "en");
  }
  response = await localizedNotFound(context, lang === "ja" ? "ja" : "en", response);

  const type = response.headers.get("content-type") || "";
  if (!type.includes("text/html")) return response;
  return handleHtml(context, response);
}
