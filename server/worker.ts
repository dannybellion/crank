import iconPng from "./icons/favicon.png.bin";
import iconIco from "./icons/favicon.ico.bin";
import { createRemoteJWKSet, jwtVerify } from "jose";
import {
  OAuthAuthorizationServer,
  OAuthResourceServer,
  authorizationErrorRedirect,
  type OAuthHelpers,
  type AuthRequest,
  type ConsentDescription,
} from "@cloudflare/workers-oauth-provider";
import * as oidc from "oauth4webapi";
import { json, legacy, serve, type Env } from "./index.ts";
import * as wahoo from "./wahoo.ts";

type Bindings = Env & {
  PUBLIC_ORIGIN: string;
  MCP_ORIGIN?: string;
  OAUTH_KV: KVNamespace;
  OIDC_ISSUER: string;
  OIDC_CLIENT_ID: string;
  OIDC_CLIENT_SECRET: string;
  CLERK_NATIVE?: string;
  OPEN_REGISTRATION?: string;
};
const callback = "com.crank.training:/oauth";
const phoneKey = "crank:mobile-client";
const redirect = (headers: Headers, location: string) => {
  headers.set("Location", location);
  headers.set("Cache-Control", "no-store");
  headers.set("Referrer-Policy", "no-referrer");
  return new Response(null, { status: 303, headers });
};
const escape = (value: string) =>
  value.replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
function page(
  title: string,
  body: string,
  headers = new Headers(),
  status = 200
) {
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Referrer-Policy", "same-origin");
  headers.set("Cache-Control", "no-store");
  headers.set(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"
  );
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <link rel="icon" type="image/png" href="/favicon.png">
 <title>${title} · Crank</title><style>
 *{box-sizing:border-box}body{margin:0;background:#15181d;color:#f1f3f6;font:16px/1.55 system-ui,sans-serif}
 main{max-width:480px;margin:auto;padding:clamp(36px,12vh,128px) 26px 48px}
 header{font:bold italic 22px system-ui;letter-spacing:-1px;margin-bottom:54px}svg{vertical-align:-3px}
 h1{font-size:32px;letter-spacing:-1.2px;line-height:1.15;margin:0 0 20px}p{color:#d3d8e0}
 aside{background:#1e2229;padding:18px;border-radius:14px;overflow-wrap:anywhere}small{color:#a6afbd;display:block}strong{display:block;margin:4px 0}
 button{font:600 16px system-ui;color:#112440;border:0;border-radius:12px;cursor:pointer;width:100%;padding:16px;background:#a2c4ff;margin-top:18px}
 button+button{color:#d3d8e0;background:transparent;margin-top:4px}
 </style><main><header><svg width="34" height="24" viewBox="0 0 45 33"><path fill="#9bbfff" d="M44 3H20Q14 3 11 8L3 22Q-1 30 8 30H31L36 22H14L20 11H39Z M23 14H36L33 19H20Z"/></svg> CRANK</header><h1>${title}</h1>${body}</main></html>`,
    { headers, status }
  );
}
function consent(
  details: ConsentDescription,
  mobile: boolean,
  handle: string,
  headers: Headers,
  linking = false
) {
  const explanation = linking
    ? "The account you choose will own your existing rides and workouts. If this is your first visit, choose Sign up on the next screen."
    : mobile
    ? "Sync your library, calendar, FTP and ride history on this device."
    : "This app can read your FTP, workouts and ride history, including heart rate, and edit your workouts and calendar. You can revoke access in Crank Settings.";
  const client = mobile
    ? ""
    : `<aside><small>Application</small><strong>${escape(
        details.clientName
      )}</strong>
 <small>${
   details.clientDomain
     ? "Published by " + escape(details.clientDomain)
     : "The application name is unverified."
 }</small>
 <small>Return address</small><strong>${escape(details.redirectHost)}</strong>
 ${
   details.redirectIsLoopback
     ? "<small>Only continue if you started this request on this computer.</small>"
     : ""
 }</aside>`;
  return page(
    linking
      ? "Link your rides"
      : mobile
      ? "Sign in to Crank"
      : "Connect your training account",
    `${client}<p>${explanation}</p>
 <form method="post" action="/authorize"><input type="hidden" name="handle" value="${escape(
   handle
 )}">
 <button name="decision" value="approve">${
   mobile ? "Continue to sign in" : "Allow access and sign in"
 }</button>
 <button name="decision" value="deny">Cancel</button></form>`,
    headers
  );
}
async function provider(e: Bindings) {
  const issuer = new URL(e.OIDC_ISSUER);
  if (
    issuer.protocol !== "https:" ||
    !e.OIDC_CLIENT_SECRET ||
    !e.OIDC_CLIENT_ID
  )
    throw Error();
  const as = await oidc.processDiscoveryResponse(
    issuer,
    await oidc.discoveryRequest(issuer)
  );
  return { as, client: { client_id: e.OIDC_CLIENT_ID } };
}
async function riderFor(e: Bindings, issuer: string, sub: string) {
  const find = () =>
    e.DB.prepare("SELECT rider FROM identities WHERE issuer=? AND subject=?")
      .bind(issuer, sub)
      .first<string>("rider");
  const existing = await find();
  if (existing || e.OPEN_REGISTRATION !== "true") return existing;
  await e.DB.prepare("INSERT OR IGNORE INTO identities VALUES(?,?,?)")
    .bind(issuer, sub, crypto.randomUUID())
    .run();
  return find();
}
// Removing a mapping must stop access even while a client has a cached grant.
async function isActive(e: Bindings, rider: string) {
  return !!(await e.DB.prepare(
    "SELECT 1 FROM identities WHERE rider=? AND issuer=?"
  )
    .bind(rider, e.OIDC_ISSUER)
    .first());
}
async function mobileClient(e: Bindings, api: OAuthHelpers) {
  const existing = await e.OAUTH_KV.get(phoneKey);
  if (existing) return existing;
  const info = await api.createClient({
    clientName: "Crank",
    redirectUris: [callback],
    tokenEndpointAuthMethod: "none",
  });
  await e.OAUTH_KV.put(phoneKey, info.clientId);
  return info.clientId;
}
// A custom MCP domain shares the existing sign-in service. Keep grants scoped
// to their exact resource so installed clients can migrate independently.
function mcpResources(e: Bindings) {
  const urls = [e.PUBLIC_ORIGIN + "/mcp"];
  if (e.MCP_ORIGIN && e.MCP_ORIGIN !== e.PUBLIC_ORIGIN)
    urls.push(e.MCP_ORIGIN + "/mcp");
  return urls;
}
async function allowed(e: Bindings, r: AuthRequest) {
  if (!r.codeChallenge || r.codeChallengeMethod !== "S256") return false;
  const mobile = r.resource === e.PUBLIC_ORIGIN + "/app";
  if (mobile)
    return (
      r.clientId === (await e.OAUTH_KV.get(phoneKey)) &&
      r.redirectUri === callback
    );
  return (
    typeof r.resource === "string" &&
    mcpResources(e).includes(r.resource) &&
    /^https?:/.test(r.redirectUri) &&
    !r.scope.includes("account")
  );
}
// Only a phone that already has the private credential can link the imported rider.
// The browser gets a two-minute ticket, never the old account credential.
async function beginOwnerSetup(e: Bindings) {
  const setup = oidc.generateRandomState();
  const issued = await e.DB.prepare(
    "INSERT INTO owner_setup (id,ticket,expires) SELECT 1,?,unixepoch()+120 WHERE NOT EXISTS(SELECT 1 FROM identities WHERE rider='original') AND EXISTS(SELECT 1 FROM plans WHERE rider='original') ON CONFLICT(id) DO UPDATE SET ticket=excluded.ticket,consent=NULL,expires=excluded.expires"
  )
    .bind(await oidc.calculatePKCECodeChallenge(setup))
    .run();
  return issued.meta.changes ? setup : undefined;
}
async function authorize(req: Request, e: Bindings, api: OAuthHelpers) {
  if (req.method === "GET") {
    const request = await api.parseAuthRequest(req);
    if (!(await allowed(e, request)))
      return page(
        "Unable to connect",
        "<p>Check the client, redirect address and PKCE settings.</p>",
        undefined,
        400
      );
    const details = await api.describeConsent(request);
    const { handle, headers } = await api.beginConsent(request);
    const setup = new URL(req.url).searchParams.get("setup");
    if (setup) {
      if (request.resource !== e.PUBLIC_ORIGIN + "/app") return json({}, 403);
      const claimed = await e.DB.prepare(
        "UPDATE owner_setup SET ticket=NULL,consent=?,expires=unixepoch()+600 WHERE ticket=? AND expires>unixepoch()"
      )
        .bind(
          await oidc.calculatePKCECodeChallenge(handle),
          await oidc.calculatePKCECodeChallenge(setup)
        )
        .run();
      if (!claimed.meta.changes)
        return page(
          "Link expired",
          "<p>Return to Crank Settings on your signed-in phone and tap Sign in again.</p>",
          headers,
          403
        );
    }
    return consent(
      details,
      request.resource === e.PUBLIC_ORIGIN + "/app",
      handle,
      headers,
      Boolean(setup)
    );
  }
  if (req.method !== "POST" || req.headers.get("Origin") !== e.PUBLIC_ORIGIN)
    return json({}, 403);
  const form = await req.formData();
  const handle = String(form.get("handle"));
  if (form.get("decision") !== "approve") {
    const denied = await api.denyConsent(req, handle);
    return redirect(denied.headers, denied.redirectTo);
  }
  const approved = await api.approveConsent(req, handle);
  const { client, as } = await provider(e);
  const verifier = oidc.generateRandomCodeVerifier();
  const nonce = oidc.generateRandomNonce();
  const { state, headers } = await api.beginUpstream(approved.request, {
    headers: approved.headers,
    data: {
      verifier,
      nonce,
      consent: await oidc.calculatePKCECodeChallenge(handle),
    },
  });
  const dest = new URL(as.authorization_endpoint!);
  if (dest.protocol !== "https:") throw Error();
  dest.search = new URLSearchParams({
    client_id: client.client_id,
    scope: "openid",
    response_type: "code",
    state,
    nonce,
    redirect_uri: e.PUBLIC_ORIGIN + "/callback",
    code_challenge_method: "S256",
    code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
  }).toString();
  return redirect(headers, dest.href);
}
async function complete(req: Request, e: Bindings, api: OAuthHelpers) {
  const { request, data, headers } = await api.finishUpstream<{
    verifier: string;
    nonce: string;
    consent: string;
  }>(req);
  if (!(await allowed(e, request))) return json({}, 403);
  const url = new URL(req.url);
  if (url.searchParams.has("error"))
    return redirect(
      headers,
      authorizationErrorRedirect(request, "access_denied")
    );
  const { as, client } = await provider(e);
  const params = oidc.validateAuthResponse(
    as,
    client,
    url,
    url.searchParams.get("state")!
  );
  const response = await oidc.authorizationCodeGrantRequest(
    as,
    client,
    oidc.ClientSecretBasic(e.OIDC_CLIENT_SECRET),
    params,
    e.PUBLIC_ORIGIN + "/callback",
    data.verifier
  );
  const tokens = await oidc.processAuthorizationCodeResponse(
    as,
    client,
    response,
    { expectedNonce: data.nonce, requireIdToken: true }
  );
  await oidc.validateApplicationLevelSignature(as, response);
  const claims = oidc.getValidatedIdTokenClaims(tokens)!;
  if (request.resource === e.PUBLIC_ORIGIN + "/app") {
    await e.DB.batch([
      e.DB.prepare(
        "INSERT OR IGNORE INTO identities (issuer,subject,rider) SELECT ?,?,'original' FROM owner_setup WHERE consent=? AND expires>unixepoch()"
      ).bind(claims.iss, claims.sub, data.consent),
      e.DB.prepare("DELETE FROM owner_setup WHERE consent=?").bind(
        data.consent
      ),
    ]);
  }
  const rider = await riderFor(e, claims.iss, claims.sub);
  if (!rider)
    return page(
      "Invitation required",
      "<p>This account hasn’t been invited to Crank yet. Close this window to return.</p>",
      headers,
      403
    );
  const mobile = request.resource === e.PUBLIC_ORIGIN + "/app";
  const { redirectTo } = await api.completeAuthorization({
    request,
    userId: rider,
    metadata: { host: new URL(request.redirectUri).hostname },
    props: { rider },
    scope: [
      mobile ? "account" : "training",
      ...(request.scope.includes("offline_access") ? ["offline_access"] : []),
    ],
    revokeExistingGrants: false,
  });
  return redirect(headers, redirectTo);
}
async function connections(
  req: Request,
  e: Bindings,
  api: OAuthHelpers,
  rider: string
) {
  const all = [];
  let cursor: string | undefined;
  do {
    const page = await api.listUserGrants(rider, { cursor });
    for (const g of page.items)
      if (
        typeof g.resource === "string" &&
        mcpResources(e).includes(g.resource)
      )
        all.push({ id: g.id, host: g.metadata.host, created: g.createdAt });
    cursor = page.cursor;
  } while (cursor);
  if (req.method === "GET") return json(all);
  if (req.method !== "POST") return json({}, 405);
  const { id } = await req.json<{ id: string }>();
  if (!all.some((g) => g.id === id)) return json({}, 404);
  await api.revokeGrant(id, rider);
  return json({ ok: true });
}
// Only enabled for a dedicated Clerk instance. Browser OAuth and MCP have
// separate audiences and never accept a Clerk session as an access token.
let keys: ReturnType<typeof createRemoteJWKSet> | undefined;
let keysIssuer = "";
async function nativeRequest(
  req: Request,
  e: Bindings,
  api: OAuthHelpers,
  path: string,
  token: string
) {
  const denied = () => json({ error: "Sign in again to sync." }, 401);
  if (e.CLERK_NATIVE !== "true" || !e.OIDC_ISSUER.startsWith("https://"))
    return denied();
  if (!keys || keysIssuer !== e.OIDC_ISSUER) {
    keys = createRemoteJWKSet(new URL("/.well-known/jwks.json", e.OIDC_ISSUER));
    keysIssuer = e.OIDC_ISSUER;
  }
  const verified = await jwtVerify(token, keys, {
    issuer: e.OIDC_ISSUER,
    algorithms: ["RS256"],
    requiredClaims: ["sub", "sid", "exp", "iat", "nbf"],
    clockTolerance: 5,
  }).catch(() => null);
  const claims = verified?.payload;
  if (
    !claims ||
    typeof claims.sub !== "string" ||
    !claims.sub ||
    typeof claims.sid !== "string" ||
    !claims.sid ||
    (claims.sts !== undefined && claims.sts !== "active") ||
    claims.azp ||
    claims.aud
  )
    return denied();
  const { sub } = claims;
  const login = path === "/native-session" && req.method === "POST";
  if (login) {
    const { setup } = await req.json<{ setup?: string }>();
    if (setup) {
      const proof = await oidc.calculatePKCECodeChallenge(setup);
      const [link] = await e.DB.batch([
        e.DB.prepare(
          "INSERT OR IGNORE INTO identities (issuer,subject,rider) SELECT ?,?,'original' FROM owner_setup WHERE ticket=? AND expires>unixepoch()"
        ).bind(e.OIDC_ISSUER, sub, proof),
        e.DB.prepare("DELETE FROM owner_setup WHERE ticket=?").bind(proof),
      ]);
      if (!link.meta.changes)
        return json(
          { error: "Could not link your rides. Please sign in again." },
          409
        );
    }
  }
  const rider = await riderFor(e, e.OIDC_ISSUER, sub);
  if (!rider)
    return json(
      {
        error:
          "This preview is invite only. Use the phone you paired with Crank first.",
      },
      403
    );
  if (login) return json({ rider });
  // Keep a rotating SDK session from uploading another rider's offline queue.
  if (req.headers.get("X-Crank-Rider") !== rider) return denied();
  if (path === "/connections") return connections(req, e, api, rider);
  return serve(req, e, rider);
}
async function route(req: Request, e: Bindings, ctx: ExecutionContext) {
  const url = new URL(req.url);
  const path = url.pathname;
  const origin = e.PUBLIC_ORIGIN;
  const mcpRoute =
    path === "/mcp" || path.startsWith("/.well-known/oauth-protected-resource");
  const icon =
    path === "/favicon.ico" ||
    path === "/favicon.png" ||
    path === "/apple-touch-icon.png";
  const primary = url.origin === origin;
  if (
    !origin ||
    url.protocol !== "https:" ||
    (!primary && ((!mcpRoute && !icon) || url.origin !== e.MCP_ORIGIN))
  )
    return json({ error: "Check the server address." }, 404);
  if (icon) {
    if (req.method !== "GET" && req.method !== "HEAD")
      return new Response(null, {
        status: 405,
        headers: { Allow: "GET, HEAD" },
      });
    const ico = path === "/favicon.ico";
    return new Response(
      req.method === "HEAD" ? null : ico ? iconIco : iconPng,
      {
        headers: {
          "Content-Type": ico ? "image/x-icon" : "image/png",
          "Cache-Control": "public, max-age=86400",
          "X-Content-Type-Options": "nosniff",
        },
      }
    );
  }
  const app = origin + "/app";
  const resources = mcpResources(e);
  const auth = new OAuthAuthorizationServer<Bindings>({
    issuer: origin,
    resources: [app, ...resources],
    defaultResource: resources[0],
    scopesSupported: ["account", "training", "offline_access"],
    allowPrivateUseRedirectUris: true,
    clientIdMetadataDocumentEnabled: true,
    clientRegistrationEndpoint: "/oauth/register",
    accessTokenTTL: 3600,
    refreshTokenTTL: 90 * 86400,
  });
  const api = auth.getOAuthApi(e);
  if (path === "/mobile-client" && req.method === "POST") {
    if (!e.APP || req.headers.get("Authorization") !== "Bearer " + e.APP)
      return json({}, 401);
    return json({
      clientId: await mobileClient(e, api),
      setup: await beginOwnerSetup(e),
    });
  }
  const previous = primary && legacy(req, e);
  if (previous) return previous;
  if (path === "/wahoo/webhook" && req.method === "POST") {
    const status = await wahoo.webhook(req, e);
    return json({}, status);
  }
  if (path === "/wahoo/callback") {
    const rider = await wahoo.finish(url, e);
    if (!rider)
      return page(
        "Wahoo isn’t connected",
        "<p>Return to Crank Settings and tap Connect Wahoo to try again.</p>",
        undefined,
        400
      );
    ctx.waitUntil(wahoo.sync({ ...e, rider }));
    return page(
      "Wahoo connected",
      "<p>Your rides from the past year are on their way. You can close this page and return to Crank.</p>"
    );
  }
  if (path === "/authorize") return authorize(req, e, api);
  if (path === "/callback") return complete(req, e, api);
  if (path === "/mobile-client" && req.method === "GET")
    return json({ clientId: await mobileClient(e, api) });
  if (mcpRoute) {
    const resource = new OAuthResourceServer<Bindings, { rider: string }>({
      resourceMetadata: {
        resource: url.origin + "/mcp",
        resource_name: "Crank",
        authorization_servers: [origin],
      },
      requiredScopes: ["training"],
      validateToken: (env) => (aud, token) =>
        auth.validateToken(aud, token, env),
      handler: {
        async fetch(request, env, context) {
          if (
            !context.auth.scope.includes("training") ||
            !(await isActive(env, context.props.rider))
          )
            return Promise.resolve(json({}, 403));
          return serve(request, env, context.props.rider);
        },
      },
    });
    return resource.fetch(req, e, ctx);
  }
  if (path.startsWith("/oauth/") || path.startsWith("/.well-known/"))
    return auth.fetch(req, e, ctx);
  const native = req.headers.get("Authorization")?.match(/^Clerk (.+)$/)?.[1];
  if (native) return nativeRequest(req, e, api, path, native);
  const token = req.headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
  const user = token && (await auth.validateToken(app, token, e));
  if (
    !user ||
    !user.scope.includes("account") ||
    !(await isActive(e, user.userId))
  )
    return json({ error: "Sign in to Crank to continue." }, 401);
  if (path === "/connections") return connections(req, e, api, user.userId);
  return serve(req, e, user.userId);
}
export default {
  async fetch(req: Request, e: Bindings, ctx: ExecutionContext) {
    try {
      return await route(req, e, ctx);
    } catch {
      return page(
        "Sign-in interrupted",
        "<p>Return to the app and try again. If the problem persists, check your Crank server settings.</p>",
        undefined,
        400
      );
    }
  },
  async scheduled(_: ScheduledController, e: Bindings) {
    await wahoo.syncAll(e);
  },
};
