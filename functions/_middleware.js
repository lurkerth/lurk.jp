const CANONICAL_ORIGIN = "https://lurk.jp";

function isPagesDevHost(hostname) {
  const host = String(hostname || "").toLowerCase();
  return host === "pages.dev" || host.endsWith(".pages.dev");
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (isPagesDevHost(url.hostname)) {
    return Response.redirect(
      new URL(`${url.pathname}${url.search}`, CANONICAL_ORIGIN).toString(),
      301,
    );
  }
  if (url.pathname === "/rss.xml") {
    const dest = new URL(url);
    dest.pathname = "/blog/index.xml";
    return Response.redirect(dest.toString(), 301);
  }
  return context.next();
}
