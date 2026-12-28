import { applyScene, resolveScene } from "./_scene.js";
import { homepageKind, terminalResponse } from "./_curl.js";

function cacheHeaders(response) {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "private, no-store");
  headers.set("Vary", "Accept-Encoding, User-Agent");
  return headers;
}

async function handle(context) {
  const response = await context.next();
  const type = response.headers.get("content-type") || "";
  if (!type.includes("text/html")) return response;

  const { season, time } = resolveScene(context.request);
  const headers = cacheHeaders(response);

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
      .transform(new Response(response.body, { status: response.status, headers }));

    if (context.request.method === "HEAD") {
      return new Response(null, { status: rewritten.status, headers: rewritten.headers });
    }
    return rewritten;
  }

  const html = applyScene(await response.text(), season, time);
  if (context.request.method === "HEAD") {
    return new Response(null, { status: response.status, headers });
  }
  return new Response(html, { status: response.status, headers });
}

export async function onRequest(context) {
  const method = context.request.method;
  if (method !== "GET" && method !== "HEAD") return context.next();
  const kind = homepageKind(context.request);
  if (kind !== "html") return terminalResponse(kind);
  return handle(context);
}
