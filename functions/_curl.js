import { FRAME_DELAY_MS, FRAMES, STATIC_CARD } from "./_curl_frames.js";

const HIDE_CURSOR = "\x1b[?25l";
const SHOW_CURSOR = "\x1b[?25h";
const RESET = "\x1b[0m";
const CLEAR_HOME = "\x1b[2J\x1b[H";
const HOME = "\x1b[H";
const TERMINAL_UA = /curl\/|httpie\/|wget\//i;

function parseAccept(header) {
  if (!header) return [];
  return header.split(",").map((part, index) => {
    const pieces = part.trim().split(";");
    const media = (pieces[0] || "").trim().toLowerCase();
    let q = 1;
    for (const piece of pieces.slice(1)) {
      const [rawKey, rawValue] = piece.split("=");
      if ((rawKey || "").trim().toLowerCase() === "q") {
        const parsed = Number((rawValue || "").trim());
        q = Number.isFinite(parsed) ? parsed : 0;
      }
    }
    return { media, q, index };
  });
}

function bestRange(ranges, media) {
  let best = null;
  for (const range of ranges) {
    if (range.media !== media) continue;
    if (
      !best ||
      range.q > best.q ||
      (range.q === best.q && range.index < best.index)
    ) {
      best = range;
    }
  }
  return best;
}

function wantsHtml(request) {
  const ranges = parseAccept(request.headers.get("accept"));
  const html = bestRange(ranges, "text/html");
  if (!html || html.q <= 0) return false;
  const star = bestRange(ranges, "*/*");
  if (!star) return true;
  if (html.q > star.q) return true;
  if (html.q < star.q) return false;
  return html.index < star.index;
}

export function wantsTerminalCard(request) {
  const method = request.method;
  if (method !== "GET" && method !== "HEAD") return false;
  const url = new URL(request.url);
  if (url.pathname !== "/") return false;
  const ua = request.headers.get("user-agent") || "";
  if (!TERMINAL_UA.test(ua)) return false;
  if (wantsHtml(request)) return false;
  return true;
}

export function homepageKind(request) {
  if (!wantsTerminalCard(request)) return "html";
  if (request.method === "HEAD") return "terminal-head";
  const url = new URL(request.url);
  if (url.searchParams.get("static") === "1") return "terminal-static";
  return "terminal-stream";
}

export function terminalHeaders() {
  return {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "private, no-store",
    Vary: "Accept-Encoding, User-Agent",
    "X-Content-Type-Options": "nosniff",
  };
}

function streamAnimation() {
  const encoder = new TextEncoder();
  let timer = null;
  let cancelled = false;

  const stream = new ReadableStream({
    start(controller) {
      const closeWithRestore = () => {
        if (cancelled) return;
        cancelled = true;
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        try {
          controller.enqueue(encoder.encode(`${SHOW_CURSOR}${RESET}\n`));
          controller.close();
        } catch {
          try {
            controller.close();
          } catch {
          }
        }
      };

      controller.enqueue(
        encoder.encode(`${HIDE_CURSOR}${CLEAR_HOME}${FRAMES[0]}`),
      );

      let index = 1;
      const tick = () => {
        if (cancelled) return;
        if (index >= FRAMES.length) {
          closeWithRestore();
          return;
        }
        try {
          controller.enqueue(encoder.encode(`${HOME}${FRAMES[index]}`));
        } catch {
          cancelled = true;
          if (timer !== null) clearTimeout(timer);
          timer = null;
          return;
        }
        index += 1;
        timer = setTimeout(tick, FRAME_DELAY_MS);
      };
      timer = setTimeout(tick, FRAME_DELAY_MS);
    },
    cancel() {
      cancelled = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    },
  });

  return new Response(stream, { status: 200, headers: terminalHeaders() });
}

export function terminalResponse(kind) {
  if (kind === "terminal-head") {
    return new Response(null, { status: 200, headers: terminalHeaders() });
  }
  if (kind === "terminal-static") {
    return new Response(`${STATIC_CARD}${RESET}\n`, {
      status: 200,
      headers: terminalHeaders(),
    });
  }
  return streamAnimation();
}
