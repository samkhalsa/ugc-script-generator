import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { aiErrorMessage, model } from "./ai.js";
import { breakDown, writeReference } from "./analyse.js";
import { scriptChecks } from "./checks.js";
import { draftScript } from "./draft.js";
import { toMarkdown } from "./markdown.js";
import { loadPlaybook } from "./playbook.js";
import { readVideo, slugFor, statsLine, UserError } from "./read.js";
import type { FormatBreakdown, ReferenceScript } from "./schema.js";

const HELP = `ugc-script: paste a video that worked, get a script your creators can film.

Usage
  npm run script -- <link or video file> [options]

Options
  -p, --playbook <file>   Your brand's playbook (default: playbook.json)
  -n, --note <text>       One note for this script ("aim it at nursing students")
  -o, --out <dir>         Where the output goes (default: out)
      --fresh             Read and analyse the video again instead of reusing the saved read
  -h, --help

Not set up, or don't want to be? The hosted version is at https://spreadsauce.com`;

const say = (s: string) => console.log(s);
const step = (s: string) => console.log(`\n→ ${s}`);

/** A step's saved JSON, or run it and save it. */
async function cached<T>(file: string, fresh: boolean, make: () => Promise<T>): Promise<T> {
  if (!fresh && existsSync(file)) return JSON.parse(await fs.readFile(file, "utf8")) as T;
  const made = await make();
  await fs.writeFile(file, JSON.stringify(made, null, 2));
  return made;
}

async function main() {
  try {
    process.loadEnvFile(".env");
  } catch {
    // No .env file: the keys can come from the shell.
  }
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      playbook: { type: "string", short: "p", default: "playbook.json" },
      note: { type: "string", short: "n" },
      out: { type: "string", short: "o", default: "out" },
      fresh: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const input = positionals[0]?.trim();
  if (values.help || !input) {
    say(HELP);
    process.exit(input || values.help ? 0 : 1);
  }
  if (!process.env.ANTHROPIC_API_KEY) throw new UserError("Set ANTHROPIC_API_KEY in .env first (copy .env.example to .env).");
  const playbook = await loadPlaybook(values.playbook);
  const dir = path.join(values.out, slugFor(input));
  await fs.mkdir(dir, { recursive: true });

  step("1/3 Reading the video");
  const { video, frames, cached: reused } = await readVideo(input, dir, { fresh: values.fresh, log: (s) => say(`  ${s}`) });
  say(`  ${reused ? "reused the saved read" : "done"}: ${frames.length} keyframes, ${video.transcript.length ? `transcript from ${video.transcript_source === "speech" ? "speech-to-text" : "the platform's captions"}` : "no transcript (frames only)"}${statsLine(video) ? `, ${statsLine(video)}` : ""}`);
  if (!video.transcript.length) say(`  tip: set DEEPGRAM_API_KEY and run with --fresh to get the spoken words when a video has no caption track`);

  step(`2/3 Breaking it down (${model()})`);
  // Two reads of the same video, side by side. The exact script failing is not the end: the
  // script is then written from the format and the raw transcript.
  const [breakdown, reference] = await Promise.all([
    cached<FormatBreakdown>(path.join(dir, "breakdown.json"), values.fresh, () => breakDown(video, frames)),
    cached<ReferenceScript | null>(path.join(dir, "reference.json"), values.fresh, () => writeReference(video, frames)).catch((e) => {
      const msg = aiErrorMessage(e);
      if (!msg) throw e;
      say(`  the word-for-word script didn't finish (${msg}), going on from the transcript`);
      return null;
    }),
  ]);
  say(`  format: ${breakdown.format_name}`);
  for (const w of breakdown.why_it_works) say(`    · ${w}`);

  step(`3/3 Writing it for ${playbook.brand}`);
  const { script, stock } = await draftScript({ playbook, video, breakdown, reference, note: values.note }, { onStock: () => say("  looking up stock clips") });
  const name = playbook.brand.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "script";
  const md = path.join(dir, `${name}.md`);
  await fs.writeFile(md, toMarkdown(script));
  await fs.writeFile(path.join(dir, `${name}.json`), JSON.stringify(script, null, 2));
  if (stock.wanted) say(stock.on ? `  stock clips: ${stock.found} of ${stock.wanted} found` : `  ${stock.wanted} stock clips described, no links (set PEXELS_API_KEY to get them)`);

  say("\nChecks");
  const checks = scriptChecks(script, playbook);
  for (const c of checks) say(`  ${c.ok ? "✓" : "✗"} ${c.label}${c.ok ? "" : `\n      ${c.detail}`}`);

  say(`\n${script.icon ? `${script.icon} ` : ""}${script.title} (${script.length})`);
  say(`Hook: ${script.hook}`);
  say(`\nScript: ${md}`);
  if (checks.some((c) => !c.ok)) say("Fix the ✗ lines by hand before a creator films it, or run again with a --note.");
}

main().catch((e) => {
  const msg = e instanceof UserError ? e.message : aiErrorMessage(e);
  if (msg) console.error(`\n${msg}`);
  else console.error(e);
  process.exit(1);
});
