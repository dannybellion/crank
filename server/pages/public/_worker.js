const home = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Crank</title>
<link rel="icon" type="image/x-icon" href="/favicon.ico">
<link rel="icon" type="image/png" sizes="192x192" href="/favicon.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>
body{margin:0;background:#15181d;color:#f1f3f6;font:16px system-ui;min-height:100svh;display:grid;place-items:center;text-align:center}
img{border-radius:16px}h1{font-size:32px;letter-spacing:-1px;margin:14px 0 4px}p{margin:0;color:#a6afbd}
</style></head>
<body><main><img src="/favicon.png" alt="" width="72" height="72">
<h1>Crank</h1><p>Indoor cycling MCP connector</p></main></body></html>`;

// The bound Worker checks the exact origin and token audience. Preserve the
// incoming URL so the new hostname never inherits the original host's grants.
export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/" && ["GET", "HEAD"].includes(request.method)) {
      return new Response(request.method === "HEAD" ? null : home, {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy":
            "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'",
          "X-Robots-Tag": "noindex",
        },
      });
    }
    if (
      pathname !== "/mcp" &&
      pathname !== "/.well-known/oauth-protected-resource/mcp" &&
      pathname !== "/favicon.png" &&
      pathname !== "/favicon.ico" &&
      pathname !== "/apple-touch-icon.png"
    ) {
      return new Response(null, { status: 404 });
    }
    return env.CRANK.fetch(request);
  },
};
