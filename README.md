# Sanskritam: Learn Sanskrit (Chrome extension)

A Sanskrit course in the style of Duolingo that runs in the toolbar popup, plus an AI translator:
select any text on any web page and get it in Sanskrit, streamed live, with transliteration and a word-by-word breakdown.

## Install (developer mode)
1. Unzip this folder.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the unzipped `sanskrit-ext` folder.
4. Pin the gold **अ** icon and click it: the extension opens in Chrome's side panel.

## What's inside
- **10 units in 3 sections:**
  - The Alphabet: vowels and three consonant groups
  - Words: greetings, family, nature, numbers and verbs
  - First Sentences
- **Exercise types:**
  - Multiple choice
  - Reverse choice (pick the Devanagari)
  - Listening
  - Transliteration typing (diacritics optional)
  - Match the pairs
  - Sentence building with word tiles, both English→Sanskrit and Sanskrit→English. Any word order is accepted, because Sanskrit word order is free.
- **Game mechanics:**
  - XP and a daily XP goal
  - Day streaks, shown as a badge on the toolbar icon
  - 5 hearts. A wrong answer costs one heart, and hearts refill at 1 every 30 min.
  - 3 levels per unit. Each unit unlocks the next one.
  - Missed questions come back at the end of the lesson.
- **Practice mode:** works on your weakest items. It never costs hearts, and finishing it earns one back.
- **Letters tab:** the Devanagari chart. Tap a letter to hear it.
- **Evening reminder:** a notification after 6 pm if you haven't practised today. You can turn it off in Profile.
- **Keyboard shortcuts:** `1`–`4` pick an option and `Enter` checks or continues.

## Translate any web page to Sanskrit
Select text on a page, then either click the **संस्कृतम्** button that appears, or right-click → **Translate “…” to Sanskrit**.
This opens Chrome's **side panel** and translates the selection there (each selection is added to the chat, labelled with the page it came from). Only on a Chrome too old for side panels does a small popup appear next to the text instead.
The translation streams in as it arrives, then shows the IAST transliteration, a literal back-translation, each word with its meaning (tap to hear it), and a short grammar note.

### Side panel
Everything lives in Chrome's side panel, docked on the right and full height. Clicking the toolbar icon opens it. It has three tabs:
- **Learn:** the lesson course (path, practice, letters, profile). This is what the toolbar icon shows.
- **Translate:** a chat-style box. Type any text (Enter to send, Shift+Enter for a new line) and the Sanskrit streams in. Each reply shows a short status line (request sent, failed, retrying, response received) and **{ } JSON** shows the final response.
- **Settings:** collapsible sections, each showing a one-line summary when closed (open sections are remembered):
  - *Model:* **Model provider**: provider, key, model, **Check connection**.
  - *Request JSON:* **Output schema** (checked as you type; Format and Reset), **System prompt**, **Temperature**, and **Request preview**, the exact request body that will be sent (API key hidden). Changes apply to the side panel and to translations on web pages.
  - *Testing:* **Demo and testing**.

The **संस्कृतम्** button always appears when you select text on a page.

### Setup: pick a model (side panel → Settings)
**Google Gemini (free tier)**
1. Get a free API key at <https://aistudio.google.com/apikey>.
2. Paste it into the settings page. The default model is `gemini-3.1-flash-lite` (free tier). Any Gemini model id works;
   **Check connection** lists the Flash models your key can use. The key is stored only in your browser (`chrome.storage.local`).

**Ollama (local, free)**
1. Install from <https://ollama.com> (version 0.5 or newer), then pull a model: `ollama pull qwen2.5:7b` or `ollama pull llama3.1:8b`.
2. Ollama blocks requests from browser extensions unless you allow them:
   ```sh
   launchctl setenv OLLAMA_ORIGINS "chrome-extension://*"
   ```
   then quit Ollama from the menu bar and open it again. (Or run it in Docker, below.)
3. In settings choose **Ollama**, click **Load installed** and pick your model.

Click **Check connection** in settings: it says exactly what's wrong (bad key, model not available, Ollama not running, extension not allowed, model not downloaded) and how to fix it. Then use **Test it**.

### How it works
- **Streaming:** Gemini uses `streamGenerateContent?alt=sse` (server-sent events); Ollama uses `/api/chat` with `stream: true` (one JSON object per line). The background worker forwards each chunk to the page over a `chrome.runtime` port, and the panel pulls the `sanskrit` field out of the half-finished JSON so the translation appears word by word.
- **Validate only when complete:** while tokens arrive the reply is incomplete JSON, so it is never parsed mid-stream. The panel shows the translation as it streams, reading it out of the unfinished text. Only when the reply is complete is it parsed and validated, once (`translate()` in `llm.js`).
- **Structured output:** the model must return JSON that matches `SCHEMA` in `llm.js`:
  `{ draft, corrections: [{ from, to, reason }], sanskrit, transliteration, literal, words: [{ sa, tr, en }], notes? }`.
- **Proofreading in the same request:** the prompt asks the model to write a `draft`, check it word by word (spelling, sandhi, compounds such as yoga + āsana → yogāsana, case endings, verb forms, repetition) and list each fix in `corrections`, then give the final `sanskrit`. Because the corrections come before the final answer, the model really revises its draft. This is internal: users see only the final translation. The draft and corrections stay in the reply JSON (visible under **{ } JSON** for checking). No second request is needed.
  Gemini gets it as `responseSchema` with `responseMimeType: application/json`; Ollama gets it as `format`, which constrains decoding.
- **Validation and one retry:** every reply is parsed and checked against the schema, plus checks a schema can't express (`sanskrit` must be Devanagari, `transliteration` must be Latin/IAST). If a check fails, the extension sends the model its own reply plus the list of errors, and asks once more. The panel shows when a retry happened.
- **The loop runs on its own:** users see only a short status line under each answer: *Request 1 sent → Request 1 failed → Retrying → Request 2 sent → Response received* (or *Response failed*). The validation errors and retry message are handled internally.
- **Demo and testing options** (side panel → Settings), for showing failures in a video:
  - *Make the first reply invalid, to show the retry:* the first request sends a deliberately wrong schema (`WRONG_SCHEMA` in `llm.js`), so the reply genuinely fails validation; the retry sends the errors plus the correct schema and passes.
  - *Make every reply invalid, to show the hand-off to a person:* both requests use the wrong schema, so the retry fails too and an editor lets a person fix the JSON.
  - *Prompt only:* the schema is only described in the system prompt, not sent as the API's schema setting, so real failures happen more often.
  - In a terminal, `npm run demo:retry` prints the whole loop step by step, including the errors and the retry message (add `-- --fail-all` or `-- --prompt-only`).
- `llm.js` has no `chrome.*` calls, so the extension and the benchmark run the same code.

## Benchmark
`bench/tasks.json` has 22 baseline inputs (simple sentences, questions, names, numbers, an idiom, web boilerplate, Hindi and Sanskrit input).
A task **succeeds** when the final reply is valid JSON (after at most one retry) and its Sanskrit contains the expected key-word stems.

Needs Node 18+. One-time setup: `cp .env.example .env` and put your Gemini key in `.env` (it's git-ignored).

```sh
npm test            # self-test against a mock server: streaming, validation, retry, benchmark (no key needed)
npm run bench       # checks both connections, runs Gemini and Ollama, writes RESULTS.md + the table below
npm run demo:retry  # fail validation once on purpose, then watch the retry fix it
```
Single models: `npm run bench:gemini -- --model gemini-3.1-flash-lite`, `npm run bench:ollama -- --model llama3.1:8b`, then `npm run bench:report`.
Gemini runs wait 4.5 s between calls to stay inside free-tier limits.

### Results
_These results were recorded before proofreading was added to the schema. Run `npm run bench` again for numbers that include it._

<!-- RESULTS:START -->
| Model | Success | Valid JSON (1st try) | Valid JSON (after retry) | Retries | Median latency | p95 latency | Median first token | Tokens in / out | Cost (this run) | Paid-tier equivalent |
|---|---|---|---|---|---|---|---|---|---|---|
| gemini: `gemini-3.1-flash-lite` | 100% | 100% | 100% | 0 | 1.52 s | 2.01 s | 0.94 s | 6696 / 6094 | free tier: $0 | $0.0108 |
| ollama: `llama3.1:8b` | 68% | 82% | 95% | 4 | 20.43 s | 54.64 s | 0.31 s | 11576 / 7174 | $0 (local) | $0 |

Full per-task results: [RESULTS.md](RESULTS.md)
<!-- RESULTS:END -->

### Docker (optional)
```sh
docker compose up -d ollama                     # Ollama for the extension at localhost:11434, extension already allowed
docker compose --profile bench run --rm bench   # downloads OLLAMA_MODEL, then runs the full benchmark
```
On a Mac, Docker can't use the Apple GPU, so Ollama in Docker is CPU-only and noticeably slower than the Ollama app. Quit the Ollama app first (both use port 11434).

## Demo video
**How I built Sanskritam** (2 min, with voice-over): a walkthrough of the extension and how it works under the hood.

[![How I built Sanskritam](docs/how-i-built-sanskritam.jpg)](docs/how-i-built-sanskritam.mp4)

▶️ [Watch the video](docs/how-i-built-sanskritam.mp4)

To record your own: `npm run demo` serves a sample article at <http://localhost:8080>. See [VIDEO.md](VIDEO.md) for the shot list.

## Audio
Pronunciation uses the browser's built-in speech voices. It picks a Sanskrit voice first, then Hindi, then Marathi or Nepali. If none of these is installed, listening exercises are replaced with reading ones automatically. To turn audio on, add a Hindi voice in your OS:
- **macOS:** System Settings → Accessibility → Spoken Content → System voice → Manage Voices → Hindi (Lekha)
- **Windows:** Settings → Time & language → Speech → Add voices

## Adding content
All course content is in `lessons.js`. Add an object to `COURSE` with:
- `kind`: `letters`, `words` or `sentences`
- `items`: a list of `{ sa, tr, en }` (Devanagari, IAST transliteration, English)

Sentences can include `alt` for other accepted English translations.

## Files
- `manifest.json`: Manifest V3, permissions: storage, alarms, notifications, contextMenus, scripting
- `popup.html / popup.css / popup.js`: the course
- `background.js`: streak badge, reminder, right-click menu, streaming channel for translations
- `llm.js`: schema, validation, retry, and the Gemini and Ollama streaming clients
- `content.js`: the selection button and translation panel on web pages
- `options.html / options.css / options.js`: AI settings
- `bench/`: task set, benchmark runner (`run.mjs`, `run-all.mjs`), report generator
- `tests/`: `npm test` self-test with a mock Gemini/Ollama server
- `demo/`: sample page for recording the video (`npm run demo`)
- `docker-compose.yml`: optional Ollama + benchmark in Docker
- `fonts/`: Noto Sans Devanagari (SIL Open Font License), bundled so the script looks the same everywhere

Progress is saved locally with `chrome.storage.local`.

## License
MIT. See [LICENSE](LICENSE).
