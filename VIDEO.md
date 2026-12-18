# Demo video: shot list (about 2 minutes)

Record with QuickTime (File → New Screen Recording) or OBS, then upload to YouTube as *Unlisted* or *Public*.

0. **Before recording:** run `npm run demo` and open <http://localhost:8080>. In AI settings click **Check connection** so both models are ready.
1. **Intro (10 s):** the popup: lesson path, Peacock theme. "This is a Duolingo-style Sanskrit extension. Today I added an AI translator."
2. **Select and translate (25 s):** open any article (e.g. a Wikipedia page), select a sentence, click **संस्कृतम्**. Point out that the Sanskrit streams in live.
3. **The result (15 s):** transliteration, literal meaning, tap a word to hear it, Copy.
4. **Right-click path (10 s):** select another line → right-click → *Translate to Sanskrit*.
5. **Switch model (20 s):** Profile → **AI settings**, switch Gemini ↔ Ollama, run **Test it**, translate the same sentence with the local model.
6. **Schema, retry and hand-off (40 s):** in the side panel turn on *make the first reply invalid* and translate a sentence: the status line shows *Request 1 sent → Request 1 failed → Retrying → Request 2 sent → Response received*. To show the details (the errors and the exact retry message), run `npm run demo:retry` in a terminal. Then turn on *make every reply invalid*: the status ends in *Response failed* and the hand-off editor appears; fix the JSON and click **Accept my fix**. Turn the demo options off afterwards.
7. **Benchmark (20 s):** show `npm run bench` output in a terminal and the results table in the README.
8. **Outro (5 s):** repo link.

Tip: make the browser window 1280×800 and zoom to 125% so the text is readable on YouTube.
