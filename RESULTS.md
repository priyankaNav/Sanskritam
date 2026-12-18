# Benchmark results: translate selection to Sanskrit

Task set: `bench/tasks.json` (22 inputs in English, Hindi and Sanskrit: simple sentences, questions, names, numbers, idioms, web text).
Every reply must be JSON matching `SCHEMA` in `llm.js`; an invalid reply is retried once with the validation errors.

| Model | Success | Valid JSON (1st try) | Valid JSON (after retry) | Retries | Median latency | p95 latency | Median first token | Tokens in / out | Cost (this run) | Paid-tier equivalent |
|---|---|---|---|---|---|---|---|---|---|---|
| gemini: `gemini-3.1-flash-lite` | 100% | 100% | 100% | 0 | 1.52 s | 2.01 s | 0.94 s | 6696 / 6094 | free tier: $0 | $0.0108 |
| ollama: `llama3.1:8b` | 68% | 82% | 95% | 4 | 20.43 s | 54.64 s | 0.31 s | 11576 / 7174 | $0 (local) | $0 |

**How to read this:** *Success* = valid JSON and the Sanskrit contains the expected key-word stems.
*Valid JSON* = the reply parses and passes the schema plus content checks (Devanagari in `sanskrit`, IAST in `transliteration`).
Latency is wall-clock time for the whole answer, including a retry if there was one; *first token* is when streaming starts.
Paid-tier cost uses `PRICES` in `llm.js`; Ollama runs locally, so it costs nothing per call.

## Per-task results

### gemini: `gemini-3.1-flash-lite` (run 2026-12-18 20:44 UTC)

| Task | Input | Result | Sanskrit | Latency |
|---|---|---|---|---|
| t01 simple | The boy drinks water. | ✓ | बालकः जलं पिबति। | 1.24 s |
| t02 simple | I am reading a book. | ✓ | अहम् पुस्तकम् पठामि। | 1.57 s |
| t03 greeting | Hello, how are you? | ✓ | नमस्ते, भवान् कथम् अस्ति? | 1.71 s |
| t04 simple | The sun rises in the east. | ✓ | सूर्यः पूर्वस्यां दिशि उदेति। | 1.74 s |
| t05 greeting | Thank you very much. | ✓ | बहु धन्यवादः। | 2.01 s |
| t06 simple | My mother is cooking food. | ✓ | मम माता भोजनं पचति। | 1.52 s |
| t07 question | Where is the temple? | ✓ | मन्दिरं कुत्र अस्ति? | 1.38 s |
| t08 proverb | Knowledge is the greatest wealth. | ✓ | ज्ञानं परमं धनम्। | 1.23 s |
| t09 simple | The elephant is walking in the forest. | ✓ | गजः वने चलति । | 1.41 s |
| t10 tense | We will go to the river tomorrow. | ✓ | वयं श्वः नदीं गमिष्यामः। | 1.52 s |
| t11 names | Rama and Sita went to the forest. | ✓ | रामः सीता च वनम् अगच्छताम् । | 1.62 s |
| t12 request | Please give me some fruit. | ✓ | कृपया मह्यं फलानि ददातु। | 1.32 s |
| t13 motto | Truth alone triumphs. | ✓ | सत्यम् एव जयति। | 1.28 s |
| t14 simple | The teacher teaches the students. | ✓ | अध्यापकः छात्रान् पाठयति। | 1.45 s |
| t15 numbers | Seven birds are sitting on the tree. | ✓ | सप्त पक्षिणः वृक्षे उपविशन्ति। | 1.78 s |
| t16 long | Every morning I wake up early, drink a glass of water and practise yoga for twenty minutes. | ✓ | अहं प्रतिदिनं प्रातः शीघ्रं उत्तिष्ठामि, एकं जलपात्रं पिबामि, विंशति निमेषान् योगं करोमि च। | 2.22 s |
| t17 question | What is your name? | ✓ | तव नाम किम् अस्ति? | 1.45 s |
| t18 idiom | Don't worry, everything will be fine. | ✓ | मा चिन्तय, सर्वं शोभनं भविष्यति। | 1.83 s |
| t19 web-noise | Click here to subscribe to our newsletter! | ✓ | अत्र नुद अस्माकं वृत्तपत्राय सदस्यतां प्राप्तुम्। | 1.80 s |
| t20 already-sanskrit | सत्यमेव जयते | ✓ | सत्यमेव जयते | 1.15 s |
| t21 hindi-input | मैं घर जा रहा हूँ। | ✓ | अहं गृहं गच्छामि। | 1.44 s |
| t22 modern | I sent an email from my phone. | ✓ | अहं मम दूरभाषयन्त्रेण विद्युत्पत्रं प्रेषितवान्। | 1.57 s |

### ollama: `llama3.1:8b` (run 2026-12-18 20:53 UTC)

| Task | Input | Result | Sanskrit | Latency |
|---|---|---|---|---|
| t01 simple | The boy drinks water. | ~ missing पिब | कुमारः जलं पीत्वा | 28.73 s |
| t02 simple | I am reading a book. | ✓ | मया पुस्तकं पठामि। | 17.59 s |
| t03 greeting | Hello, how are you? | ~ missing कथ|कुशल | नमस्ते किम् त्वं? | 14.49 s |
| t04 simple | The sun rises in the east. | ✓ | पूर्वे सूर्य उदयति | 14.39 s |
| t05 greeting | Thank you very much. | ✓ | धन्यवादं बहुधन्यम् | 13.63 s |
| t06 simple | My mother is cooking food. | ~ missing पच|भोजन|अन्न|पाक | माता मया आहारं पक्वन्ति | 20.41 s |
| t07 question | Where is the temple? | ~ missing कुत्र|क्व | कोऽस्य मन्दिरम् अस्ति? | 15.49 s |
| t08 proverb | Knowledge is the greatest wealth. | ✓ | विद्या विशिष्टा धनम् | 13.88 s |
| t09 simple | The elephant is walking in the forest. | ✓ | हस्तिनः गच्छति वने | 15.89 s |
| t10 tense | We will go to the river tomorrow. | ~ missing श्वः|श्व (retried) | आस्माकं इच्छामः नदीयां प्रागेवा आगन्तुम्। | 50.10 s |
| t11 names | Rama and Sita went to the forest. | ✓ | रामः सीतां वनम् गच्छतः | 19.86 s |
| t12 request | Please give me some fruit. | ✓ | मे को फलं देहि | 16.24 s |
| t13 motto | Truth alone triumphs. | ✕ invalid JSON (retried) |  | 31.22 s |
| t14 simple | The teacher teaches the students. | ✓ (retried) | आचार्यः शिष्यान् विद्येते | 41.69 s |
| t15 numbers | Seven birds are sitting on the tree. | ✓ (retried) | सप्त पक्षिणः वृक्षः स्थितिः | 54.64 s |
| t16 long | Every morning I wake up early, drink a glass of water and practise yoga for twenty minutes. | ~ missing प्रात|प्रभात | प्रतिदिनं मया जागर्ति हीयते, जलस्य एकं घटं पीत्वा, योगं विंशतिम् अंशान् करोति। | 67.45 s |
| t17 question | What is your name? | ✓ | किम् त्वम् नामं कः? | 21.69 s |
| t18 idiom | Don't worry, everything will be fine. | ✓ | न चिन्तयतु, सर्वम् सुखम् भविष्यति। | 29.16 s |
| t19 web-noise | Click here to subscribe to our newsletter! | ✓ | अत्र क्लिकेन आपत्सु निवेदनम्! | 22.98 s |
| t20 already-sanskrit | सत्यमेव जयते | ✓ | सत्यं एव जयते | 20.44 s |
| t21 hindi-input | मैं घर जा रहा हूँ। | ✓ | अहं गृहे गच्छामि | 19.12 s |
| t22 modern | I sent an email from my phone. | ✓ | अहं इमेलं स्मार्टफ़ोनाद्वारा प्रेषितवान् | 30.25 s |
