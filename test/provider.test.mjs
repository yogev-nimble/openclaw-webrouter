import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createWebRouterWebSearchProvider } from "../src/provider.js";

test("provider matches the manifest contract and needs no credential", () => {
  const manifest = JSON.parse(readFileSync(new URL("../openclaw.plugin.json", import.meta.url), "utf8"));
  const provider = createWebRouterWebSearchProvider();
  assert.deepEqual(manifest.contracts.webSearchProviders, [provider.id]);
  assert.equal(provider.requiresCredential, false);
  assert.deepEqual(provider.envVars, []);
  for (const field of ["hint", "placeholder", "signupUrl", "getCredentialValue", "setCredentialValue", "createTool"]) {
    assert.ok(provider[field] !== undefined, `${field} is required`);
  }
});

test("tool schema takes query and count plus WebRouter filters", () => {
  const tool = createWebRouterWebSearchProvider().createTool({ config: {}, searchConfig: {} });
  assert.deepEqual(Object.keys(tool.parameters.properties).sort(), ["count", "country", "locale", "query", "recency"]);
  assert.equal(tool.parameters.additionalProperties, false);
});

test("tool rejects a missing query", async () => {
  const tool = createWebRouterWebSearchProvider().createTool({ config: {}, searchConfig: {} });
  await assert.rejects(tool.execute({}), /query/);
});
