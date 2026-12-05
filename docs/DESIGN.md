# TBZ PR Portal: design (agreed with the user, 5 Dec 2026)

## Principles
- Functionality first, polish after. Build in phases; test each on the iPhone.
- No running costs: everything on the phone. AI text through ChatGPT/Claude copy-paste (free).
  A paid API key stays optional for later.
- Single user for now. Data stays on the phone; events can be exported/imported as a file.
- Arabic above English everywhere text is bilingual.

## Structure and navigation
Real app navigation: a top bar with a **Back** button and a **Home** button on every screen.
Each screen has its own address (#hash), so the iPhone swipe-back and the browser Back work too.

```
Home (TBZ PR Portal)
├── Social content            ← the only active tile for now
│   ├── Events list           (upcoming first; "+ New event")
│   │   └── Event
│   │       ├── Plan          (ordered story list, progress "3 of 10 done")
│   │       │   └── Story     (shoot → text/subtitles → preview → share)
│   │       ├── + Unplanned story
│   │       ├── Speakers      (programme list; add on the spot)
│   │       └── Event details (name, date, place, look, export)
│   └── Platform sizes        (Instagram Story 9:16, Post 4:5; later TikTok, YouTube, X)
├── (future tiles: newsletters, reports, …)
└── Settings                  (brand font, handle)
```

## Event plan (written with ChatGPT, pasted back)
1. Create an event: describe it in a text box (what happens, programme, guests).
2. **Open ChatGPT**: the app copies a ready prompt (event description + the exact format it needs) and opens ChatGPT.
3. Paste ChatGPT's answer back: the plan fills in.
4. Edit anything by hand afterwards.

Each planned story card has:
| Field | Example |
|---|---|
| Time slot | 09:15 |
| Kind | **Coverage** (default) or **Speaker** |
| Speaker | only for Speaker kind, picked from the event's speakers |
| Layout | cover, caption, speaker, quote, card |
| Visual / shot note | "Wide shot of the Ardha, students entering, 10 s" |
| On-screen text | Arabic + English |
| Post caption + hashtags | ready to copy into Instagram |
| Status | to do / done |

The list follows the programme order (time slot).

## At the event
- Open the event, tap the next story, then **Film** (iPhone camera by default, in-app camera as an option) or **Choose from library**.
- Speaker story: tap the speaker first (or add one: name, title, Arabic + English), then film.
- **+ Unplanned story** inherits the event's name, date and look. Choose Coverage or Speaker, film, and get the text from ChatGPT with one paste (the prompt already includes the event context).
- Then preview, Make, Send to Instagram (share sheet), copy caption. The story is marked done.

## Subtitles (phase 2)
- **Transcribe** button with language: Auto-detect / Arabic / English.
- Model per clip: **Fast** (~80 MB once, about real time) or **Accurate** (~250 MB once, slower, better Arabic).
  Runs on the phone, free, offline after download.
- Lines are editable text boxes; the iPhone keyboard microphone works for corrections.
- Bilingual: spoken language transcribed; the other language via **Translate with ChatGPT** (copy, then paste back).
  Display: Arabic line above English line.
- Burned into the exported video.

## Platforms (phase 3)
One central list of platform sizes, durations and safe zones. Capture framing and templates read from it,
so adding TikTok / YouTube Shorts / X is a data change, not a rebuild.

## Phases
1. **Structure**: portal home, events, plan, planned/unplanned stories, Coverage/Speaker, speakers, ChatGPT copy-paste, Back/Home navigation, clear progress while making videos. The Phone check page is removed.
2. **Subtitles**: transcription, editing, translation via ChatGPT, burned-in captions.
3. **Camera and platforms**: in-app camera with live template overlay; more platform sizes.
