# Sanskritam privacy policy

_Last updated: 19 December 2026_

Sanskritam is a Chrome extension for learning Sanskrit. This policy explains what it does with your data.
In short: the developer runs no servers and collects nothing. Your data goes only to the AI services you choose to set up, and only to provide the feature you use.

## What is sent, and where

| What | When | Sent to |
|---|---|---|
| Text you select on a page or type in the side panel | When you ask for a translation | The model you choose in Settings: **Google Gemini** (Google's servers, using your own API key), or **Ollama** (runs on your own computer, nothing leaves it) |
| A short recording of your voice (about 15 seconds) | Only if you choose to clone your voice in Settings → Voice, after you confirm it is your own voice | **Sarvam AI**, which creates your voice |
| The Sanskrit text of each translation and its words | Only if you have set up a cloned voice | **Sarvam AI**, which returns the audio read in your voice |
| Your recording in a speaking exercise | Only when you tap the microphone in a lesson | **Google Gemini**, which scores your pronunciation |

The page's address and title are shown in the side panel next to a translation, but they are not sent anywhere.

These services handle the data under their own policies:
[Google Gemini API terms](https://ai.google.dev/gemini-api/terms) · [Google privacy policy](https://policies.google.com/privacy) · [Sarvam AI privacy policy](https://sarvam.ai/privacy-policy).

## What is stored, and where

Everything is stored only in your browser (`chrome.storage`), on your computer:

- your API keys for Gemini and Sarvam
- your settings
- your lesson progress (XP, streak, hearts)
- the ID of your cloned voice

Audio clips are kept in memory while the side panel is open, so replays don't send anything again. They are not saved to disk.

## What Sanskritam does not do

- It has no developer servers, and sends nothing to the developer.
- It has no analytics, tracking, ads or third-party scripts.
- It does not sell or share your data, or use it for anything other than the features above.
- It does not read pages on its own. It only uses the text you select and ask it to translate.

## Your choices

- Use **Ollama** to keep translations entirely on your computer.
- Turn off "Read every translation aloud", or click **Delete voice** in Settings → Voice to delete your voice at Sarvam AI.
- Removing the extension deletes everything it stored in your browser.

## Contact

Questions or requests: open an issue at <https://github.com/priyankaNav/Sanskritam/issues>.

If this policy changes, the date above will change, and the new version will be published here.
