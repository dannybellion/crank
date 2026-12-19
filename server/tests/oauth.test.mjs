import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import {
  Miniflare,
  convertV4MiniflareOptions,
  Response as WorkerResponse,
} from "miniflare";
import { readFileSync } from "node:fs";
import { generateKeyPairSync, createHash, sign } from "node:crypto";

const origin = "https://crank.test",
  custom = "https://training.test",
  issuer = "https://login.test",
  redirect = "com.crank.training:/oauth";
const encode = (value) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");
const challenge = (s) => createHash("sha256").update(s).digest("base64url");
const json = (body) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
const auth = (token) => ({ headers: { Authorization: "Bearer " + token } });
test("OIDC, app sign-in, OAuth consent, resource separation, refresh and revocation", async (t) => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  let nonce,
    verifierHash,
    subject = "rider-a";
  const bundle = await build({
    entryPoints: ["worker.ts"],
    bundle: true,
    write: false,
    external: ["node:*", "cloudflare:*"],
    platform: "neutral",
    loader: { ".bin": "binary" },
    conditions: ["worker", "workerd", "browser"],
    mainFields: ["module", "main"],
    format: "esm",
  });
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: bundle.outputFiles[0].text,
      compatibilityDate: "2026-10-01",
      compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
      d1Databases: ["DB"],
      kvNamespaces: ["OAUTH_KV"],
      bindings: {
        APP: "old-phone",
        MCP: "old-client",
        PUBLIC_ORIGIN: origin,
        MCP_ORIGIN: custom,
        OIDC_ISSUER: issuer,
        CLERK_NATIVE: "true",
        OIDC_CLIENT_ID: "test-client",
        OIDC_CLIENT_SECRET: "test-only",
      },
      outboundService: async (req) => {
        const u = new URL(req.url);
        assert.equal(u.origin, issuer);
        if (u.pathname === "/.well-known/openid-configuration")
          return WorkerResponse.json({
            issuer,
            authorization_endpoint: issuer + "/login",
            token_endpoint: issuer + "/token",
            jwks_uri: issuer + "/keys",
            id_token_signing_alg_values_supported: ["RS256"],
          });
        if (u.pathname === "/keys" || u.pathname === "/.well-known/jwks.json")
          return WorkerResponse.json({
            keys: [
              {
                ...publicKey.export({ format: "jwk" }),
                kid: "one",
                alg: "RS256",
              },
            ],
          });
        assert.equal(u.pathname, "/token");
        const p = new URLSearchParams(await req.text());
        assert.equal(challenge(p.get("code_verifier")), verifierHash);
        const now = Math.floor(Date.now() / 1000);
        const payload =
          encode({ alg: "RS256", kid: "one" }) +
          "." +
          encode({
            sub: subject,
            iss: issuer,
            aud: "test-client",
            iat: now,
            exp: now + 120,
            nonce,
          });
        return WorkerResponse.json({
          access_token: "test-identity",
          token_type: "bearer",
          id_token:
            payload +
            "." +
            sign("sha256", Buffer.from(payload), privateKey).toString(
              "base64url"
            ),
        });
      },
    })
  );
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DB");
  await db.exec(
    readFileSync("schema.sql", "utf8")
      .replace(/^--.*$/gm, "")
      .replaceAll("\n", " ")
      .replaceAll(";", ";\n")
      .trim()
  );
  await db
    .prepare("INSERT INTO plans VALUES('original',4,?)")
    .bind(JSON.stringify({ ftp: 270, workouts: [], sessions: [] }))
    .run();
  const req = (path, options = {}) =>
    mf.dispatchFetch(origin + path, { ...options, redirect: "manual" });
  const check = async (r, status = 200) => {
    if (r.status !== status)
      assert.fail(
        "Expected " +
          status +
          " got " +
          r.status +
          " " +
          (await r.text()).slice(0, 230)
      );
    return r;
  };
  const launcher = readFileSync(
    "../mobile/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png"
  );
  for (const host of [origin, custom]) {
    const png = await check(await mf.dispatchFetch(host + "/favicon.png"));
    assert.equal(png.headers.get("content-type"), "image/png");
    assert.deepEqual(Buffer.from(await png.arrayBuffer()), launcher);
    const ico = await check(await mf.dispatchFetch(host + "/favicon.ico"));
    assert.equal(ico.headers.get("content-type"), "image/x-icon");
    const bytes = Buffer.from(await ico.arrayBuffer());
    assert.equal(bytes.readUInt16LE(2), 1);
    assert.ok(bytes.includes(launcher));
    const head = await check(
      await mf.dispatchFetch(host + "/favicon.png", { method: "HEAD" })
    );
    assert.equal(await head.text(), "");
    await check(
      await mf.dispatchFetch(host + "/favicon.png", { method: "POST" }),
      405
    );
  }
  await check(await mf.dispatchFetch("https://other.test/favicon.png"), 404);
  const discovery = await (
    await check(await req("/.well-known/oauth-authorization-server"))
  ).json();
  assert.equal(discovery.issuer, origin);
  const unauth = await check(await req("/mcp"), 401);
  assert.match(
    unauth.headers.get("www-authenticate"),
    /oauth-protected-resource/
  );
  const meta = await (
    await check(await req("/.well-known/oauth-protected-resource/mcp"))
  ).json();
  assert.equal(meta.resource, origin + "/mcp");
  assert.equal(meta.resource_name, "Crank");
  const customMeta = await (
    await check(
      await mf.dispatchFetch(
        custom + "/.well-known/oauth-protected-resource/mcp"
      )
    )
  ).json();
  assert.equal(customMeta.resource, custom + "/mcp");
  assert.equal(customMeta.resource_name, "Crank");
  assert.deepEqual(customMeta.authorization_servers, [origin]);
  await check(await mf.dispatchFetch("https://unknown.test/mcp"), 404);
  await check(
    await mf.dispatchFetch(custom + "/state", auth("old-phone")),
    404
  );
  await check(await mf.dispatchFetch(custom + "/mcp", auth("old-client")), 401);
  const phone = (await (await check(await req("/mobile-client"))).json())
    .clientId;
  const callback = "https://claude.ai/api/mcp/auth_callback";
  const connector = (
    await (
      await check(
        await req(
          "/oauth/register",
          json({
            client_name: "Test connector",
            redirect_uris: [callback],
            token_endpoint_auth_method: "none",
            grant_types: ["authorization_code", "refresh_token"],
          })
        ),
        201
      )
    ).json()
  ).client_id;
  const tokenReq = (values) =>
    req("/oauth/token", {
      method: "POST",
      body: new URLSearchParams(values),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    });
  async function login(
    mobile,
    {
      mcpOrigin = origin,
      denied = false,
      uninvited = false,
      wrongAudience = false,
      setup,
      expired = false,
    } = {}
  ) {
    const client_id = mobile ? phone : connector,
      redirect_uri = mobile ? redirect : callback;
    const resource =
      mobile || wrongAudience ? origin + "/app" : mcpOrigin + "/mcp";
    const code_verifier = crypto.randomUUID() + crypto.randomUUID();
    const start =
      "/authorize?" +
      new URLSearchParams({
        response_type: "code",
        client_id,
        redirect_uri,
        scope: (mobile ? "account" : "training") + " offline_access",
        resource,
        ...(setup ? { setup } : {}),
        state: "check",
        code_challenge: challenge(code_verifier),
        code_challenge_method: "S256",
      });
    const prompt = await req(start);
    if (wrongAudience) return check(prompt, 400);
    if (expired) return check(prompt, 403);
    await check(prompt);
    const handle = (await prompt.text()).match(
      /name="handle" value="([^"]+)"/
    )[1];
    const cookie = (r) =>
      r.headers
        .getSetCookie()
        .map((v) => v.split(";")[0])
        .join("; ");
    const allow = await check(
      await req("/authorize", {
        method: "POST",
        headers: {
          Cookie: cookie(prompt),
          Origin: origin,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          handle,
          decision: denied ? "deny" : "approve",
        }),
      }),
      303
    );
    const url = new URL(allow.headers.get("location"));
    if (denied)
      return assert.equal(url.searchParams.get("error"), "access_denied");
    assert.equal(url.origin, issuer);
    nonce = url.searchParams.get("nonce");
    verifierHash = url.searchParams.get("code_challenge");
    const go = await req(
      "/callback?" +
        new URLSearchParams({
          state: url.searchParams.get("state"),
          code: "mock",
        }),
      { headers: { Cookie: cookie(allow) } }
    );
    if (uninvited) return check(go, 403);
    await check(go, 303);
    const next = new URL(go.headers.get("location"));
    assert.equal(next.searchParams.get("state"), "check");
    const args = {
      grant_type: "authorization_code",
      client_id,
      code: next.searchParams.get("code"),
      code_verifier,
      redirect_uri,
      resource,
    };
    const response = await check(await tokenReq(args));
    const tokens = await response.json();
    assert.ok(tokens.refresh_token);
    return tokens;
  }
  await login(false, { wrongAudience: true });
  await login(false, { denied: true });
  subject = "stranger";
  await login(true, { uninvited: true });
  subject = "rider-a";
  const setupPhone = (token) =>
    req("/mobile-client", { method: "POST", ...auth(token) });
  await check(await setupPhone("old-client"), 401);
  const { setup } = await (await check(await setupPhone("old-phone"))).json();
  assert.ok(setup);
  const app = await login(true, { setup });
  await login(true, { setup, expired: true });
  assert.equal(
    (await (await check(await setupPhone("old-phone"))).json()).setup,
    undefined
  );
  assert.equal(
    (await (await check(await req("/state", auth(app.access_token)))).json())
      .plan.ftp,
    270
  );
  const mcp = await login(false);
  assert.equal(
    (await (await check(await req("/state", auth(app.access_token)))).json())
      .rider,
    "original"
  );
  await check(await req("/state", auth(mcp.access_token)), 401);
  await check(await req("/mcp", auth(app.access_token)), 401);
  const call = (host = origin, token = mcp.access_token) =>
    mf.dispatchFetch(host + "/mcp", {
      ...json({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      headers: {
        ...auth(token).headers,
        Accept: "application/json, text/event-stream",
        "Content-Type": "application/json",
      },
    });
  assert.equal(
    (await (await check(await call())).json()).result.tools.length,
    4
  );
  const branded = await login(false, { mcpOrigin: custom });
  const list = await (
    await check(await call(custom, branded.access_token))
  ).json();
  assert.equal(list.result.tools.length, 4);
  await check(await call(origin, branded.access_token), 401);
  await check(await call(custom, mcp.access_token), 401);
  await check(await call(custom, app.access_token), 401);
  const renewed = await (
    await check(
      await tokenReq({
        grant_type: "refresh_token",
        refresh_token: app.refresh_token,
        client_id: phone,
      })
    )
  ).json();
  const session = auth(renewed.access_token);
  const grants = await (await check(await req("/connections", session))).json();
  assert.equal(grants.length, 2);
  assert.equal(grants[0].host, "claude.ai");
  subject = "rider-b";
  await db
    .prepare("INSERT INTO identities VALUES(?,?,?)")
    .bind(issuer, subject, "second")
    .run();
  function native(overrides = {}, rider = "second") {
    const now = Math.floor(Date.now() / 1000);
    const body =
      encode({ alg: "RS256", kid: "one" }) +
      "." +
      encode({
        iss: issuer,
        sub: subject,
        sid: "sess_test",
        iat: now,
        nbf: now - 2,
        exp: now + 60,
        sts: "active",
        ...overrides,
      });
    const jwt =
      body +
      "." +
      sign("RSA-SHA256", Buffer.from(body), privateKey).toString("base64url");
    return {
      headers: { Authorization: "Clerk " + jwt, "X-Crank-Rider": rider },
    };
  }
  for (const bad of [
    { azp: "https://other.test" },
    { sts: "pending" },
    { iss: "other" },
    { aud: "mcp" },
    { exp: 1 },
    { sid: null },
  ])
    await check(await req("/state", native(bad)), 401);
  await check(await req("/state", native({}, "original")), 401);
  await check(await req("/mcp", native()), 401);
  await check(await req("/connections", native()));
  assert.equal(
    (await (await check(await req("/state", native()))).json()).rider,
    "second"
  );
  const second = await login(true);
  const otherSession = auth(second.access_token);
  assert.deepEqual(
    await (await check(await req("/connections", otherSession))).json(),
    []
  );
  await check(
    await req("/connections", {
      ...json({ id: grants[0].id }),
      headers: { ...otherSession.headers, "Content-Type": "application/json" },
    }),
    404
  );
  await check(await call());
  await db.prepare("DELETE FROM identities WHERE rider=?").bind("second").run();
  await check(await req("/state", otherSession), 401);
  await check(
    await req("/connections", {
      ...json({ id: grants[0].id }),
      headers: { ...session.headers, "Content-Type": "application/json" },
    })
  );
  // Both grants are independently revocable from the existing mobile app.
  const remaining = await (
    await check(await req("/connections", session))
  ).json();
  assert.equal(remaining.length, 1);
  assert.notEqual(remaining[0].id, grants[0].id);
  const statuses = [
    (await call()).status,
    (await call(custom, branded.access_token)).status,
  ];
  assert.deepEqual(statuses.sort(), [200, 401]);
  await check(
    await req("/connections", {
      ...json({ id: remaining[0].id }),
      headers: { ...session.headers, "Content-Type": "application/json" },
    })
  );
  await check(await call(), 401);
  await check(await call(custom, branded.access_token), 401);
  await check(await req("/state", session));
  await check(
    await tokenReq({ token: renewed.refresh_token, client_id: phone })
  );
  await check(await req("/state", session), 401);
  await db.prepare("DELETE FROM identities WHERE rider='original'").run();
  const link = (setup, sub) =>
    req("/native-session", { ...json({ setup }), ...native({ sub }) });
  await check(await link(undefined, "guest"), 403);
  const proof = (await (await check(await setupPhone("old-phone"))).json())
    .setup;
  await check(await link("wrong", "guest"), 409);
  assert.equal(
    (await (await check(await link(proof, "owner"))).json()).rider,
    "original"
  );
  await check(await link(proof, "guest"), 409);
  await check(await req("/state", native({ sub: "owner" }, "original")));
});
