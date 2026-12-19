import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import assert from "node:assert/strict";
const base = process.env.CRANK_ORIGIN;
if (
  !base ||
  new URL(base).protocol !== "https:" ||
  new URL(base).origin !== base
)
  throw Error("Set CRANK_ORIGIN to your HTTPS test origin");
const headers = (k) => {
  const token = process.env["CRANK_" + k.toUpperCase() + "_TOKEN"];
  if (!token) throw Error("Missing test access token for " + k);
  return { Authorization: "Bearer " + token };
};
const c = new Client({ name: "crank-check", version: "1" });
await c.connect(
  new StreamableHTTPClientTransport(new URL(base + "/mcp"), {
    requestInit: { headers: headers("mcp") },
  })
);
const { tools } = await c.listTools();
assert.equal(tools.length, 4);
const state = await (
  await fetch(base + "/state", { headers: headers("app") })
).json();
const {
  structuredContent: { workouts },
} = await c.callTool({ name: "find_workouts", arguments: {} });
assert.equal(workouts.length, state.plan.workouts.length);
const {
  structuredContent: { version },
} = await c.callTool({ name: "get_training", arguments: {} });
assert.equal(version, state.version);
for (const [name, data] of [
  ["save_workout", { name: "Test", steps: [{ seconds: 90, ftp: 80 }] }],
  [
    "plan_training",
    {
      changes: [{ action: "schedule", date: "2027-03-05", workout: "steady" }],
    },
  ],
]) {
  const r = await c.callTool({
    name,
    arguments: { ...data, version, preview: true },
  });
  assert.equal(r.structuredContent.preview, true);
}
assert.equal((await fetch(base + "/state")).status, 401);
await c.close();
console.log("Live calendar, four MCP tools, client auth and previews OK");
