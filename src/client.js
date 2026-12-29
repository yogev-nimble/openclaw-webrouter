import { tmpdir } from "node:os";
import { runPluginCommandWithTimeout } from "openclaw/plugin-sdk/run-command";
import {
  DEFAULT_SEARCH_COUNT,
  externalContentStamp,
  readCachedSearchPayload,
  resolveProviderWebSearchPluginConfig,
  resolveSearchCacheTtlMs,
  resolveSearchCount,
  resolveSiteName,
  resolveTimeoutSeconds,
  wrapWebContent,
  writeCachedSearchPayload,
} from "openclaw/plugin-sdk/provider-web-search";

export const PLUGIN_ID = "webrouter";
export const DEFAULT_COMMAND = ["uvx", "--from", "webrouter>=0.17,<1", "webrouter"];
export const DEFAULT_TIMEOUT_SECONDS = 30;
// Extra time for the first `uvx` run, which installs WebRouter before searching.
const STARTUP_GRACE_SECONDS = 60;
const MAX_SNIPPET_CHARS = 600;
const RECENCY = new Set(["day", "week", "month", "year"]);
// Variables the child needs to find and run the command. Provider keys are not
// passed unless the operator lists them in `forwardEnv`.
const BASE_ENV_KEYS = [
  "PATH",
  "HOME",
  "USERPROFILE",
  "SYSTEMROOT",
  "TMPDIR",
  "TEMP",
  "TMP",
  "LANG",
  "LC_ALL",
  "XDG_CACHE_HOME",
  "XDG_DATA_HOME",
  "UV_CACHE_DIR",
  "UV_TOOL_DIR",
  "UV_PYTHON_INSTALL_DIR",
  "SSL_CERT_FILE",
  "REQUESTS_CA_BUNDLE",
  "HTTPS_PROXY",
  "HTTP_PROXY",
  "NO_PROXY",
];
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
// Option values reach the CLI as separate argv entries; refuse anything that could read as a flag.
const OPTION_VALUE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;

function optionValue(value) {
  return typeof value === "string" && OPTION_VALUE.test(value.trim()) ? value.trim() : undefined;
}

export function resolveWebRouterConfig(config) {
  const raw = resolveProviderWebSearchPluginConfig(config, PLUGIN_ID) ?? {};
  const command =
    Array.isArray(raw.command) && raw.command.length > 0 && raw.command.every((part) => typeof part === "string" && part)
      ? [...raw.command]
      : DEFAULT_COMMAND;
  const backend = optionValue(raw.provider);
  const forwardEnv = Array.isArray(raw.forwardEnv)
    ? raw.forwardEnv.filter((name) => typeof name === "string" && ENV_NAME.test(name))
    : [];
  const timeoutSeconds = typeof raw.timeoutSeconds === "number" ? raw.timeoutSeconds : undefined;
  return { command, backend, forwardEnv, timeoutSeconds };
}

export function buildChildEnv(sourceEnv, forwardEnv) {
  const env = {};
  for (const name of [...BASE_ENV_KEYS, ...forwardEnv]) {
    const value = sourceEnv[name];
    if (typeof value === "string" && value) env[name] = value;
  }
  return env;
}

export function buildSearchArgv(command, params) {
  const argv = [...command, "search", "--no-data-apis", "-n", String(params.count), "--timeout", String(params.timeoutSeconds)];
  if (params.backend) argv.push("-p", params.backend);
  if (params.country) argv.push("--country", params.country);
  if (params.locale) argv.push("--locale", params.locale);
  if (params.recency) argv.push("--recency", params.recency);
  // `--` ends option parsing, so a query that starts with "-" stays a query.
  argv.push("--", params.query);
  return argv;
}

function readError(stderr) {
  const text = (stderr ?? "").trim();
  const lastLine = text.split("\n").filter(Boolean).at(-1) ?? "";
  try {
    const parsed = JSON.parse(lastLine);
    if (parsed?.error?.message) return `${parsed.error.type ?? "error"}: ${parsed.error.message}`;
  } catch {
    // Not WebRouter's JSON error line; fall through to the raw text.
  }
  return text.slice(-500) || "no output";
}

function failureMessage(result, command) {
  const detail = readError(result.stderr);
  if (/ENOENT|not found|No such file/i.test(detail)) {
    return `WebRouter could not start \`${command[0]}\`. Install uv (https://docs.astral.sh/uv/) or set plugins.entries.webrouter.config.webSearch.command. (${detail})`;
  }
  return `WebRouter search failed (exit ${result.code}): ${detail}`;
}

function snippetOf(result) {
  const text = typeof result.description === "string" && result.description ? result.description : result.content;
  if (typeof text !== "string" || !text) return "";
  return text.length > MAX_SNIPPET_CHARS ? `${text.slice(0, MAX_SNIPPET_CHARS)}…` : text;
}

export async function runWebRouterSearch(params) {
  const settings = resolveWebRouterConfig(params.config);
  const count = resolveSearchCount(params.count, DEFAULT_SEARCH_COUNT);
  const timeoutSeconds = resolveTimeoutSeconds(params.timeoutSeconds ?? settings.timeoutSeconds, DEFAULT_TIMEOUT_SECONDS);
  const recency = RECENCY.has(params.recency) ? params.recency : undefined;
  const country = optionValue(params.country);
  const locale = optionValue(params.locale);
  const cacheTtlMs = resolveSearchCacheTtlMs(params.config?.tools?.web?.search);
  const cacheKey = JSON.stringify({
    provider: PLUGIN_ID,
    query: params.query,
    count,
    backend: settings.backend ?? "",
    command: settings.command,
    forwardEnv: settings.forwardEnv,
    country: country ?? "",
    locale: locale ?? "",
    recency: recency ?? "",
  });
  const cached = readCachedSearchPayload(cacheKey, cacheTtlMs);
  if (cached) return cached;

  params.signal?.throwIfAborted();
  const argv = buildSearchArgv(settings.command, {
    query: params.query,
    count,
    timeoutSeconds,
    backend: settings.backend,
    country,
    locale,
    recency,
  });
  const startedAt = Date.now();
  const run = params.runCommand ?? runPluginCommandWithTimeout;
  const result = await run({
    argv,
    timeoutMs: (timeoutSeconds + STARTUP_GRACE_SECONDS) * 1000,
    // Run outside OpenClaw's working directory so no project file there is picked up.
    cwd: tmpdir(),
    // OpenClaw merges `env` over its own environment; an undefined value removes the variable.
    env: {
      ...Object.fromEntries(Object.keys(process.env).map((name) => [name, undefined])),
      ...buildChildEnv(params.env ?? process.env, settings.forwardEnv),
    },
  });
  params.signal?.throwIfAborted();
  if (result.code !== 0) {
    throw new Error(failureMessage(result, settings.command));
  }
  let response;
  try {
    response = JSON.parse(result.stdout);
  } catch {
    throw new Error("WebRouter search returned output that is not JSON.");
  }
  const rows = Array.isArray(response?.results) ? response.results : [];
  const results = rows
    .filter((row) => row && typeof row.url === "string" && row.url)
    .slice(0, count)
    .map((row) => {
      const snippet = snippetOf(row);
      return {
        title: wrapWebContent(typeof row.title === "string" ? row.title : row.url, "web_search"),
        url: row.url,
        snippet: snippet ? wrapWebContent(snippet, "web_search") : "",
        siteName: resolveSiteName(row.url) || undefined,
        ...(typeof row.published_date === "string" && row.published_date ? { published: row.published_date } : {}),
      };
    });
  const payload = {
    query: params.query,
    provider: PLUGIN_ID,
    ...(typeof response?.provider === "string" ? { backend: response.provider } : {}),
    count: results.length,
    tookMs: Date.now() - startedAt,
    externalContent: externalContentStamp(PLUGIN_ID),
    results,
  };
  writeCachedSearchPayload(cacheKey, payload, cacheTtlMs);
  return payload;
}
