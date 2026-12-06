# WebRouter search for OpenClaw

An OpenClaw `web_search` provider backed by [WebRouter](https://github.com/Nimbleway/webrouter).
It works with no API key: WebRouter routes each search to a keyless backend.
See the [WebRouter documentation](https://docs.webrouter.net/) for how backends are chosen.

## Requirements

- OpenClaw 2026.12.3 or later
- [uv](https://docs.astral.sh/uv/) on `PATH` (the plugin runs `uvx --from "webrouter>=0.17,<1" webrouter`), or
  WebRouter installed some other way and set as `webSearch.command`

## Install

```bash
openclaw plugins install openclaw-webrouter
openclaw plugins enable webrouter
openclaw config set tools.web.search.provider webrouter
```

Try it:

```bash
openclaw infer web search --query "rust async runtimes" --limit 3
```

## Settings

All optional, under `plugins.entries.webrouter.config.webSearch`:

| Setting | Default | What it does |
| --- | --- | --- |
| `command` | `["uvx", "--from", "webrouter>=0.17,<1", "webrouter"]` | How to run the WebRouter CLI, e.g. `["webrouter"]` if it is installed. |
| `provider` | none (WebRouter picks) | Pin one backend, such as `exa` or `tavily`. |
| `forwardEnv` | `[]` | Environment variables passed to WebRouter, such as `["TAVILY_API_KEY"]`. |
| `timeoutSeconds` | `30` | Seconds WebRouter waits for a backend. |

## Keys

WebRouter runs as a child process with a minimal environment: `PATH`, `HOME`, locale,
temp, proxy and uv cache variables. Provider keys in OpenClaw's environment are **not**
passed on, so searches stay keyless and nothing is billed. To use a key you hold, list
its variable in `forwardEnv`; WebRouter then may route searches to that paid backend.

Results are wrapped as untrusted external content, like OpenClaw's other search providers.

## Development

```bash
npm install --no-save openclaw@2026.12.3
npm test
```

Cancelling a search stops OpenClaw from waiting, but the WebRouter process runs until its own timeout.

## About

Maintained by Yogev, one of the maintainers of [WebRouter](https://github.com/Nimbleway/webrouter).
Issues and pull requests are welcome here.

License: Apache-2.0
