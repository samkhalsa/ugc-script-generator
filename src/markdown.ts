import { PAGE_TYPES, type Script, type ScriptBeat } from "./schema.js";

// The script as a Markdown page a creator films from. Paste it into Notion, a Google Doc or a DM.

const cell = (s: string | null | undefined) => (s ?? "").trim().replace(/\|/g, "\\|").replace(/\r?\n+/g, "<br>");
const table = (head: string[], rows: string[][]) => [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.map(cell).join(" | ")} |`)].join("\n");
const list = (items: string[]) => items.map((i) => `- ${i}`).join("\n");

function inset(b: ScriptBeat): string {
  if (b.product) return `⭐ PRODUCT: ${b.action}`;
  if (!b.inset) return "";
  const main = b.inset.url ? `[${b.inset.description}](${b.inset.url})` : b.inset.description;
  return b.inset.alt_url ? `${main} · alt: [${b.inset.alt_description ?? "another"}](${b.inset.alt_url})` : main;
}

/** The beat table, with the columns its page shape uses. */
export function beatTable(s: Script): string {
  const star = (b: ScriptBeat, text: string) => (b.product ? `⭐ ${text}` : text);
  switch (s.page_type) {
    case "walkthrough":
      return table(["Time", "Beat", "Spoken line", "On screen"], s.beats.map((b) => [b.time, star(b, b.label ?? ""), b.line, b.action]));
    case "list":
      return table(["#", "On-screen text", "Spoken line", "Stock inset"], s.beats.map((b) => [b.label ?? "", b.on_screen ?? "", b.line, inset(b)]));
    case "qa":
      return table(["#", "Question", "Verdict", "Inset", "👍/👎"], s.beats.map((b) => [b.label ?? "", b.on_screen ?? "", b.line, inset(b), b.verdict === "yes" ? "👍" : b.verdict === "no" ? "👎" : ""]));
    case "reaction":
      return table(["Time", "Who", "Line", "You"], s.beats.map((b) => [b.time, star(b, b.who), b.line, b.action]));
  }
}

export function toMarkdown(s: Script): string {
  const out: string[] = [];
  const section = (heading: string, body: string | null | undefined) => {
    if (body?.trim()) out.push(`## ${heading}\n\n${body.trim()}`);
  };
  const label = (name: string, value: string | null | undefined) => (value?.trim() ? `**${name}:** ${value.trim()}` : null);

  out.push(`# ${s.icon ? `${s.icon} ` : ""}${s.title}`);
  out.push(
    [
      label("Hook", s.hook),
      label("Length", s.short_cut ? `${s.length} (short cut: ${s.short_cut})` : s.length),
      label("Format", PAGE_TYPES[s.page_type]),
      label("Type", s.type),
      label("Compliance", s.compliance),
      label("Reference", s.reference.url ? `${s.reference.url}${s.reference.stats ? ` (${s.reference.stats})` : ""}` : s.reference.stats),
    ]
      .filter(Boolean)
      .join("  \n")
  );

  section("Why it works", list(s.why_it_works));
  section(
    "On-screen setup",
    [
      label("Header", s.setup.header ? `\`${s.setup.header}\`` : null),
      label("Framing", s.setup.framing),
      label("Sound", s.setup.sound),
      label("Captions", s.setup.captions),
      ...s.setup.lines.map((l) => label(l.label, l.exact ? `\`${l.text}\`` : l.text)),
      label("End shot", s.setup.end_shot),
    ]
      .filter((x): x is string => !!x)
      .map((x) => `- ${x}`)
      .join("\n")
  );
  section("The script", s.beats.length ? beatTable(s) : null);
  if (s.shots) section(s.shots.title || "Shots", s.shots.steps.map((x, i) => `${i + 1}. ${x}`).join("\n"));
  section("What you need", list(s.assets));
  section("Do", list(s.do));
  section("Don't", list(s.dont));
  section("Caption", [s.caption.trim(), s.hashtags.map((h) => `#${h}`).join(" ")].filter(Boolean).join("\n\n"));
  section("Posting", s.posting);
  section("Other flavors", list(s.variants));
  section("What the reference says", s.reference_transcript ? `> ${s.reference_transcript}` : null);
  if (s.footer) out.push(`---\n\n${s.footer}`);
  return `${out.join("\n\n")}\n`;
}
