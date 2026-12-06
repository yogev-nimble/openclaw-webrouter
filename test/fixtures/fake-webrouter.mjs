// Stands in for the WebRouter CLI: records its argv and environment, then
// prints a search response shaped like `webrouter search` output.
import { writeFileSync } from "node:fs";

const record = process.env.FAKE_WEBROUTER_RECORD;
if (record) {
  writeFileSync(record, JSON.stringify({ argv: process.argv.slice(2), env: process.env }));
}
if (process.env.FAKE_WEBROUTER_FAIL) {
  process.stderr.write('{"error": {"type": "NoProviderError", "message": "nothing could serve it"}}\n');
  process.exit(1);
}
process.stdout.write(
  JSON.stringify({
    provider: "fake-backend",
    query: process.argv.at(-1),
    results: [
      { url: "https://example.com/a", title: "Result A", description: "About A", content: "Body A", published_date: "2026-12-01" },
      { url: "https://example.org/b", title: "Result B", description: null, content: "Body B" },
      { title: "No URL, dropped" },
    ],
    cost_usd: 0,
    cost_source: "keyless",
  }),
);
