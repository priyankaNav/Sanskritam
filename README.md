# Sanskritam: learn Sanskrit in Chrome

Duolingo-style Sanskrit lessons, plus a translator: select any sentence on a web page and get it in Sanskrit, with transliteration, a literal meaning and every word explained, read aloud in your own voice.

[![Sanskritam demo](docs/sanskritam-demo.jpg)](docs/sanskritam-demo.mp4)

▶️ [Watch the demo (1:21)](docs/sanskritam-demo.mp4)

## Features
- **Lessons:** alphabet, words and first sentences, with XP, streaks and hearts. A Speak exercise lets you record yourself, and Gemini scores your pronunciation.
- **Translate a selection:** click the **संस्कृतम्** button (or right-click), and the side panel streams the translation from Gemini or a local Ollama model.
- **Reliable output:** every reply must match a JSON schema, and an invalid reply is retried once with the validation errors. The model proofreads its own draft in the same request.
- **Your voice:** the sentence and every word are read aloud in a voice cloned from yours.

## Voice with Sarvam AI
In Settings → Voice you read a 15-second passage, and [Sarvam AI](https://www.sarvam.ai)'s Instant Voice Cloning creates a voice from it, with your consent.
Each translation, and every word in it, is then spoken in that voice through Sarvam's API (`hi-IN`), pre-loaded so it plays the moment you tap 🔊.

## Install
1. Clone or download this repo.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose this folder.
3. Click the gold **अ** icon. In **Settings**, add a free [Gemini key](https://aistudio.google.com/apikey) and, for your voice, a [Sarvam key](https://indus.sarvam.ai).

To use a local model instead: `ollama pull llama3.1:8b`, then `launchctl setenv OLLAMA_ORIGINS "chrome-extension://*"` and restart Ollama.

## Benchmark
22 baseline tasks. A task succeeds when the reply is valid JSON (after at most one retry) and contains the expected key words.
Run `npm run bench` (put your Gemini key in `.env`); `npm test` runs the self-tests offline.

<!-- RESULTS:START -->
| Model | Success | Valid JSON (1st try / after retry) | Median latency | Cost for all tasks |
|---|---|---|---|---|
| gemini: `gemini-3.1-flash-lite` | 100% | 100% / 100% | 1.76 s | $0.0109 (free tier: $0) |
| ollama: `llama3.1:8b` | 68% | 82% / 95% | 20.43 s | $0 (runs locally) |

Full per-task results: [RESULTS.md](RESULTS.md)
<!-- RESULTS:END -->

## Publishing
- `npm run package` builds `dist/sanskritam-<version>.zip` for the Chrome Web Store; `STORE_LISTING.md` has the listing text and privacy answers, and `store/` the images.
- `site/` is the landing page, published with Cloudflare Pages straight from GitHub (see `site/README.md`).

## License
MIT. See [LICENSE](LICENSE).
