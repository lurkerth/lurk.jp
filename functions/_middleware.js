const CANONICAL_ORIGIN = "https://lurk.jp";

function isPagesDevHost(hostname) {
  const host = String(hostname || "").toLowerCase();
  return host === "pages.dev" || host.endsWith(".pages.dev");
}

function canonicalRedirect(url) {
  const dest = new URL(CANONICAL_ORIGIN);
  dest.pathname = url.pathname;
  dest.search = url.search;
  return Response.redirect(dest.toString(), 301);
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (isPagesDevHost(url.hostname)) {
    return canonicalRedirect(url);
  }
  if (url.pathname === "/rss.xml") {
    const dest = new URL(url);
    dest.pathname = "/blog/index.xml";
    return Response.redirect(dest.toString(), 301);
  }
  return context.next();
}
