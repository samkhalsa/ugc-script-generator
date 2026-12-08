import { z } from "zod";

// The shapes every step shares. They are used as Claude structured output, so every field the
// model writes is required (an empty string or an empty list means "none") and nothing uses
// min/max: the API compiles the schema into a grammar, and a small flat one is what it accepts.

export const Beat = z.object({
  time: z.string().describe('Time range, like "0:00–0:03".'),
  who: z.string().describe('Who is on screen or speaking, like "You", "Voiceover", "Text only".'),
  line: z.string().describe("What is said, word for word, in quotes. Empty string if nothing is said."),
  action: z.string().describe("What the creator does or what the camera shows during this beat."),
});
export type Beat = z.infer<typeof Beat>;

// ── the four page shapes ──────────────────────────────────────────────────────────────────────
// A script says which page it is, and its table changes columns with it:
//   walkthrough  Time · Beat · Spoken line · On screen
//   list         # · On-screen text · Spoken line · Stock inset
//   qa           # · Question · Verdict · Inset · 👍/👎
//   reaction     Time · Who · Line · You
export const PAGE_TYPES = { walkthrough: "Walkthrough", list: "List", qa: "Yes / No list", reaction: "Reaction" } as const;
export type PageType = keyof typeof PAGE_TYPES;
const pageType = z.enum(["walkthrough", "list", "qa", "reaction"]);
export const isListPage = (t: PageType) => t === "list" || t === "qa";

/** A stock clip shown in a box on screen. The link is looked up by code, never written by the model. */
export interface Inset {
  description: string;
  url: string | null;
  alt_description: string | null;
  alt_url: string | null;
}

export interface ScriptBeat extends Beat {
  /** Walkthrough: the beat's name. Lists: the item number. */
  label: string | null;
  /** List: the exact on-screen text. Yes/No list: the question. */
  on_screen: string | null;
  /** True where the product is on screen. */
  product: boolean;
  verdict: "yes" | "no" | null;
  inset: Inset | null;
}

const SetupLine = z.object({
  label: z.string().describe('What it is, like "Insets", "Subtitle line", "Demo text overlay", "Product inset (#7)".'),
  text: z.string(),
  exact: z.boolean().describe("True when the text is an exact on-screen string the creator types as is."),
});
export type SetupLine = z.infer<typeof SetupLine>;

/** Step 2a. Why a viral video works, beat by beat. */
export const FormatBreakdown = z.object({
  format_name: z.string().describe('Short name for the format, like "numbered list over stock clips, product is item 7".'),
  summary: z.string().describe("One or two sentences: what happens in the video and why people watch to the end."),
  hook: z.string().describe("What happens in the first 1-3 seconds that stops the scroll."),
  on_screen_text: z.string().describe("Text pinned on screen (the header), quoted exactly. Empty string if none."),
  framing: z.string().describe("Camera setup, location, lighting, wardrobe, props."),
  sound: z.string().describe("Original audio, voiceover, trending sound, music."),
  captions: z.string().describe("How captions are used, if at all."),
  length_s: z.number().describe("Length of the video in seconds."),
  beats: z.array(Beat).describe("Timed beats covering the whole video in order."),
  product_moment: z.string().describe('Where and how the product appears (when, for how long, said out loud or only on screen). "None" if it doesn\'t.'),
  why_it_works: z.array(z.string()).describe("The 3-6 things that make it work. Anyone copying the format must not break these."),
  caption_style: z.string().describe("The post caption's style and any hashtags."),
});
export type FormatBreakdown = z.infer<typeof FormatBreakdown>;

/** Step 2b. The reference video written out word for word, before anything is changed for the brand. */
export const ReferenceScript = z.object({
  page_type: pageType.describe("walkthrough: talking head plus a screen-record demo. list: numbered items, one inset each. qa: question then a yes/no verdict. reaction: the creator says a line and reacts to audio."),
  header: z.string().nullable().describe("Text pinned on screen for the whole video, exact characters, caps and emoji. Null if none or unreadable."),
  framing: z.string().describe("Shot, setting, light, wardrobe, prop."),
  sound: z.string(),
  captions: z.string().describe("How captions or on-screen text lines are used."),
  beats: z.array(
    z.object({
      time: z.string().describe('Like "0:00–0:03".'),
      who: z.string().describe("Who speaks: the creator, an app or AI voice, text only."),
      line: z.string().describe("What is said, word for word. Mark a line you could not make out as [garbled] instead of guessing."),
      on_screen: z.string().describe("Text and insets visible during this beat, exact where readable. Empty if none."),
      product: z.boolean().describe("True where the promoted product is on screen or named."),
    })
  ),
  product_moment: z.string().describe("Where the promoted product appears, for how long, whether its name is said out loud or only shown."),
  cta: z.string().describe("How the video ends: save, follow, comment bait, hard cut."),
  strongest_lines: z.array(z.string()).describe("The 1-3 lines that carry the video. A rewrite must keep them."),
});
export type ReferenceScript = z.infer<typeof ReferenceScript>;

/**
 * Step 3. What the model writes for your brand. Flat on purpose: no optional or nullable field.
 * draftToScript() turns it into the Script the page is rendered from.
 */
export const ScriptDraft = z.object({
  page_type: pageType.describe("Which of the four page shapes this script is."),
  title: z.string().describe('Short title, like "10 ZERO Effort Ways".'),
  icon: z.string().describe("One emoji that fits the script."),
  hook: z.string().describe("The first 1-3 seconds in one line: what is said or shown that stops the scroll."),
  length: z.string().describe('Target length, like "~32s".'),
  short_cut: z.string().describe('How to cut it shorter, like "drop Q3 + Q6 for ~18s". Empty when it is already under about 20 seconds.'),
  type: z.string().describe("What kind of shoot, in plain words."),
  compliance: z.string().describe("Where the brand's name and logo appear, and for how long."),
  logo_seconds: z.number().describe("How many seconds the logo is on screen in the product moment."),
  why_it_works: z.array(z.string()).describe("The rules of the format the creator must not break."),
  header: z.string().describe("Text pinned on screen for the whole video, exact. Empty if none."),
  framing: z.string(),
  sound: z.string(),
  captions: z.string(),
  end_shot: z.string().describe("The final shot, if it matters. Empty if not."),
  setup_lines: z.array(SetupLine).describe("Other on-screen setup lines, in page order. Empty if none."),
  beats: z
    .array(
      z.object({
        time: z.string().describe('Time range, like "0:00–0:03". Empty in list formats.'),
        who: z.string().describe('Who speaks or is on screen, like "You" or "Voiceover".'),
        label: z.string().describe('Walkthrough: the beat\'s name ("Pain call-out", "CTA"). Lists: the item number as text ("1", "CTA"). Else empty.'),
        on_screen: z.string().describe("List: the exact on-screen text of the item. Yes/No list: the question. Else empty."),
        line: z.string().describe("What is said, word for word, in quotes. In a Yes/No list, the verdict. Empty if nothing is said."),
        action: z.string().describe("Walkthrough: what is on screen. Reaction: what the creator does. Lists: only on the product row, what the product shot shows."),
        product: z.boolean().describe("True on the beat(s) where the product is on screen."),
        verdict: z.enum(["yes", "no", "none"]).describe("Yes/No list only: thumbs up or thumbs down. Else none."),
        stock: z.string().describe("List formats: a short stock-photo search for the clip under this item. Empty on the product row and on every other page type."),
      })
    )
    .describe("The script, one row per beat or list item, in order."),
  shots_title: z.string().describe('Like "Screen record shot list (in order)" or "Product shot (#7)". Empty if there are no shots.'),
  shots_steps: z.array(z.string()).describe("Walkthrough: the screens to record, in order. Lists: what the product shot shows. Empty if neither."),
  assets: z.array(z.string()).describe("Files or things the creator needs before filming. Empty if none."),
  do: z.array(z.string()),
  dont: z.array(z.string()),
  caption: z.string().describe("The post caption, without hashtags."),
  hashtags: z.array(z.string()).describe("Hashtags without the # sign."),
  variants: z.array(z.string()).describe("2 to 4 other flavors of the same format that swap one thing."),
  footer: z.string().describe("One closing note for the creator: what changes from the reference. Empty if none."),
});
export type ScriptDraft = z.infer<typeof ScriptDraft>;

/** A script a creator films from. */
export interface Script {
  title: string;
  icon: string | null;
  page_type: PageType;
  hook: string;
  length: string;
  short_cut: string | null;
  type: string;
  compliance: string;
  logo_seconds: number | null;
  /** Measured, written by code: the video this copies and its numbers. */
  reference: { url: string | null; stats: string | null };
  why_it_works: string[];
  setup: { header: string | null; framing: string; sound: string; captions: string; end_shot: string | null; lines: SetupLine[] };
  beats: ScriptBeat[];
  shots: { title: string; steps: string[] } | null;
  assets: string[];
  do: string[];
  dont: string[];
  posting: string;
  caption: string;
  hashtags: string[];
  variants: string[];
  footer: string | null;
  /** The reference video's words, from its measured transcript. Never from the model. */
  reference_transcript: string | null;
}

/** The model's flat draft → a Script. Nothing measured is taken from it: the reference and every stock link are filled in afterwards. */
export function draftToScript(d: ScriptDraft, posting: string): Script {
  const t = (s: string) => s.trim();
  const listy = isListPage(d.page_type);
  return {
    title: t(d.title),
    icon: t(d.icon) || null,
    page_type: d.page_type,
    hook: t(d.hook),
    length: t(d.length),
    short_cut: t(d.short_cut) || null,
    type: t(d.type),
    compliance: t(d.compliance),
    logo_seconds: Number.isFinite(d.logo_seconds) && d.logo_seconds >= 0 ? d.logo_seconds : null,
    reference: { url: null, stats: null },
    why_it_works: d.why_it_works,
    setup: { header: t(d.header) || null, framing: d.framing, sound: d.sound, captions: d.captions, end_shot: t(d.end_shot) || null, lines: d.setup_lines },
    beats: d.beats.map((b) => ({
      time: t(b.time),
      who: t(b.who) || "You",
      line: b.line,
      action: b.action,
      label: t(b.label) || null,
      on_screen: t(b.on_screen) || null,
      product: b.product,
      verdict: d.page_type === "qa" && b.verdict !== "none" ? b.verdict : null,
      inset: listy && !b.product && t(b.stock) ? { description: t(b.stock), url: null, alt_description: null, alt_url: null } : null,
    })),
    shots: d.shots_steps.length ? { title: t(d.shots_title), steps: d.shots_steps } : null,
    assets: d.assets,
    do: d.do,
    dont: d.dont,
    posting,
    caption: d.caption,
    hashtags: d.hashtags.map((h) => h.replace(/^#/, "")),
    variants: d.variants,
    footer: t(d.footer) || null,
    reference_transcript: null,
  };
}
