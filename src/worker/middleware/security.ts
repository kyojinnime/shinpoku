import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../env";

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

function applySecurityHeaders(headers: Headers, url: string): void {
  headers.set("Content-Security-Policy", CONTENT_SECURITY_POLICY);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), payment=(), usb=()"
  );
  headers.set("X-Frame-Options", "DENY");
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  if (url.startsWith("https://")) {
    headers.set(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains"
    );
  }
}

/** Header keamanan + tolak CORS lintas origin untuk semua response Worker. */
export const securityHeaders: MiddlewareHandler<AppEnv> = async (c, next) => {
  const { req } = c;
  const { url } = req;
  const origin = req.header("origin");
  if (origin && origin !== new URL(url).origin) {
    const res = c.json(
      {
        error: {
          code: "forbidden_origin",
          message: "Origin tidak diizinkan untuk API ini.",
        },
      },
      403
    );
    applySecurityHeaders(res.headers, url);
    return res;
  }

  await next();
  const { res } = c;
  const headers = new Headers(res.headers);
  applySecurityHeaders(headers, url);
  c.res = new Response(res.body, {
    headers,
    status: res.status,
    statusText: res.statusText,
  });
};
