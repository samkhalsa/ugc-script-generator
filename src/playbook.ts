import { promises as fs } from "node:fs";
import { z } from "zod";
import { UserError } from "./read.js";

// The playbook: what the writer has to know about your brand before it writes a line. One JSON
// file (see playbook.example.json). Only `brand` and `product` are required; everything else makes
// the script better. `rules` are the hard ones: the writer follows them and the checks enforce them.

const text = z.string().trim().default("");

export const Rules = z.object({
  /** May a creator say the brand's name out loud? never, only in list formats, or allowed. */
  spoken_name: z.enum(["never", "lists", "allowed"]).default("allowed"),
  /** Seconds the logo must be on screen: walkthroughs and reactions, then list formats. */
  logo_s_walkthrough: z.number().min(0).max(60).default(3),
  logo_s_list: z.number().min(0).max(60).default(2),
  /** Keep result claims the reference video makes ("keep a 4.0", "lost 10 lbs", "made $5k")? */
  keep_result_claims: z.boolean().default(false),
  /** A hashtag every caption carries, without the #. Empty = none. */
  hashtag: z.string().trim().transform((h) => h.replace(/^#/, "")).default(""),
  /** Features you no longer promote. Never mentioned. */
  discontinued: z.array(z.string().trim()).default([]),
});
export type Rules = z.infer<typeof Rules>;

export const Playbook = z.object({
  brand: z.string().trim().min(1, "say your brand's name"),
  product: z.string().trim().min(1, "describe the product: the script needs to know what it is"),
  core_features: text,
  outcomes: text,
  niche: text,
  audience: text,
  voice: text,
  banned_wording: text,
  every_script_rules: text,
  props: text,
  demo_walkthrough: text,
  /** The line at the bottom of every script: how a cut goes from filmed to posted. */
  posting: z.string().trim().default("Film → send the cut for approval → post ONLY the approved cut → TikTok first, same video to IG Reels"),
  rules: Rules.default(() => Rules.parse({})),
});
export type Playbook = z.infer<typeof Playbook>;

export async function loadPlaybook(file: string): Promise<Playbook> {
  let raw: string;
  try {
    raw = await fs.readFile(file, "utf8");
  } catch {
    throw new UserError(`No playbook at ${file}. Copy playbook.example.json to playbook.json and fill it in.`);
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (e) {
    throw new UserError(`${file} isn't valid JSON: ${e instanceof Error ? e.message : e}`);
  }
  const parsed = Playbook.safeParse(json);
  if (!parsed.success) {
    const i = parsed.error.issues[0]!;
    throw new UserError(`${file} › ${i.path.join(" › ") || "playbook"}: ${i.message}`);
  }
  return parsed.data;
}

const SPOKEN = { never: "Never", lists: "Only in list formats", allowed: "Yes" } as const;

/** The playbook as the writer reads it. Empty fields are left out. */
export function playbookText(p: Playbook): string {
  const rows: [string, string][] = [
    ["Product", p.product],
    ["Core features", p.core_features],
    ["Outcomes for the user", p.outcomes],
    ["Niche", p.niche],
    ["Audience", p.audience],
    ["Voice", p.voice],
    ["Banned wording (never use)", p.banned_wording],
    ["Every script rules (non-negotiable)", p.every_script_rules],
    ["Props", p.props],
    ["Demo walkthrough", p.demo_walkthrough],
  ];
  return rows
    .filter(([, v]) => v)
    .map(([k, v]) => `## ${k}\n${v}`)
    .join("\n\n");
}

/** The hard rules as the writer reads them. */
export function rulesText(p: Playbook): string {
  const r = p.rules;
  return [
    `Brand name: ${p.brand}`,
    `May the creator say the name out loud: ${SPOKEN[r.spoken_name]}.`,
    `Logo on screen: at least ${r.logo_s_walkthrough} seconds in a walkthrough or reaction, at least ${r.logo_s_list} seconds in a list format.`,
    r.keep_result_claims ? "Result claims in the reference (a grade, a number, a before and after): keep them, word for word." : "Result claims in the reference (a grade, a number, a before and after): take them out.",
    r.hashtag ? `Every caption carries the hashtag ${r.hashtag}.` : null,
    r.discontinued.length ? `No longer promoted, never mention: ${r.discontinued.join(", ")}.` : null,
  ]
    .filter(Boolean)
    .join("\n");
}
