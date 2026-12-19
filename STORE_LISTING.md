# Chrome Web Store listing: what to paste where

Upload `dist/sanskritam-1.7.0.zip` (made by `npm run package`) at https://chrome.google.com/webstore/devconsole, then fill in the tabs below.

---

## Store listing tab

**Name** (from the manifest): Sanskritam — Learn Sanskrit

**Summary** (from the manifest, 122 of 132 characters):
Learn Sanskrit with short lessons, and translate any sentence on the web to Sanskrit, read aloud in your own cloned voice.

**Description:**

Learn Sanskrit in your own voice.

Sanskritam is a Sanskrit learning companion that lives in Chrome's side panel.

TRANSLATE ANY SENTENCE
Select text on any web page and click the संस्कृतम् button (or right-click → Translate to Sanskrit). The side panel shows the Sanskrit in Devanagari, its transliteration, a literal meaning, and every word explained.

HEAR IT IN YOUR OWN VOICE
Read a short passage once (about 15 seconds), and Sarvam AI's voice cloning creates a voice from it. Every translation, and every word in it, is then read aloud in your voice. Audio is prepared in advance, so it plays the moment you tap.

SHORT LESSONS
Learn the alphabet, everyday words and your first sentences with bite-sized exercises, XP, streaks and hearts. Speaking exercises let you record yourself, and Gemini scores your pronunciation.

YOUR CHOICE OF AI
Use Google Gemini with your own free API key, or run a model on your own computer with Ollama. Every reply is checked against a strict format and retried automatically if it's wrong.

PRIVATE BY DESIGN
No accounts, no ads, no tracking. Your keys and progress stay in your browser. Text goes only to the AI service you choose.

What you need: a free Gemini API key (aistudio.google.com/apikey) for translations and speaking exercises, and a Sarvam AI key (indus.sarvam.ai) for your own voice. Lessons work without any key.

**Category:** Education
**Language:** English

**Images** (in the `store/` folder):
- Store icon: `store/icon-128.png`
- Screenshots (1280×800): `store/screenshot-1-translate.png`, `store/screenshot-2-retry.png`, `store/screenshot-3-voice.png`, `store/screenshot-4-words.png`, `store/screenshot-5-lessons.png`
- Small promo tile (440×280): `store/promo-small-440x280.png`
- Marquee promo tile (1400×560, optional): `store/promo-marquee-1400x560.png`
- YouTube video (optional): your demo video's link

**Website:** your Cloudflare Pages address (for example https://sanskritam.pages.dev), from the `site/` folder
**Support:** https://github.com/priyankaNav/Sanskritam/issues

---

## Privacy practices tab

**Single purpose:**
Sanskritam helps people learn Sanskrit: lessons, and translating text the user selects into Sanskrit, with word meanings and pronunciation audio.

**Permission justifications:**

| Permission | Why it's needed |
|---|---|
| `storage` | Saves the user's settings, API keys, cloned-voice ID and lesson progress in the browser. |
| `alarms` | A 30-minute timer that updates the streak badge, refills lesson hearts, and checks whether to show the optional practice reminder. |
| `notifications` | Shows the optional evening practice reminder (can be turned off in Profile). |
| `contextMenus` | Adds the "Translate to Sanskrit" item to the right-click menu for selected text. |
| `scripting` | Adds the selection button to tabs that were already open when the extension was installed or updated, so they work without a reload. |
| `sidePanel` | The whole interface (Learn, Translate, Settings) is in Chrome's side panel. |
| Host permission `<all_urls>` / content script on all sites | Shows the संस्कृतम् button next to text the user selects, on any page. It reads only the selected text, and only when the user clicks the button or the menu item. |
| `https://generativelanguage.googleapis.com/*` | Sends the text to translate, and speaking-exercise recordings, to the Google Gemini API with the user's own key. |
| `https://api.sarvam.ai/*` | Creates the user's cloned voice and gets the audio for translations, only if the user sets up a voice. |
| `http://localhost/*`, `http://127.0.0.1/*` | Talks to Ollama on the user's own computer, if the user picks a local model. |

**Remote code:** No, I am not using remote code. (All JavaScript is in the package; the extension only sends data to and receives JSON/audio from the APIs above.)

**Data usage: what the extension handles.** Tick these (they match PRIVACY.md):
- **Website content:** the text the user selects and asks to translate.
- **User-generated content:** text the user types in the side panel, and voice recordings (the voice-cloning clip and speaking exercises).
- **Authentication information:** the user's own Gemini and Sarvam API keys (stored locally; sent only to the service each key is for).

Leave the others unticked: no personally identifiable information such as name or email, no health, financial, location, web history or personal communications, and no user-activity tracking.

**Certifications:** tick all three:
- I do not sell or transfer user data to third parties, outside of the approved use cases
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL:** `https://<your-project>.pages.dev/privacy` once the website is live (see `site/README.md`), or https://github.com/priyankaNav/Sanskritam/blob/main/PRIVACY.md

---

## Distribution tab
- Visibility: Public (or Unlisted to test first)
- Regions: All regions

## Test instructions (for the reviewer)
Lessons (Learn tab) work with no setup. Translation and speaking exercises need a Gemini API key: paste one in Side panel → Settings → Model provider. Voice cloning needs a Sarvam AI key in Settings → Voice. To see translation without your own key, select text on any page and click the संस्कृतम् button after adding the test key below.

Test Gemini key: (optional: paste a restricted key here so the reviewer can try translation)
