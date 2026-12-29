import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildChildEnv, buildSearchArgv, DEFAULT_COMMAND, resolveWebRouterConfig, runWebRouterSearch } from "../src/client.js";

const FAKE = fileURLToPath(new URL("./fixtures/fake-webrouter.mjs", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "openclaw-webrouter-test-"));
after(() => rmSync(dir, { recursive: true, force: true }));

function configWith(webSearch) {
  return {
    plugins: { entries: { webrouter: { config: { webSearch } } } },
    tools: { web: { search: { cacheTtlMinutes: 0 } } },
  };
}

test("defaults to the keyless uvx command", () => {
  assert.deepEqual(resolveWebRouterConfig({}).command, DEFAULT_COMMAND);
  assert.deepEqual(resolveWebRouterConfig({}).forwardEnv, []);
});

test("argv ends options before the query", () => {
  const argv = buildSearchArgv(["webrouter"], { query: "--version", count: 3, timeoutSeconds: 20, backend: "exa", recency: "week" });
  assert.deepEqual(argv.slice(-2), ["--", "--version"]);
  assert.ok(argv.includes("--no-data-apis"));
  assert.deepEqual(argv.slice(argv.indexOf("-p"), argv.indexOf("-p") + 2), ["-p", "exa"]);
});

test("child env drops provider keys unless forwarded", () => {
  const source = { PATH: "/bin", HOME: "/h", TAVILY_API_KEY: "tvly-x", EXA_API_KEY: "exa-y", OPENAI_API_KEY: "sk-z" };
  assert.deepEqual(buildChildEnv(source, []), { PATH: "/bin", HOME: "/h" });
  assert.deepEqual(buildChildEnv(source, ["TAVILY_API_KEY"]), { PATH: "/bin", HOME: "/h", TAVILY_API_KEY: "tvly-x" });
});

test("invalid forwardEnv names are ignored", () => {
  const settings = resolveWebRouterConfig(configWith({ forwardEnv: ["OK_KEY", "BAD-NAME", 3] }));
  assert.deepEqual(settings.forwardEnv, ["OK_KEY"]);
});

test("runs the command and maps results to OpenClaw's payload", async () => {
  const record = join(dir, "run.json");
  const payload = await runWebRouterSearch({
    config: configWith({ command: [process.execPath, FAKE], forwardEnv: ["FAKE_WEBROUTER_RECORD"] }),
    query: "rust async runtimes",
    count: 5,
    env: { PATH: process.env.PATH, FAKE_WEBROUTER_RECORD: record, TAVILY_API_KEY: "tvly-secret" },
  });
  assert.equal(payload.provider, "webrouter");
  assert.equal(payload.backend, "fake-backend");
  assert.equal(payload.count, 2);
  assert.equal(payload.results[0].url, "https://example.com/a");
  assert.match(payload.results[0].title, /Result A/);
  assert.match(payload.results[0].snippet, /About A/);
  assert.equal(payload.results[0].published, "2026-12-01");
  assert.match(payload.results[1].snippet, /Body B/);
  assert.ok(payload.externalContent);

  const seen = JSON.parse(readFileSync(record, "utf8"));
  assert.deepEqual(seen.argv.slice(-2), ["--", "rust async runtimes"]);
  assert.equal(seen.env.TAVILY_API_KEY, undefined, "unlisted key must not reach WebRouter");
});

test("keeps OpenClaw's own environment from WebRouter unless forwarded", async (t) => {
  const record = join(dir, "host-env.json");
  const hostEnv = { FAKE_WEBROUTER_RECORD: record, TAVILY_API_KEY: "tvly-dummy", EXA_API_KEY: "exa-dummy" };
  const before = Object.fromEntries(Object.keys(hostEnv).map((name) => [name, process.env[name]]));
  t.after(() => {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  Object.assign(process.env, hostEnv);

  await runWebRouterSearch({
    config: configWith({ command: [process.execPath, FAKE], forwardEnv: ["FAKE_WEBROUTER_RECORD", "EXA_API_KEY"] }),
    query: "q",
  });

  const seen = JSON.parse(readFileSync(record, "utf8")).env;
  assert.equal(seen.TAVILY_API_KEY, undefined, "unlisted key must not reach WebRouter");
  assert.equal(seen.EXA_API_KEY, "exa-dummy");
  assert.equal(seen.PATH, process.env.PATH);
});

test("surfaces WebRouter's JSON error", async () => {
  await assert.rejects(
    runWebRouterSearch({
      config: configWith({ command: [process.execPath, FAKE], forwardEnv: ["FAKE_WEBROUTER_FAIL"] }),
      query: "anything",
      env: { PATH: process.env.PATH, FAKE_WEBROUTER_FAIL: "1" },
    }),
    /exit 1\): NoProviderError: nothing could serve it/,
  );
});

test("honours an aborted signal before running", async () => {
  const controller = new AbortController();
  controller.abort(new Error("stopped"));
  await assert.rejects(
    runWebRouterSearch({ config: configWith({ command: [process.execPath, FAKE] }), query: "x", signal: controller.signal }),
    /stopped/,
  );
});

test("drops option values that could read as flags", async () => {
  const record = join(dir, "flags.json");
  await runWebRouterSearch({
    config: configWith({ command: [process.execPath, FAKE], forwardEnv: ["FAKE_WEBROUTER_RECORD"], provider: "--raw" }),
    query: "q",
    country: "--pretty",
    locale: "en",
    env: { PATH: process.env.PATH, FAKE_WEBROUTER_RECORD: record },
  });
  const { argv } = JSON.parse(readFileSync(record, "utf8"));
  assert.ok(!argv.includes("--pretty") && !argv.includes("-p") && !argv.includes("--raw"));
  assert.deepEqual(argv.slice(argv.indexOf("--locale"), argv.indexOf("--locale") + 2), ["--locale", "en"]);
});

test("runs outside the host's working directory", async () => {
  let seen;
  await runWebRouterSearch({
    config: configWith({ command: ["webrouter"] }),
    query: "q",
    runCommand: async (opts) => {
      seen = opts;
      return { code: 0, stdout: '{"results": []}', stderr: "" };
    },
  });
  assert.equal(seen.cwd, tmpdir());
});

test("explains a missing uv", async () => {
  await assert.rejects(
    runWebRouterSearch({
      config: configWith({}),
      query: "q",
      runCommand: async () => ({ code: 1, stdout: "", stderr: "spawn uvx ENOENT" }),
    }),
    /Install uv/,
  );
});
