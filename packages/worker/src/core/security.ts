import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "./app.ts";
import { randomToken } from "./encoding.ts";

/**
 * Headers for our own pages (index.ts says which those are): no framing but by the owner's own
 * Deck (`framedBy`), scripts only from this origin (/assets/*) or inline with this response's nonce.
 */
export const pageSecurity: MiddlewareHandler<AppEnv> = async (c, next) => {
  const nonce = randomToken();
  c.set("nonce", nonce);
  await next();
  const { reaches = [], framedBy = [] } = c.var;
  c.header(
    "content-security-policy",
    [
      "default-src 'self'",
      `script-src 'self' 'nonce-${nonce}'`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      ...(reaches.length ? [`connect-src 'self' ${reaches.join(" ")}`] : []),
      "frame-src 'self'",
      "form-action 'self'",
      `frame-ancestors ${framedBy.join(" ") || "'none'"}`,
      "base-uri 'none'",
    ].join("; "),
  );
  // It knows no list: a browser that reads the line above goes by that one.
  if (!framedBy.length) c.header("x-frame-options", "DENY");
  c.header("x-content-type-options", "nosniff");
  // Who is sent on inside a Deck, as to sign in, is asked there again in which one: the browser goes on saying it.
  const goesOn = framedBy.length > 0 && c.res.status === 302;
  c.header("referrer-policy", goesOn ? "origin" : "same-origin");
  c.header("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  c.header("cache-control", "private, no-store");
};
