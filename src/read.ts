import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

// Step 1: read the video. A link → yt-dlp downloads the file, the post's numbers and the
// platform's caption track in one run. Then ffmpeg pulls keyframes (about one a second plus every
// scene change, capped at 24, 768px so a pinned header is readable). The transcript is the
// platform's captions, else Deepgram when a key is set, else none. The video file is deleted
// afterwards, whatever happens: only the derived data (frames, transcript, numbers) is kept.

export const FRAME_CAP = 24;

export class UserError extends Error {}

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}
export interface FrameImage {
  t: number; // seconds into the video
  jpeg: Buffer;
}
export interface Video {
  /** The link, or the file name for a local file. */
  url: string;
  platform: "tiktok" | "instagram" | "youtube" | "other" | "file";
  author: string | null;
  caption: string | null;
  duration_s: number | null;
  /** Null = the platform didn't say. Never a guess. */
  stats: { views: number | null; likes: number | null; comments: number | null; shares: number | null; saves: number | null };
  transcript: TranscriptSegment[];
  transcript_source: "captions" | "speech" | "none";
}

// ── pure helpers (tested) ─────────────────────────────────────────────────────────────────────

/** Spread `cap` picks evenly over the list, first and last included. Fewer than cap = all of them. */
export function pickFrames<T>(frames: T[], cap: number): T[] {
  if (cap <= 0) return [];
  if (frames.length <= cap) return frames.slice();
  if (cap === 1) return [frames[0]!];
  const out: T[] = [];
  for (let i = 0; i < cap; i++) out.push(frames[Math.round((i * (frames.length - 1)) / (cap - 1))]!);
  return out;
}

/** Seconds between the regular keyframes: one a second, stretched so a long video gives about 48 before the cap. */
export function frameInterval(durationS: number | null): number {
  if (!durationS || durationS <= 48) return 1;
  return Math.round((durationS / 48) * 10) / 10;
}

/** ffmpeg's showinfo lines, in output order → each written frame's timestamp. */
export function parseShowinfo(stderr: string): number[] {
  return [...stderr.matchAll(/\bn:\s*\d+\b[^\n]*?\bpts_time:\s*([\d.]+)/g)].map((m) => Number(m[1]));
}

/** A WebVTT caption track → timed segments. */
export function parseVtt(vtt: string): TranscriptSegment[] {
  const out: TranscriptSegment[] = [];
  const toSec = (t: string) => {
    const parts = t.trim().split(":").map(Number);
    const [h, m, s] = parts.length === 3 ? parts : [0, ...parts];
    return (h ?? 0) * 3600 + (m ?? 0) * 60 + (s ?? 0);
  };
  for (const block of vtt.replace(/\r/g, "").split(/\n\n+/)) {
    const lines = block.split("\n");
    const i = lines.findIndex((l) => l.includes("-->"));
    if (i < 0) continue;
    const [a, b] = lines[i]!.split("-->");
    const text = lines.slice(i + 1).join(" ").replace(/<[^>]+>/g, "").trim();
    if (text) out.push({ start: toSec(a!), end: toSec(b!.trim().split(/\s/)[0]!), text });
  }
  return out;
}

/** "1.1M views · 120K likes · 23K shares (32s)": the reference line, from measured numbers only. */
export function statsLine(v: Pick<Video, "stats" | "duration_s">): string | null {
  const fmt = (n: number) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}K` : String(n));
  const parts = (["views", "likes", "comments", "shares", "saves"] as const).filter((k) => typeof v.stats[k] === "number").map((k) => `${fmt(v.stats[k] as number)} ${k}`);
  if (!parts.length) return null;
  return `${parts.join(" · ")}${v.duration_s ? ` (${Math.round(v.duration_s)}s)` : ""}`;
}

export const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

export function platformOf(url: string): Video["platform"] {
  const host = (() => {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  })();
  if (/(^|\.)tiktok\.com$/.test(host)) return "tiktok";
  if (/(^|\.)instagram\.com$/.test(host)) return "instagram";
  if (/(^|\.)(youtube\.com|youtu\.be)$/.test(host)) return "youtube";
  return "other";
}

/** A short folder name for a video: stable for the same link or file. */
export function slugFor(raw: string): string {
  const input = raw.trim();
  const base = /^https?:/.test(input) ? platformOf(input) : path.basename(input, path.extname(input)).toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30) || "file";
  return `${base}-${createHash("sha1").update(input).digest("hex").slice(0, 8)}`;
}

const count = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);

/** yt-dlp's info JSON → what we keep. Instagram hides views from a plain download: unknown, never a zero and never guessed from likes. */
export function videoFromInfo(info: Record<string, unknown>, url: string): Omit<Video, "transcript" | "transcript_source"> {
  const platform = platformOf(url);
  const views = count(info.view_count);
  return {
    url,
    platform,
    author: typeof info.uploader === "string" && info.uploader.trim() ? info.uploader.trim().replace(/^@/, "") : null,
    caption: typeof info.description === "string" && info.description.trim() ? info.description.trim().slice(0, 4000) : null,
    duration_s: typeof info.duration === "number" && info.duration > 0 ? info.duration : null,
    stats: {
      views: platform === "instagram" && !views ? null : views,
      likes: count(info.like_count),
      comments: count(info.comment_count),
      shares: count(info.repost_count),
      saves: count(info.save_count),
    },
  };
}

/** Deepgram's response → timed segments. Utterances when present, else the whole transcript as one segment. */
export function parseDeepgram(body: unknown, durationS: number | null = null): TranscriptSegment[] {
  type Json = Record<string, unknown>;
  const results = (body as Json | null)?.results as Json | undefined;
  const utterances = results?.utterances;
  if (Array.isArray(utterances) && utterances.length) {
    return utterances.map((u: Json) => ({ start: Number(u.start) || 0, end: Number(u.end) || 0, text: String(u.transcript ?? "").trim() })).filter((s) => s.text);
  }
  const alt = ((results?.channels as Json[] | undefined)?.[0]?.alternatives as Json[] | undefined)?.[0];
  const text = typeof alt?.transcript === "string" ? alt.transcript.trim() : "";
  return text ? [{ start: 0, end: durationS ?? 0, text }] : [];
}

// ── the binaries ──────────────────────────────────────────────────────────────────────────────

const INSTALL: Record<string, string> = {
  "yt-dlp": "yt-dlp isn't installed. `brew install yt-dlp` (or `pip install yt-dlp`), or pass a video file instead of a link.",
  ffmpeg: "ffmpeg isn't installed. `brew install ffmpeg` (or `apt install ffmpeg`).",
  ffprobe: "ffprobe isn't installed. It comes with ffmpeg: `brew install ffmpeg`.",
};

function run(bin: string, args: string[], timeoutMs = 180_000): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => p.kill("SIGKILL"), timeoutMs);
    p.stdout.on("data", (d) => (stdout += d));
    p.stderr.on("data", (d) => (stderr += d));
    p.on("error", (err: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(err.code === "ENOENT" ? new UserError(INSTALL[bin] ?? `${bin} isn't installed.`) : err);
    });
    p.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

async function probeDuration(video: string): Promise<number | null> {
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", video], 30_000);
  const d = Number(stdout.trim());
  return Number.isFinite(d) && d > 0 ? d : null;
}

/** ffmpeg: a frame every interval plus every scene change, longest side 768px. */
async function extractFrames(video: string, outDir: string, durationS: number | null): Promise<FrameImage[]> {
  await fs.mkdir(outDir, { recursive: true });
  const every = frameInterval(durationS);
  const select = `select='isnan(prev_selected_t)+gte(t-prev_selected_t\\,${every})+gt(scene\\,0.3)'`;
  const scale = "scale=768:768:force_original_aspect_ratio=decrease:force_divisible_by=2";
  const { code, stderr } = await run("ffmpeg", ["-hide_banner", "-nostdin", "-i", video, "-an", "-vf", `${select},${scale},showinfo`, "-fps_mode", "vfr", "-q:v", "5", path.join(outDir, "f%04d.jpg")]);
  if (code !== 0) throw new UserError(`ffmpeg couldn't read that video: ${stderr.trim().split("\n").pop() ?? ""}`);
  const times = parseShowinfo(stderr);
  const files = (await fs.readdir(outDir)).filter((f) => /^f\d{4}\.jpg$/.test(f)).sort();
  const all = files.map((f, i) => ({ t: Math.round((times[i] ?? i * every) * 10) / 10, file: path.join(outDir, f) }));
  const out: FrameImage[] = [];
  for (const f of pickFrames(all, FRAME_CAP)) out.push({ t: f.t, jpeg: await fs.readFile(f.file) });
  return out;
}

/** Speech-to-text (Deepgram Nova-3). Null = no key, or no speech found. */
async function transcribe(file: string, durationS: number | null): Promise<TranscriptSegment[] | null> {
  const key = process.env.DEEPGRAM_API_KEY;
  if (!key) return null;
  const res = await fetch("https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true&utterances=true", {
    method: "POST",
    headers: { Authorization: `Token ${key}`, "Content-Type": "video/mp4" },
    body: await fs.readFile(file),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`Deepgram failed (${res.status})`);
  const segments = parseDeepgram(await res.json(), durationS);
  return segments.length ? segments : null;
}

/** yt-dlp: the file, the numbers and the caption track, into `dir`. */
async function download(url: string, dir: string): Promise<{ info: Record<string, unknown>; file: string | null; captions: TranscriptSegment[] }> {
  const { code, stderr } = await run(
    "yt-dlp",
    ["--no-playlist", "--no-warnings", "--no-progress", "--max-filesize", "300m", "-f", "b[ext=mp4]/b", "--write-subs", "--write-auto-subs", "--sub-langs", "en.*,eng.*", "--sub-format", "vtt", "--write-info-json", "-o", path.join(dir, "video.%(ext)s"), url],
    150_000
  );
  const files = await fs.readdir(dir).catch(() => [] as string[]);
  const infoFile = files.find((f) => f.endsWith(".info.json"));
  if (!infoFile) {
    throw new UserError(`Couldn't download that video (yt-dlp exit ${code}: ${stderr.trim().split("\n").pop() ?? "no message"}).\nCheck the link and that the post is public, update yt-dlp (\`yt-dlp -U\`), or download the video yourself and pass the file.`);
  }
  const info = JSON.parse(await fs.readFile(path.join(dir, infoFile), "utf8")) as Record<string, unknown>;
  const video = files.find((f) => /^video\.(mp4|mov|webm|m4v|mkv)$/.test(f));
  const vtt = files.filter((f) => f.endsWith(".vtt")).sort()[0];
  return { info, file: video ? path.join(dir, video) : null, captions: vtt ? parseVtt(await fs.readFile(path.join(dir, vtt), "utf8")) : [] };
}

// ── the step ──────────────────────────────────────────────────────────────────────────────────

export interface Read {
  video: Video;
  frames: FrameImage[];
  cached: boolean;
}

/**
 * Read a link or a local video file. The read is saved in `dir` (read.json + frames/), so a second
 * script from the same video doesn't download or transcribe again. `fresh` reads it anew.
 */
export async function readVideo(input: string, dir: string, opts: { fresh?: boolean; log?: (s: string) => void } = {}): Promise<Read> {
  const log = opts.log ?? (() => {});
  const saved = path.join(dir, "read.json");
  const framesDir = path.join(dir, "frames");
  if (!opts.fresh && existsSync(saved)) {
    const { video, frames } = JSON.parse(await fs.readFile(saved, "utf8")) as { video: Video; frames: { t: number; file: string }[] };
    const loaded: FrameImage[] = [];
    for (const f of frames) loaded.push({ t: f.t, jpeg: await fs.readFile(path.join(framesDir, f.file)) });
    return { video, frames: loaded, cached: true };
  }

  const isLink = /^https?:\/\//.test(input);
  if (!isLink && !existsSync(input)) throw new UserError(`"${input}" is not a link and not a file on this machine.`);
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "ugc-script-"));
  try {
    let file: string | null;
    let base: Omit<Video, "transcript" | "transcript_source">;
    let captions: TranscriptSegment[] = [];
    if (isLink) {
      log("downloading the video");
      const got = await download(input, tmp);
      file = got.file;
      captions = got.captions;
      base = videoFromInfo(got.info, input);
    } else {
      file = path.resolve(input);
      base = { url: path.basename(input), platform: "file", author: null, caption: null, duration_s: null, stats: { views: null, likes: null, comments: null, shares: null, saves: null } };
    }
    const duration = base.duration_s ?? (file ? await probeDuration(file).catch(() => null) : null);

    let frames: FrameImage[] = [];
    if (file) {
      log("pulling keyframes");
      frames = await extractFrames(file, path.join(tmp, "frames"), duration);
    }

    let transcript = captions;
    let source: Video["transcript_source"] = captions.length ? "captions" : "none";
    if (!transcript.length && file && process.env.DEEPGRAM_API_KEY) {
      log("transcribing the audio");
      try {
        const t = await transcribe(file, duration);
        if (t) [transcript, source] = [t, "speech"];
      } catch (e) {
        log(`speech-to-text failed, going on without it: ${e instanceof Error ? e.message : e}`);
      }
    }
    if (!frames.length && !transcript.length) throw new UserError("That video came with no file and no transcript, so there's nothing to read.");

    const video: Video = { ...base, duration_s: duration, transcript, transcript_source: source };
    await fs.rm(framesDir, { recursive: true, force: true });
    await fs.mkdir(framesDir, { recursive: true });
    const index: { t: number; file: string }[] = [];
    for (const [i, f] of frames.entries()) {
      const name = `${String(i + 1).padStart(2, "0")}.jpg`;
      await fs.writeFile(path.join(framesDir, name), f.jpeg);
      index.push({ t: f.t, file: name });
    }
    await fs.writeFile(saved, JSON.stringify({ video, frames: index }, null, 2));
    return { video, frames, cached: false };
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
}
