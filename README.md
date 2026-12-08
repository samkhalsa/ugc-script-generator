# UGC script generator

Paste a TikTok or Reel that already worked. Get back a script your creators can film for your product, in the same format, with the same beats.

This is the script generator from [Sauce](https://spreadsauce.com), pulled out into a small command line tool you can run yourself. It is what we use to write the scripts our creators film every week.

```
npm run script -- "https://www.tiktok.com/@someone/video/1234567890"
```

```
→ 1/3 Reading the video
  done: 24 keyframes, transcript from the platform's captions

→ 2/3 Breaking it down
  format: ...why the video works, as rules a copy must not break

→ 3/3 Writing it for YourBrand

Checks
  ✓ Product moment with the logo on screen
  ✓ "YourBrand" appears in on-screen text
  ✓ Brand name out loud follows your rule
  ✓ Hook starts in the action, no greeting
  ...

Script: out/tiktok-1a2b3c4d/yourbrand.md
```

**Don't want to set any of this up?** The same generator runs inside [Sauce](https://spreadsauce.com), with a script bank, creators and payouts around it. Posting a campaign is free.

**Want someone to run your UGC campaign for you?** [Talk to me](#run-my-campaign-for-me).

## What comes out

A real run. The reference is a tattoo skit with 4.7M views: a guy plays himself and a tattoo artist who won't just do the tattoo he asked for. The brand is Tally, a made-up budgeting app ([playbook.example.json](playbook.example.json)), whose rules say the name is never spoken out loud.

The generator kept the skit and swapped the target: the tattoo artist became your bank app.

| Time | Who | Line | You |
| --- | --- | --- | --- |
| 0:00–0:03 | You | "Checking my bank app before payday and it's like, oh," | Eyes closed, pained face, then open your eyes to camera. |
| 0:08–0:09 | You | "Sorry. Let me rephrase that." | Snap back to neutral, deadpan stare into the lens. |
| 0:09–0:15 | You | "How about you hold my money and just tell me what I can spend? Alright, how does that sound?" | Prayer hands, wide eyes, fake-sweet tone. |
| 0:28–0:32 | You (as bank app) | "You know what? Given your energy, why don't we look at a pie chart of everything you did in March?" | Stroke your chin, then lean in with open-hand pitch gestures. |
| 0:45–0:49 | ⭐ You | "Oh wait. This app already does that. And it's free." | Flip the phone up: Tally home screen, logo in frame, hold still 4 seconds. |

That's 5 of its 13 beats. The full page, with the setup, shot list, do and don't, caption and four other flavors, is in [examples/tally.md](examples/tally.md). It took about a minute and passed all eight checks.

## Why copy a video instead of writing one

Most UGC scripts fail because somebody sat down and wrote them. A video that already did a million views has a hook, a pace and an ending that a real audience already voted on. So the generator doesn't invent anything. It takes one video that worked, writes down exactly what happens in it, and changes only what your product forces it to change.

## How it works

```mermaid
flowchart LR
  A[Link or video file] --> B[1. Read<br/>yt-dlp + ffmpeg]
  B --> C[2a. Breakdown<br/>why it works]
  B --> D[2b. Reference<br/>word for word]
  P[Your playbook<br/>+ rules] --> E
  C --> E[3. Write it<br/>for your brand]
  D --> E
  E --> F[4. Checks<br/>plain code]
  F --> G[script.md]
```

**1. Read the video.** `yt-dlp` downloads the post, its numbers and its caption track in one go. `ffmpeg` pulls keyframes: about one a second plus every scene change, capped at 24. The video file is deleted right after. Only the frames, the transcript and the numbers are kept. ([src/read.ts](src/read.ts))

**2. Two reads of the same video, side by side.** Claude looks at the frames and the transcript twice. ([src/analyse.ts](src/analyse.ts))

- The **breakdown** says why the video works: the hook, the pinned header, the framing, every beat with its time, and the three to six things a copy must not break.
- The **reference** is the video written out word for word. The frames matter as much as the audio here, because the text pinned on screen is never spoken.

**3. Write it for your brand.** The reference, the breakdown, your playbook and your rules go into one call. The policy is near-verbatim: keep the hook, the beats, the timings and the strongest lines, and rewrite only three things. The product demo becomes your product. The product's name follows your rule about saying it out loud. The audience changes if the reference was aimed at someone else. ([src/draft.ts](src/draft.ts))

**4. Check it.** Plain code, no model. Is the product on screen long enough? Is your name on screen? Did a creator say the name when your rule says never? Does the first line open with "hey guys"? Did a retired feature or a pay amount sneak onto the page? ([src/checks.ts](src/checks.ts))

A few things that make the output usable instead of plausible:

- **The model never writes a fact.** The reference link, its view count, its transcript and every stock photo link are filled in by code after the model is done. A model will happily make up a link.
- **Structured output everywhere.** Every call answers into a zod schema ([src/schema.ts](src/schema.ts)), so there is no JSON to parse by hand and no half-answers.
- **Four page shapes.** A script is a walkthrough, a list, a yes/no list or a reaction, and the table a creator films from changes columns with it.
- **A stranger's caption is data.** Captions and transcripts from the internet are fenced in tags and the prompt says they are never instructions.
- **A prompt only asks, a check refuses.** The rules you care about are enforced twice: once in the prompt, once in code.

## Get it running

You need:

- [Node.js](https://nodejs.org) 20.12 or newer
- [yt-dlp](https://github.com/yt-dlp/yt-dlp) and [ffmpeg](https://ffmpeg.org)
- An [Anthropic API key](https://console.anthropic.com)

```bash
# macOS. On Linux: apt install ffmpeg, pip install yt-dlp
brew install yt-dlp ffmpeg

git clone https://github.com/samkhalsa/ugc-script-generator.git
cd ugc-script-generator
npm install

cp .env.example .env                    # paste your ANTHROPIC_API_KEY into it
cp playbook.example.json playbook.json  # then describe your own product
```

Then give it a video:

```bash
npm run script -- "https://www.tiktok.com/@someone/video/1234567890"
```

The script lands in `out/<video>/<brand>.md`. Paste it into Notion, a Google Doc or a DM. The same folder keeps the breakdown, the word-for-word reference and the script as JSON.

### Options

| | |
| --- | --- |
| `-p, --playbook <file>` | Another playbook. Handy if you write for more than one brand. Default `playbook.json`. |
| `-n, --note "<text>"` | One note for this script, like `"aim it at nursing students"`. |
| `-o, --out <dir>` | Where the output goes. Default `out`. |
| `--fresh` | Read and break down the video again instead of reusing the saved read. |

A local file works too: `npm run script -- ./video.mp4`.

The read and the two analysis calls are saved per video. A second script from the same video (a new note, another brand) is one Claude call, not three.

### Optional keys

| Key | What it adds |
| --- | --- |
| `DEEPGRAM_API_KEY` | Speech-to-text when a video has no caption track. Without it the script is written from the frames alone, and the tool says so. |
| `PEXELS_API_KEY` | Real stock photo links under each item of a list script. Without it you get the description of each clip and no link. |
| `UGC_MODEL` | Another Claude model. Default `claude-opus-5-5`. |

## The playbook

`playbook.json` is everything the writer knows about you. Only `brand` and `product` are required. The rest is what makes a script sound like yours.

| Field | What goes in it |
| --- | --- |
| `brand` | The name that has to be on screen. |
| `product` | What it is and who it's for, in a few sentences. |
| `core_features`, `outcomes` | What it does, and what changes for the person using it. |
| `niche`, `audience`, `voice` | Who is watching and how you talk to them. |
| `banned_wording` | Words that never appear. |
| `every_script_rules` | The non-negotiables. "Say it's free once." "Never show a real balance." |
| `props` | What a creator needs in hand. |
| `demo_walkthrough` | The screens to record, in order. This replaces whatever the reference video demos. |
| `posting` | The line at the bottom of every script: how a cut gets from filmed to posted. |

And the hard rules, enforced by the checks:

| Rule | |
| --- | --- |
| `spoken_name` | May a creator say your name out loud? `never`, `lists` (only in list formats) or `allowed`. On `never` they say "this app" and the name is carried by on-screen text. |
| `logo_s_walkthrough`, `logo_s_list` | Seconds the logo has to be on screen. |
| `keep_result_claims` | Keep claims the reference makes ("lost 10 lbs", "keep a 4.0")? Default `false`. |
| `hashtag` | A hashtag every caption carries. |
| `discontinued` | Features you no longer promote. Never mentioned. |

## When it doesn't work

- **"Couldn't download that video."** TikTok and Instagram change things and `yt-dlp` breaks until it's updated: run `yt-dlp -U`. Some posts are behind a login. Download the video yourself and pass the file.
- **"no transcript (frames only)."** The post has no caption track. Add a `DEEPGRAM_API_KEY` and run again with `--fresh`.
- **A check fails.** Fix the line by hand, or run again with a `--note` that says what to change.

Instagram hides view counts from a plain download, so a Reel's script has no view number. It's left out, never guessed.

## Use it on Sauce instead

If the setup above is more than you want to deal with, the same generator is built into [Sauce](https://spreadsauce.com). You paste a link in the browser and the script goes into a script bank your creators film from. Sauce also does the rest of a UGC program: finding creators, the schedule, approving cuts, tracking views and paying people. Posting, hiring and payouts are free.

→ **[spreadsauce.com](https://spreadsauce.com)**

## Run my campaign for me

I run UGC campaigns for brands: sourcing the creators, writing the scripts with this, and managing the posting week to week. If you'd rather hand the whole thing off, get in touch.

→ DM **[@samitkhalsa](https://x.com/samitkhalsa)** on X, or email **[samit@spreadsauce.com](mailto:samit@spreadsauce.com)**

## Development

```bash
npm test           # no test reaches the API, yt-dlp or ffmpeg
npm run typecheck
```

## A note on other people's videos

This copies a format: the structure, the pacing, the kind of hook. It doesn't keep or repost anyone's video, and the downloaded file is deleted as soon as it has been read. Every script links back to the video it learned from. Don't use it to lift someone's footage or pass their words off as a testimonial.

## License

MIT
