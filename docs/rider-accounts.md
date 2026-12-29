# Running a Crank server

The app and MCP client share a rider identity. Training data stays within that rider's account. The issuer and subject of a verified OpenID Connect ID token identify the rider. Email, display name, request parameters and signup order cannot claim an account.

## New installation

1. Use Node 24. Run `npm ci` in `server`. Copy `wrangler.jsonc` to `wrangler.local.jsonc`. Set a unique Worker name and fill in the bindings for a dedicated D1 database, private R2 bucket and KV namespace. Choose an HTTPS Worker origin with no trailing slash or path. Set `PUBLIC_ORIGIN` to that origin.
2. Register a confidential web application at an OpenID Connect provider. Allow the exact callback `https://YOUR-HOST/callback`. The provider must support OIDC discovery, the authorization code flow with S256 PKCE, the openid scope, client_secret_basic and signed ID tokens with public keys available via JWKS. Set `OIDC_ISSUER` to the exact issuer including any trailing slash and `OIDC_CLIENT_ID` to the web client ID. Set login methods such as social sign-in or email in the provider.
3. Apply the schema and add the OIDC client secret using a private prompt. Never put it in the mobile app. Use the local config for every operation.

```sh
npx wrangler d1 execute DB --remote --config wrangler.local.jsonc --file schema.sql
npx wrangler secret put OIDC_CLIENT_SECRET --config wrangler.local.jsonc
npm run deploy -- --config wrangler.local.jsonc
```

4. Registration is closed by default. In the private D1 console, invite each rider by inserting the provider's exact issuer and the subject for this web client. Use a fresh UUID as the rider ID. Example with fictitious values follows.

```sql
INSERT INTO identities (issuer, subject, rider)
VALUES ('https://login.example', 'provider-subject', '6690cc32-2b82-4f68-b879-d9f21cbd35e8');
```

5. Copy `mobile/deployment.ts` to the ignored `mobile/deployment.local.ts` and set `origin` there to the same public origin, leave `migrateLegacy` false and rebuild. The phone uses a public client with PKCE and the callback `com.crank.training:/oauth`. A fork distributing a separate app should change the private scheme consistently in the Worker, client, Android manifest placeholder, iOS URL types and integration test. Use a unique app ID, bundle ID and release signing identity.
6. Sign in on the phone. Check the rider ID in Settings, save FTP, schedule a practice session and verify that it survives an offline restart. Connect an MCP client to `https://YOUR-HOST/mcp`. Confirm the destination domain, authorize access and sign into the same provider account. Revoke it in Settings under Connected apps. Check that the phone still syncs and the client prompts for authorization again.

### Rides from Wahoo (optional)

Register an app at [developers.wahooligan.com](https://developers.wahooligan.com/applications) and wait for approval. Make it confidential, with the scopes `user_read`, `workouts_read` and `offline_data`, the redirect `https://YOUR-HOST/wahoo/callback` and the webhook `https://YOUR-HOST/wahoo/webhook`. Then add its details with private prompts, apply `schema.sql` again and deploy.

```sh
npx wrangler secret put WAHOO_CLIENT_ID --config wrangler.local.jsonc
npx wrangler secret put WAHOO_CLIENT_SECRET --config wrangler.local.jsonc
npx wrangler secret put WAHOO_WEBHOOK_TOKEN --config wrangler.local.jsonc
```

Riders then see **Wahoo** in Settings. Connecting brings in cycling workouts from the past year, and new ones arrive as they finish. Crank keeps power, cadence, heart rate and laps, but not positions. Rides use the rider’s FTP in Crank, not the one on the bike computer. Until those secrets are set, the app doesn't show the option.

For an open service, setting `OPEN_REGISTRATION` to the string `true` lets any identity accepted by the provider create a new rider. Before doing so, set usage limits, rate limits on registration, login and uploads, backup and retention policies, a privacy notice and a way for riders to request an export or deletion. Keep private beta registration closed during migration.

## Optional second address for MCP

To add a connector address without breaking an installed app, keep `PUBLIC_ORIGIN`, the provider callback and the app deployment settings unchanged. Set `MCP_ORIGIN` to the exact additional HTTPS origin with no path or trailing slash. Route that hostname to the same Worker and preserve the original request URL. If adding a custom domain in Wrangler, explicitly set `workers_dev` to `true` when the installed app still uses the original workers.dev address.

The second host exposes MCP, its discovery document and public app icons. Sign-in still uses `PUBLIC_ORIGIN`. Before announcing a new address, check that `/.well-known/oauth-protected-resource/mcp` identifies the correct resource and that unauthenticated requests to `/mcp` return 401. Add the new URL as a separate connector named **Crank**. Verify that you can find an existing workout. Each address requires its own authorization. Existing grants keep working at their original address and can be revoked separately from Settings.

### Using a Pages address

A Cloudflare Pages project can provide a separate `https://YOUR-PROJECT.pages.dev/mcp` address in the same account. The Pages function serves a public icon discovery page at the root. It forwards MCP, discovery and icon requests to the existing Worker through a service binding. It needs no secrets or storage bindings.

1. Create a direct upload Pages project in the same account as the Worker. Check the exact production hostname Cloudflare assigned.
2. In `server/pages`, copy `wrangler.example.jsonc` to `wrangler.jsonc`. Set `name` to the Pages project name and `services[0].service` to the deployed Crank Worker name. Leave the binding name as `CRANK`.
3. From `server/pages`, run `npx wrangler pages deploy --branch main` using the production branch of the Pages project. Only the `public` directory is uploaded.
4. In `server/wrangler.local.jsonc`, set `vars.MCP_ORIGIN` to the production Pages origin. Deploy the backend from `server` using the command in step 3 of New installation. The Worker rejects requests from preview addresses.
5. Run the discovery and sign-in checks above. The consent page opens on the original Worker address. Existing connectors keep their original URLs and may retain a saved display name.

After changing the Android launcher artwork, run `node icons/package.mjs` from `server` to rebuild the connector icon files. Commit both `.bin` files and redeploy the Worker.

## Clerk setup

Create an application dedicated to Crank. In that application's OAuth applications, register a confidential client for the Worker, require PKCE, request the openid scope and use the exact HTTPS callback from step 2. Use the issuer and client ID from this OAuth application. Keep the OAuth client secret in the Worker secret store. Keep the Clerk backend secret out of the phone app. Verify the issuer and its endpoints against the discovery document before deploying.

### Optional native sign-in on Android

Browser OAuth works without native configuration. For a dedicated Clerk instance, enable the Native API and register the Android application ID, release SHA-256 certificate and the SDK redirect (for this package, `clerk://com.crank.callback`). Use the same issuer and subjects as the browser client. Enable email codes for verification and sign-in, with password optional at sign-up. Set `google` or `apple` in the local deployment file only for providers configured for OAuth in Clerk. Google opens the provider's consent flow and returns to the SDK.

Set `CLERK_NATIVE` to the string `true` in the local Worker configuration. Put only the publishable key in the ignored `mobile/android/clerk.local.properties` under `publishableKey`. Rebuild the app. The SDK manages its session on the device. The Worker checks the signature and claims of short-lived native session tokens against the configured issuer, restricts them to the app routes and verifies rider identity on every request. MCP continues to require its own OAuth grant. Use a production Clerk instance before a public launch.

On first launch after updating a paired phone, choose **Create account**. Select **Already registered? Sign in** if the rider already registered with this instance. A Clerk dashboard login is separate from a rider login. **Maybe later** defers linking until you choose **Link account** in Settings.

## Upgrading the single-rider service

Rehearse on a copy with synthetic data. Wait for recordings to finish and upload. Pause writes and take a D1 export, R2 backup and snapshot of the previous deployment. Preserve the original app identity and signing key for in-place upgrades.

1. Point your private Worker config at the existing database, bucket and hostname. Add the OAuth namespace and provider settings. Apply `schema.sql`, then `migrations/import-single-rider.sql` using the same D1 command. The import copies data once, preserves the old tables and references existing files in place. Repeating it skips existing rows, so keep writes paused until cutover.
2. Keep registration closed. The phone with the old APP credential can link the imported rider exactly once. If you already have the verified owner's issuer and subject, you can instead map them to `original` using the invite SQL above. Keep the old APP and MCP secrets only during the transition. They can access only the original rider, with separate client permissions. New installations have neither secret.
3. Deploy the new Worker. Compare FTP, plan version, workout IDs, session snapshots, ride counts, and one file with the backup. New recordings use rider-specific paths.
4. Build the owner's private upgrade with `migrateLegacy: true` and the original origin. This imports the old local cache, trainer settings and pending recordings into the original rider only. Choose Create account on the upgrade screen. The old phone requests a one-use setup ticket that expires after two minutes. Native sign-in requests the ticket after identity verification and consumes it once with a verified Clerk session. Browser sign-in exchanges it for a consent session on the first browser visit. Complete browser login within ten minutes with the account that should own the imported data. If interrupted, return to the existing phone and start again. Confirm the phone and an MCP client see the same calendar. Verify a short practice ride before retiring the old APP and MCP secrets. Disable the migration flag in subsequent builds.
5. If checks fail before writes resume, restore the previous Worker with the old bindings and credentials. The old tables and file paths remain intact. After writes resume, pause uploads and reconcile new plans and files before rolling back. The old Worker cannot read the new tables.

## Session and data handling

The mobile app stores credentials in platform secure storage. Cached plans, devices and unsent rides use rider-specific local storage. Signing out removes the cached plan and local credentials and attempts token revocation. Browser sign-in cookies can persist. Pending rides remain on the device until the same rider signs back in. Clearing app data can delete unsent rides. The server strips local device settings before persisting recordings.

Removing an identity mapping blocks authenticated API calls for that rider. With open registration enabled, a later login can create a fresh rider. To suspend access completely, disable the identity at the provider, remove the mapping and retire any legacy credentials. Sign-out does not delete historical data.
