import type { Playbook } from "./playbook.js";
import { isListPage, type Script } from "./schema.js";

// Step 4: the checks a script passes before it goes to a creator. Plain code, no model: a prompt
// only asks, a check refuses. The CLI prints them after every draft.

export interface Check {
  id: "product" | "name" | "hashtag" | "discontinued" | "spoken" | "hook" | "approval" | "pay";
  ok: boolean;
  label: string;
  detail: string;
}

const strs = (xs: (string | null | undefined)[]) => xs.map((x) => (x ?? "").trim()).filter(Boolean);
const has = (texts: string[], word: string) => !!word.trim() && texts.some((t) => t.toLowerCase().includes(word.trim().toLowerCase()));

/** Every line said out loud. In a Yes/No list the question is spoken too. */
export const spokenLines = (s: Script) => strs(s.beats.flatMap((b) => (s.page_type === "qa" ? [b.on_screen, b.line] : [b.line])));
/** Everything the viewer reads or sees described on screen. */
export const screenText = (s: Script) => strs([s.setup.header, s.setup.end_shot, ...s.setup.lines.map((l) => l.text), ...s.beats.flatMap((b) => [b.on_screen, b.action])]);
/** Everything on the creator's page. */
export const pageText = (s: Script) =>
  strs([
    s.title, s.hook, s.type, s.compliance, ...s.why_it_works, s.setup.framing, s.setup.sound, s.setup.captions, ...s.setup.lines.map((l) => l.label),
    ...screenText(s), ...s.beats.flatMap((b) => [b.line, b.label, b.inset?.description]), s.shots?.title, ...(s.shots?.steps ?? []), ...s.assets, ...s.do, ...s.dont, s.posting, s.caption,
    ...s.hashtags, ...s.variants, s.short_cut, s.footer,
  ]);

const GREETING = /^\W*(hey|hi|hello|what'?s up)\b[^.!?]{0,20}\b(guys|everyone|y'?all|friends|besties)\b|^\W*(today i|in (this|today'?s) video)/i;
const PAY = /[$€£]\s?\d|\b\d+\s?(usd|dollars)\b|\bper video\b|\bbonus tier|\bCPM\b|\bflat fee\b/i;

export function scriptChecks(s: Script, p: Playbook): Check[] {
  const out: Check[] = [];
  const add = (id: Check["id"], ok: boolean, label: string, detail: string) => out.push({ id, ok, label, detail });
  const { rules, brand } = p;
  const list = isListPage(s.page_type);

  const min = list ? rules.logo_s_list : rules.logo_s_walkthrough;
  const marked = s.beats.some((b) => b.product);
  const secs = s.logo_seconds;
  add(
    "product",
    marked && typeof secs === "number" && secs >= min,
    "Product moment with the logo on screen",
    !marked ? "No row is marked as the product moment." : typeof secs !== "number" ? "Doesn't say how many seconds the logo is on screen." : secs >= min ? `Logo held ${secs}s (this page type needs ${min}s).` : `Logo is held ${secs}s. Your rules ask for ${min}s on this page type.`
  );
  const named = has(screenText(s), brand);
  add("name", named, `"${brand}" appears in on-screen text`, named ? "Found in the on-screen setup or the script." : "The name is nowhere on screen. Add it to the overlay, a text line or the end shot.");
  if (rules.hashtag) {
    const ok = s.hashtags.some((h) => h.replace(/^#/, "").toLowerCase() === rules.hashtag.toLowerCase());
    add("hashtag", ok, `Caption carries #${rules.hashtag}`, ok ? "In the hashtags." : `Add #${rules.hashtag} to the hashtags.`);
  }
  if (rules.discontinued.length) {
    // A don't that names the feature ("Don't mention flashcards") is the right kind of mention.
    const promoted = pageText({ ...s, dont: [] });
    const gone = rules.discontinued.filter((w) => has(promoted, w));
    add("discontinued", !gone.length, "No discontinued features", gone.length ? `Mentions: ${gone.join(", ")}.` : "None of the retired features are named.");
  }
  const said = has(spokenLines(s), brand);
  const spokenOk = !said || rules.spoken_name === "allowed" || (rules.spoken_name === "lists" && list);
  add("spoken", spokenOk, "Brand name out loud follows your rule", !said ? "Nobody says the name. It is carried on screen." : spokenOk ? "The name is spoken, which your rules allow on this page type." : 'A spoken line says the name. Your rules say the creator says "this website" or "this app" here.');
  const first = (spokenLines(s)[0] ?? "").replace(/^["“']+/, "");
  add("hook", !GREETING.test(first), "Hook starts in the action, no greeting", GREETING.test(first) ? "The first line opens with a greeting." : "The first line starts mid-thought.");
  add("approval", /approv/i.test(s.posting), "Says nothing posts without approval", /approv/i.test(s.posting) ? "The posting line covers it." : "The posting line is missing or doesn't mention approval.");
  const pay = pageText(s).find((t) => PAY.test(t));
  add("pay", !pay, "No pay amounts on the creator page", pay ? `Looks like pay: "${pay.slice(0, 70)}"` : "No rates, amounts or bonus tiers.");
  return out;
}
