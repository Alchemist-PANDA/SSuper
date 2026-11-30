/**
 * Lightweight cutover shim for the legacy `ai-super-sales-agent-x-production` Worker.
 * - Browser GET/HEAD navigations redirect (302 during verification, 301 after cutover)
 *   to https://chat.city-science-academy-digital-campus.workers.dev.
 * - /api/*, /agents/*, /oauth/*, and non-GET/HEAD requests are transparently proxied
 *   so in-flight API calls, SSE streams, and POST webhooks never break or double-execute.
 */
interface Env {
  TARGET_ORIGIN?: string;
  REDIRECT_STATUS?: string;
  CHAT_SERVICE?: { fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> };
}

// Preserve ChatAgent Durable Object class export for rollback safety
export class ChatAgent {}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const targetOrigin =
      env.TARGET_ORIGIN || "https://chat.city-science-academy-digital-campus.workers.dev";
    const targetUrl = `${targetOrigin}${url.pathname}${url.search}`;

    const isApiOrNonGet =
      (request.method !== "GET" && request.method !== "HEAD") ||
      url.pathname.startsWith("/api/") ||
      url.pathname.startsWith("/agents/") ||
      url.pathname.startsWith("/oauth/");

    if (isApiOrNonGet) {
      const forwardedHeaders = new Headers(request.headers);
      forwardedHeaders.delete("host");
      forwardedHeaders.set("X-Forwarded-Host", url.host);
      const upstreamReq = new Request(targetUrl, {
        method: request.method,
        headers: forwardedHeaders,
        body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
        redirect: "manual",
      });
      return env.CHAT_SERVICE ? env.CHAT_SERVICE.fetch(upstreamReq) : fetch(upstreamReq);
    }

    const status = env.REDIRECT_STATUS === "301" ? 301 : 302;
    return Response.redirect(targetUrl, status);
  },
};
