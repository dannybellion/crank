import test from "node:test";
import assert from "node:assert/strict";
import pages from "../pages/public/_worker.js";

test("Pages passes the original MCP request and discovery URL to the Worker", async () => {
  const origin = "https://crank-test.pages.dev";
  for (const path of [
    "/mcp",
    "/.well-known/oauth-protected-resource/mcp",
    "/favicon.ico",
    "/favicon.png",
    "/apple-touch-icon.png",
  ]) {
    const request = new Request(
      origin + path,
      path === "/mcp"
        ? {
            method: "POST",
            headers: { Authorization: "Bearer test-only" },
            body: "{}",
          }
        : {}
    );
    const challenge = new Response(null, {
      status: 401,
      headers: { "WWW-Authenticate": "Bearer" },
    });
    const result = await pages.fetch(request, {
      CRANK: {
        fetch(incoming) {
          assert.equal(incoming, request);
          return challenge;
        },
      },
    });
    assert.equal(result, challenge);
  }
});

test("Pages keeps app and login endpoints off the connector host", async () => {
  for (const path of [
    "/index.html",
    "/state",
    "/connections",
    "/authorize",
    "/oauth/token",
    "/mcp/other",
    "/_worker.js",
  ]) {
    const result = await pages.fetch(
      new Request("https://crank-test.pages.dev" + path),
      {}
    );
    assert.equal(result.status, 404);
  }
});

test("the public connector page links to Crank icons without invoking the API", async () => {
  const page = await pages.fetch(
    new Request("https://crank-test.pages.dev/"),
    {}
  );
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /<title>Crank<\/title>/);
  assert.match(html, /rel="icon"[^>]+href="\/favicon.png"/);
});
