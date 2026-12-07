# TBZ PR Portal: design (agreed with the user, 5 Dec 2026)

## Principles
- The **app** looks like a plain iPhone app (system font, grouped lists, light/dark). The **brand** applies only to what it makes (stories, posts, reels).
- Simple by default: photo/video, preview, text, Make. Everything else sits under **More options**.
- No logo on stories: Instagram already shows the account. Brand = colours, QF font and the official brand element
  (assets/brand-element.svg from the guide; used cropped/zoomed, rotated 0/90/180 only, thin stroke, per guide 2.5).
- Functionality first, polish after. Build in phases; test each on the iPhone.
- No running costs: everything on the phone. AI text through ChatGPT/Claude copy-paste (free).
  A paid API key stays optional for later.
- Single user for now. Data stays on the phone; events can be exported/imported as a file.
- Arabic above English everywhere text is bilingual.

## External engagement
Log an opportunity (entity, date, links, description) → external focal contacts (Call / WhatsApp / Email buttons)
→ **send to leadership** (Primary / Middle / Both; emails set in Settings; draft with ChatGPT) → **school focals**
(from people lists or typed; each with what they're responsible for) → tasks and a dated **communication log**.
"Support for a focal" tasks count the work done for others (shown per person).

## Tasks & notes
One registry. **Capture** by voice (keyboard 🎤): add as one task, or collect notes and **Sort with ChatGPT**
(paste back: tasks with requester, urgency, importance, due date, size and a message draft).
Today view, method to pick: **Eisenhower** (do now / schedule / quick or hand over / later; due within 2 days counts as urgent),
**1-3-5** (1 big, 3 medium, 5 small), or **by date**. Each task: draft with ChatGPT, open in Mail or WhatsApp.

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

## Creating without an event
Social content › Create: **Story, Reel, Post, Carousel**. Events are a faster route for planned days (name, look, people pre-filled).
Carousel: up to 20 slides (4:5), each with its own photo, layout and text; shared together to Instagram Feed.

## Filming
- Best quality: film with the iPhone Camera app (saved to Photos automatically), then **Choose from Photos**.
- **Record here** is quicker; the app then asks to **Save original to Photos** (iPhone web apps can only save through the share sheet).
- The preview only moves the photo when **Move and zoom** is on (More options), so scrolling never shifts it.

## People lists (staff, students)
Imported from Excel/CSV files (Files, Drive, OneDrive) or pasted from a spreadsheet; stored on the phone, work offline.
Each list shows when it was last updated; a failed update keeps the previous list and says why. Lists over 30 days old are flagged.
On the story screen: **Who's in this?** › Student / Staff / Search all. Students: list › grade › class › tap names (several at once); staff: list › grade › name; or type a name in English or Arabic. Picks join the event's people and are tagged on the story; on a speaker or quote layout the first pick is the speaker. Students get a bilingual class line (e.g. "Grade 5A student" / "الصف 5 - أ"). Missing Arabic names or positions can be typed straight into the "Check before posting" box. Students' Arabic names come from the feed, which matches them inside Google (by student number or QID, never sent to the phone).
In an event: Speakers & people › **From people lists** (search, filter by list and grade). Complete bilingual entries count as checked.

### Linked source (one place for all lists)
- One Google Sheet, one tab per list. A small Apps Script (copied from the app, with a random key made on the phone) is deployed as a web app; the app reads `…/exec?key=…&sheet=<tab>`.
- The app keeps its own copy on the phone and checks again when opened (or brought back) if the last download is over 24 hours old. iPhone web apps can't run in the background, so there is no check while the app is closed.
- On failure (no internet, 20-second timeout, sign-in page, wrong key, missing tab), the copy on the phone stays in use. Home, People lists and the people picker say "Using the offline copy", with the date and reason, and offer Try again. It retries by itself when the connection comes back.
- Before replacing a list: an empty download is rejected; a download under half the size of a list of 10+ is held back ("Use the new download anyway"). Each update records how many were added and removed (with names); rows with no name are counted and reported.
- Privacy: anyone with the full link and key can read the lists. Keep it private; change the key and redeploy if it leaks. For student data, Google sign-in (needs school IT / Google Cloud setup) would be stronger.
- A school-specific feed script (kept privately in the user's Drive, not in this repo) can read the real staff and student files, including Excel files, and send only name, position, grade, class, department and staff work contacts. It uses the same `?key=&sheet=` protocol and returns `{rows, count, skipped}`.
- **Save a copy to Files** shares the lists as CSV (with a BOM so Excel shows Arabic) for a backup in the Files app. iPhone web apps can't keep a file location and read it again later, so the copy inside the app is the offline copy; a Files copy is restored with "Update from file".
- Any other link that returns CSV or JSON also works, as one list. Lists from files still work and don't update by themselves.

## Animation (QF-style reference)
Translucent panel rises from the bottom, thin guide lines frame the shot, Arabic lines then English fade up one by one,
everything eases out in the last half second of the clip.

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

## Story kinds
- **Coverage** (default): footage of the event, bilingual captions on screen, no name card.
  Optional **people in this clip**: tag who is speaking (name + position, AR + EN). Not shown as a name card,
  but each name and title must be **confirmed** in both languages before the story can be made.
- **Speaker**: the person talks to camera; name card with name and position. Usually an Instagram **Reel**.
- Confirmed speakers stay confirmed for that event.

## Looks (per event)
A gallery of looks to pick from when creating an event; new looks can be made by copying one and changing colours.
- **TBZ Classic**: navy, gold, white. Professional (e.g. Grade 5 promotion).
- **TBZ Light**: lighter brand shades, light background, navy text (e.g. preschool / KG).
- **National Day: TBZ**: TBZ layout and QF font, official Qatar maroon (not the TBZ maroon), committee slogan.
- **National Day: State**: follows the National Day committee's own brand guide (colours, slogan).
  The official maroon value is a placeholder until checked against the committee guide.

## Video: two ways
- **Make video**: the phone plays the clip once and records it with the animated text on top (takes as long as the clip).
- **Fast option, text overlay only (PNG)**: a see-through image of the design. Post the original video in Instagram and paste
  the overlay as a sticker. Instant, no animation.

## Subtitles (phase 2)
- **Transcribe** button with language: Auto-detect / Arabic / English.
- Model per clip: **Fast** (~80 MB once, about real time) or **Accurate** (~250 MB once, slower, better Arabic).
  Runs on the phone, free, offline after download.
- Lines are editable text boxes; the iPhone keyboard microphone works for corrections.
- Bilingual: spoken language transcribed; the other language via **Translate with ChatGPT** (copy, then paste back).
  Display: Arabic line above English line.
- Burned into the exported video.

## Platforms (phase 3)
Instagram Story (9:16), Post (4:5) and Reel (9:16) are in phase 1. One central list of platform sizes, durations and safe zones. Capture framing and templates read from it,
so adding TikTok / YouTube Shorts / X is a data change, not a rebuild.

## Phases
1. **Structure**: portal home, events, plan, planned/unplanned stories, Coverage/Speaker, speakers, ChatGPT copy-paste, Back/Home navigation, clear progress while making videos. The Phone check page is removed.
2. **Subtitles**: transcription, editing, translation via ChatGPT, burned-in captions.
3. **Camera and platforms**: in-app camera with live template overlay; more platform sizes.

## Media consent

The people feed (v3) reads the school's consent tracker inside Google and adds two columns to each student:
**Consent** (`public`, `school`, `class`, `none`, `pending`, `unknown`) and **External media** (yes/no).
Students are matched by Qatar ID, or by name and grade when the QID is missing. Parent names, emails and phone
numbers never leave Google.

- **Picker:** every student shows a consent badge.
- **Stories:** Instagram is public, so a piece that tags a student without `public` consent can't be made. The
  app says who it is and why, and the student can be removed with ✕. Consent is read live from the latest list
  download, not from when the student was added.
- **Media consent screen** (`#/consent`): a summary bar, classes filtered by *No reply* / *Limited or declined* /
  *All*, and a class page that lists students by consent level.
- **Reminders:** a class page can ask the feed to email the families that haven't answered (`action=remind`).
  The first call is a preview: how many families, how many were reminded recently and skipped, how many have no
  email, and the email text. The second call (`send=1`) sends one bilingual email per family from the account
  that deployed the script. A family gets at most one reminder every 3 days, recorded in the script's properties.

## Privacy mode: fetch, use, close

Settings › *Don't keep linked people lists on this phone*. When it's on, people from linked lists are kept only
in `sessionStorage` while the app is open. They are fetched again from Drive each time the app opens, and the
offline note says so when there's no connection. Lists added from a file, and people already added to events,
are still saved.

## Certificates
- One locked design in `cert.js`, two frames: **School** (TBZ: navy/gold, light line pattern, turquoise and yellow accents) and **Official** (QF standard: white, QF green, QF logo, qf.org.qa).
- Kinds: Appreciation, Kafu, Akhlaquna, Academic excellence, Achievement/winner, Participation, Parent appreciation, Completion (official), Partner thanks (official), Custom. Kinds only change the wording; the layout never changes.
- Bilingual: English left, Arabic right. A single language is centred. Each campaign has an occasion, a reason for everyone, an optional place or rank, and per-person overrides. Parents print as "Parent of …" unless their own name is added.
- Print: **School** is exact A4 at 200 dpi, with nothing near the edge (print at 100%, "Actual size"). **Print shop** is A4 plus 3 mm bleed and crop marks at 300 dpi.
- Signers are entered in the app. Signature pictures stay in this phone's IndexedDB (`sigs` store), never in the repo or Drive.
- Every issued certificate gets a serial (YYMM-XXXXX). It is logged to the "TBZ PR – Certificate Register" Sheet in Drive through the feed (`doPost` action `certlog`). It waits in a queue while offline. Register & reports counts certificates by kind and by person, for Akhlaquna and excellence nominations.
- ChatGPT: the prompt contains roles and "what they did", not names, unless "first names" is ticked.

## External relations
- Home → External relations → Entities register (the Drive Sheet "TBZ PR – External Entities Register") and Opportunities (engagements).
- Status: Not contacted → Contacted → In conversation → Relationship established → Active partner (or Paused). Activities are counted from the engagements logged against the entity.
- Edits go back to the Sheet through the feed (`doPost` action `entity`). A copy is kept on the phone, and edits made offline are queued.

## Work: requests, follow-ups and hubs

- **Home** is grouped into hubs: My work, Events, Content & publications, Procurement & stock, Partnerships & media, Certificates, People & consent, Settings. Tasks, Social and Media consent are reached from inside the hubs.
- **One request register** (`db.requests`) for everything that moves through other people. Each type has its own stages and a documents checklist: procurement (need → SLT → PRF → Director/DocuSign → PUE → quotes/evaluation → PO → delivery → WCC/delivery note → stock), cash imprest, food & hospitality, event approval (PUE/NCC), design or branding review, and general follow-up.
- Each stage is "with me" or with a role. **My work** has three tabs: With me, Waiting on others (grouped by person, with nudges due) and Closed.
- **Nudge ladder** for a stage that sits with someone else: email → second email → WhatsApp → call → meet → escalate to leadership. One step every N working days (Fri/Sat off, set in Settings). Each step is logged. People per role are kept on the phone (Who's who) and never in the repo.
- **Procurement** works out the PUE lead time from the estimated value (≤50k: 25 working days, ≤100k: 40, ≤250k: 50, ≤500k: 75, plus delivery) and shows the latest date to submit. It also has PRF item lines to copy, a Scope of Work drafted with ChatGPT, MR and PO numbers, and suppliers taken from the entities register. Closing a request can add its items to **Stock**, which has in/out movements and an inventory CSV.
- **Stories inbox**: staff use `submit.html`, a bilingual form with photos that sends to the PR WhatsApp, tagged `#PUE Edunation`. I paste the message into the inbox, approve it, polish or translate it with ChatGPT, and tick outlets (Edunation, newsletter, social, website, yearbook, annual report). **Edunation** batches the approved stories as CSV or an email draft and marks them as sent.
- **Linked folders & sheets** for each hub are kept on the phone. They can be imported in Settings from the Drive file "TBZ PR portal links" (JSON).

## Original certificate designs

The existing designs (Kafu, Quran, Math Day, Appreciation, QF generic) are kept as separate templates next to the locked standard design.

- The artwork is a blank PNG or JPG exported from the original file. It is stored in IndexedDB on the phone, never in the repo.
- Sliders place the name, class line, reason, date and signature.
- A campaign picks either the standard design or one of these originals.
- The page is A4 and follows the artwork's orientation. Print-shop mode adds bleed and crop marks.

## Detours, context and templates

- **Detours:** from a request you can start something that doesn't exist yet: "➕ New event" in the event list, or "+ New supplier in the register". The app opens the new event or supplier and keeps a banner, "Started from …", on every page until you tap "Back to it". You then return to the request with the new item linked; the event's school carries over too. The trail lives in sessionStorage (this session only, last 5). The event details screen also has a "Save and go back to the request" button.
- **Events** now have a school and "created by" (prefilled with My name from Settings).
- **Information for this request:** paste text, open a file (Word .docx including tables, Excel, CSV, text or .eml; PDFs are copy-and-paste), or search Gmail and Drive through the feed (v5 `action=search`: 6 emails and 6 files, short excerpts, nothing stored by the script). You tick what to keep. Kept items stay on the phone with the request (up to 4,000 characters each).
- **Fill with ChatGPT:** the prompt contains the request plus only the kept items, and asks for JSON. The answer is shown field by field (current value struck out, proposed value below). Fields that are already filled stay unticked, except route, tender and need-by. You apply what you tick.
- **SOW & PRF:** the request holds the SOW's variable parts: objective, scope of services, timeline and "completed…". Deliverables come from the items. A clause library (taken from past TBZ SOWs) adds standard lines in one tap.
  - **Create SOW in Drive / Create PRF in Drive** (feed v5 `makeDoc`): copies the master Google Doc or Sheet into the request's folder and fills it in. The files are named `SOW_TBZP_<title>` (TBZP, TBZM or TBZ by school). If the request has no folder, one is created under the year's requests folder.
  - **Manual path:** "Copy SOW text", "Copy PRF lines" (pasted at cell C15), and "Copy master SOW/PRF" (the Google /copy link).
  - The master links are kept on the phone (Settings, or the masters key in the links file), never in the repo.

## Open points ("To clarify") and request import

- **Templates keep their format.** The SOW and PRF come from the entity's own templates and are not redesigned. Only a few sections change per request (title, objective, scope, items, timeline, PRF header), and those are the ones discussed with leadership.
- **Open points** sit on a request: section or item ("Item 6", "Timeline", "Route (PO / cash)"), the question, and the role who must answer. Mark a point answered and record the decision, or reopen it. Answered points stay listed underneath.
- **Follow-ups carry the questions.** The nudge emails and WhatsApp messages list the open points for the person the request is waiting on. "Ask …" on a request emails one role all their open points. In My work → Waiting on others, "To clarify, by person" sends each person one email covering all their open points across requests.
- **ChatGPT fill** can propose open points (things the sources leave undecided). They are shown with the other proposed fields and only added if ticked.
- **Import requests:** Settings → Linked folders & sheets takes a requests file (`{events:[…], requests:[…]}`) as well as the links file, pasted or picked from Files/Drive. Events and requests already on the phone are skipped. Role labels only in these files; names are added on the phone.

## v1.11–1.12: version history, photography, year events, Communicate, projects

- **Version history.** `VERSIONS` in app.js is the release log, newest first. The home hero shows the current version (top right, links to `#/versions`) and a "what's new" card until it is dismissed. Add an entry with every release.
- **Year events.** These are imported from a Drive JSON file (`events` array), built from the PUE events calendar and the TBZ events-only calendar. Each event has an `owner` (primary / middle / both leadership), a focal person (name, email and phone, entered on the phone), `sowDue`, audience, VIP and calendar notes. Events in the next 60 days with no focal get a task (`tf_<eventId>`). The task closes once a focal is named.
- **Prep pack.** Starts the event's requests with `prep` keys: `prf` (procurement, SOW objective pre-filled), `approval`, `food` and `media`. Social posts use the event's ChatGPT plan.
- **Communicate (`#/comms`, home card).** Pending items, each with the people involved and a drafted email:
  - focal to ask for
  - focal to brief (cc leadership)
  - open points by person
  - photo packs not collected
  - project milestones that ask for input
  "Done for now" snoozes an item for 7 days.
- **Official school photography.**
  - The company roster (Name, Class, Student ID, Sitting ID, Parent email, Status) is matched to the people lists by name; unmatched names are added to their class.
  - The roster stays in `shoot.ro` on the phone only.
  - Packs: `shoot.pk[personId] = {recv, notified, how, reminded, col:{at, by, rel, how, staff, sig}}`.
  - Parent notices (photos ready, collect at reception, uncollected) go by BCC email, or are shared.
  - Reception desk (`#/shoot/:id/desk`): search by name, ID or sitting ID; hand over with a signature canvas. Signatures are stored in IndexedDB (`sigs`) and never leave the phone.
  - The collection log exports as CSV.
- **Projects (`#/projects`).** Standard 2026–27 templates: annual report, yearbook, Primary monthly letter, Middle newsletter, photo/video, social, alumni & legacy, partnerships, corporate gifts and PR store. Each has requirements and dated milestones.
  - Milestones marked `ask` show in Communicate.
  - Projects with a `feed` count stories-inbox entries tagged for that outlet, by month and school.
- **Stock categories.** `gift`, `store` (price, sales), `giveaway` and `other`, with a minimum level for reorder.
- **PRF.** The Director stage accepts an approval email or DocuSign.

## v1.13: Community (talents and occasions)

- **Talents register.** `db.talents`, kept on the phone only. Covers students, staff, parents and alumni with a talent or a success beyond school.
  - Fields: area, level (School → Olympic / world) and permission (`public`, `internal` or `private`).
  - Achievements (`wins`): `upcoming` gets a good-luck message; `result` gets a congratulation. A public post or newsletter entry is offered only when permission is public and, for students, media consent allows it.
  - Posts go to the stories inbox, tagged for social, newsletter, yearbook and annual report.
- **Occasions.** `db.occasions`: wedding, new baby, family graduation, achievement, new role, Hajj/Umrah, welcome, farewell, get well and condolence.
  - Each has a bilingual message template and gestures: message, card, flowers, gift (taken from corporate gifts stock), visit, and a public post.
  - Get well and condolence are private: no post option.
- **Communicate.** Lists occasions within 7 days ahead or 21 days past that are not done, good-luck messages due within 7 days, and results not yet congratulated.

## v1.14: calendar and content planner

- **Built-in year calendar.** `docs/calendar-2026-27.json` is public data: titles, dates, owner, audience and priority only. It holds 40 events, including QND, and 31 term dates.
  - `loadYearCalendar()` merges it once per `ver`. It adds missing events and fills empty fields, never overwriting edits.
  - Internal details (VIP, SOW due date, calendar notes) still come only from the Drive import, which now also fills empty fields on existing events.
- **Calendar (`#/calendar?m=YYYY-MM&f=primary|middle|posts&d=YYYY-MM-DD`).**
  - A month grid with priority dots and post dots; holidays and exams are shaded.
  - An agenda for the month or for the chosen day.
  - A next-30-days summary.
  - `evFlags` marks: back-to-back events (same owner, within 1 day), same-day events (PR coverage), busy weeks (3 or more events within 3 days), and events during exams or holidays.
- **Content planner (`#/planner`, `#/post/:id`).** `db.posts` uses the columns of the TBZ Content Calendar sheet.
  - Status flow: idea → planned → production → ready → scheduled → posted, plus on hold.
  - A post cannot be marked ready without consent (when students or parents are featured) and a caption. A date is needed to plan or schedule.
  - Each format has its own production checklist.
  - Standard posts per event: save the date (−5 days), day-of stories, highlights (+1), reel (+2), Facebook cross-post (+3).
  - Import the sheet as xlsx (Idea Bank and Content Calendar tabs) or csv. Export by copying tab-separated rows or as a CSV.

## v1.15: one capture box, Today, and six areas

**Why.** By v1.14 the home page had 15 tiles, and several screens could be reached from two or three places: Communicate (a card and a tile), Projects, Calendar, the planner and photos. Capture lived three levels down in Tasks. The new structure gives each screen one home area, and one place to put anything in.

- **Home** has the capture box, then Today (top 5, `#/today` for all), then six areas, the capture log and settings.
- **Areas.** Each screen belongs to one area, and Back returns to it. Links in context stay (for example an event's prep pack opens its posts in the planner).
  - My work (`#/track`): requests with me and waiting, tasks, the capture log.
  - Calendar & events (`#/hub/events`): calendar, events, approval, purchases for events, food, imprest.
  - Content & publications (`#/hub/content`): planner, studio, stories inbox, Edunation, design review, projects.
  - Relations & community (`#/relations`): entities, opportunities, media, community (talents and occasions), Communicate.
  - Procurement & stock (`#/hub/procurement`).
  - School services (`#/hub/services`): photography, certificates, people lists, media consent.
- **Capture.** The same box appears on home, in Tasks and in the log (`capBoxHtml`, `wireCapBox`).
  - `capKinds(text)` scores keyword rules and suggests one of: task, request (with `capReqType`), event, post, engage, occasion (with `capOccType`), talent or note. Text with no match defaults to a note.
  - `capDate` reads today, tomorrow, weekdays, "next week", "in 3 days", "15 Dec" and d/m dates.
  - `capWho` takes the first name that is not a common word. `capTitle` strips filler words.
  - One tap creates the item with `capSave` and adds a `db.log` entry `{id, at, text, kind, title, due, ref:[kind,id], href}`. The confirmation offers Open and Undo.
  - Several lines can be saved one item per line. Messy dictation can go to ChatGPT (`capPrompt`, which asks for no student full names). The answer is pasted back as `{items:[{kind,…}]}`.
- **Capture log (`#/log`).** Filter by kind and open items. `logStatus` reads the status live from the item it created. A note can be turned into a task, request, event, post or opportunity later, or ticked off.
- **Today.** `actionables()` is ranked by weight and covers:
  - overdue, today, tomorrow or urgent tasks;
  - requests at my step (higher weight when past the PUE lead time);
  - nudges due;
  - messages to send (one row for Communicate);
  - posts not ready within 3 days;
  - events within 14 days with prep missing;
  - late project milestones;
  - new staff stories and opportunities not yet routed;
  - notes from the last 14 days.
- **Sheet (feed v6, `action: 'log'`).** The script creates "TBZ PR – Capture log" in the user's Drive, with a Log tab and a Today tab.
  - Log rows are upserted by ID.
  - Today is rewritten at each sync.
  - The app sends only changed rows (`logSig`), 2.5 s after a capture, on boot and when back online. A feed older than v6 shows an upgrade hint.
  - CSV export is the fallback.

## v1.16: laptop layout and handover

- **Laptop.** Above 900 px wide, the page is up to 1040 px wide and tiles are in three columns (four for small tiles). The same app, link and features work on both.
- **Handover (Settings → Move to another device).**
  - `handoverData()` saves the whole `db` as `TBZ PR handover YYYY-MM-DD.json`. The phone's share sheet can save it to Drive.
  - Loading the file on another device replaces that device's data. The in-memory `db` is swapped before saving, so no pending save can bring the old data back.
  - Left out for privacy: people from the linked lists (they reload from the feed), parent emails from photo rosters (a device keeps its own), signatures and fonts (IndexedDB).
  - Rule: carry on only on the device that loaded the file last.

## v1.17: stories by voice

- **One component.** `aiCardHtml` and `wireAI` give a box to speak or type into, an optional count, one ✨ button, and a one-tap "Paste the answer".
  - What you say is saved on the item (`ev.description`, `st.aiNote`), so it survives the trip to ChatGPT.
  - "Paste the answer" reads the clipboard. A pasted answer that ends with `}` is applied by itself.
  - 🎤 buttons (English, Arabic) appear where Web Speech exists; otherwise the keyboard microphone is used.
- **Optional direct mode.** With an OpenAI API key in Settings, `askAI` calls the chat completions API (JSON mode) and the answer is applied directly. On error it falls back to opening ChatGPT.
  - The key stays on the device. It is removed from the handover file and kept when a file is loaded.
- **Where it is.**
  - Event → "Describe it → stories" (`planView`, `planPrompt2`): count 1, 3, 5, 8, 10 or 15; "coming up: plan it" or "already happened: write it"; an optional focus. Stories are added, or replace the ones not done.
  - Story → "Say what happened" at the top (`storyPrompt`).
  - Carousel → "Say what it is about" (`carouselPrompt`, `applyCarousel`): 3, 5, 7 or 10 slides. Photos already on a slide stay there.
  - Social posts (no event) → "Describe it → several pieces", using the quick event.
  - The capture box also gets the 🎤 buttons.
- Every prompt asks for no student full names.

## v1.18: photo sorter (on the device only)

- **Privacy.** Media is read with canvas in the browser. Originals (`or_<id>`) and 320 px thumbnails (`th_<id>`) go into IndexedDB `tbz-story`, store `media` (DB version 3). Nothing is uploaded. Batches (`db.batches`) are left out of the handover file.
- **Features per item** (`mediaFeatures`), from the photo or from a video frame about a third in:
  - a 9×8 difference hash (64 bits);
  - an RGB 4×4×4 histogram;
  - a 16×16 grey grid;
  - Laplacian variance (sharpness) and mean brightness.
- **Sorting** (`sortBatch`):
  - Duplicates: hash distance ≤ 4, histogram distance < 0.05 and grey difference < 2. The larger copy is kept and the other hidden. Burst shots are not duplicates.
  - Groups: average linkage on 0.55 × hash/64 + 0.45 × histogram distance. The threshold is 0.22, 0.30 or 0.40 (small, normal or big groups). Groups keep arrival order.
  - ★ marks the best of each group: relative sharpness, plus resolution, minus an exposure penalty.
- **Picks:** carousel (max 20, photos only), story, post, reel or skip. ✨ Auto-pick takes the best photo per group for the carousel (topping up to 10 from big groups) and the best video per group (a reel if over 15 s, otherwise a story).
- **Make** creates pieces in the batch's event, or in the quick event. Each piece gets `mediaRef`, and the batch note goes in as `aiNote`.
  - Story and carousel screens load `mediaRef` from IndexedDB when opened.
  - "Save the picks to Photos" shares the originals.
- **Bringing media in:** WhatsApp → Media → Select → Share → Save, then pick them in the app. On a laptop, drag and drop.

## v1.19: WhatsApp shortcut, groups and Drive folders

- **Groups.** The batch source can be "Athar (Primary teachers)" or "Inspired (Middle teachers)". Choosing one sets the batch's school to Primary or Middle.
- **Teacher's message.** "📋 Paste the teacher's message" puts the clipboard into the batch note in one tap. The note feeds the captions.
- **Getting photos in from WhatsApp.** An iPhone web app cannot appear in the share sheet. The sorter screen therefore has set-up steps for an iOS shortcut, "Send to TBZ PR". It asks Athar or Inspired, saves the media to the album "PR Inbox – Athar" or "PR Inbox – Inspired", and shows a notification. The user then adds that album in the sorter. Media stay on the phone.
- **Drive upload (only when asked).** Each batch has a "Save to Google Drive" card.
  - The folder name is `YYYY.MM.DD_TBZP|TBZM|TBZ_<event or batch name>` (`driveName`). The date is the event date, otherwise the batch date. The name can be edited.
  - Scope is all items or only the picks. Files are named `<folder>_NNN.<ext>`.
  - Uploads are sequential, through feed v7 (`mediaFolder`, then `upload`), with base64 bodies. Files over 35 MB are skipped.
  - An item that is already uploaded (`i.up`) is not sent again. The script also skips a file name that already exists in the folder.
  - The parent folder comes from Settings → "Drive folders for photos": one each for Primary and Middle. Without it, the script uses its `MEDIA_ROOT` property, or creates "TBZ PR – Event photos".
- **No automatic posting.** Posting to Instagram stays manual, by decision.

## v1.20: daily photo triage (`#/triage`)

- **One way in, every day.** Home → 📸 Photo triage, and Today shows "N photo sets to triage". The picker brings in the day's media. Everything is read on the device (IndexedDB, same as the sorter).
  - A photo already triaged is skipped by its signature (`size|time taken`, `db.triSeen`, last 6000).
- **Time taken** (`takenAt`):
  - JPEG: EXIF DateTimeOriginal (0x9003), else DateTime (0x0132).
  - MOV/MP4: the `mvhd` creation time, searched in the first 256 KB and the last 4 MB.
  - Otherwise: the file's lastModified, with the item flagged `tg` (shown as "?" and "without a time taken").
- **Sets:** sorted by time and split at a gap over 30 minutes (`db.prefs.triGap`) or at a change of day. Each set is a photo batch with `tri: { step }`, so the sorter still works on it (picks, groups).
- **Steps** (`TRI`): check → school → name → upload → content → write → post → mark → done (or skipped).
  - **Check:** "Is this one event?" Tap a photo to split there, join with the next set, or leave it out (the app forgets it; Photos untouched).
  - **School:** Primary (TBZP), Middle (TBZM) or Whole school (TBZ).
  - **Name:** typed or spoken. Events within a day are offered as chips. Folder `YYYY.MM.DD_TBZx_Name` (`triFolder`), dated by the time taken.
  - **Upload:** every item, duplicates included, because all of them will be deleted from the phone.
    - Files are named `<folder>_NNN.ext` in time order. Files over 35 MB are listed to add by hand (a tick "I added the big ones by hand" allows going on).
    - Then `triVerify` reads the folder back (feed v8 `listFolder`) and compares each file's name and size with the phone. A file that is missing or a different size loses `up`, so it is sent again.
    - With a v7 script, the upload receipts are the check, and the app says to update.
  - **Content?** Yes, Later or No.
    - Yes: makes an event for the set (if none was chosen), auto-picks, then "What happened?" (`planPrompt2`, mode done). The written stories get the picked photos (videos for reels and stories), plus an optional carousel of the best photos. A post record (`db.posts`) is set to ready.
    - Later: a post idea that links the Drive folder.
  - **Post:** "I posted it" / "I scheduled it" (date and time optional) / "Later". Sets the post status and date. Posting itself stays manual.
  - **Mark:** "✓ N of N are in Drive: safe to delete" only when every file checked out.
    - **Mark in Photos** opens `shortcuts://run-shortcut?name=TBZ Mark uploaded&input=text&text=<from-1s>|<to+1s>|<count>`, in local time.
    - The user's shortcut finds photos taken in that window and adds them to the album "✅ Uploaded – safe to delete". It shows the count to compare. The user deletes from the album.
    - The app never deletes photos from the phone.
  - **Done:** frees the app's own copies (`triFree`). Originals used by pieces are kept; with "Later", all are kept.
- **Feed v8:** `listFolder` returns `{ name, url, files: [{ name, size }] }`, and `upload` also returns `size`.

## v1.21: universal inbox and the approved AI assistants

- **Feed v9, `inbox`:** Gmail search `after:<since> -in:spam -in:trash -in:sent -in:chats -category:promotions -category:social`, at most 150 threads, at most 14 days back. Read only: nothing is marked or moved. Each message becomes `{ id, thread, at, src, from, subject, snip (400 chars, quoted lines and signatures removed), link, unread, invite }`.
  - **Outlook mail** comes through the user's Outlook rule ("Forward to" the work Gmail, so a single Gmail filter can stop it going to Spam). `parseForward` reads the original From / Sent / To / Cc / Subject block. "Sent:" marks it as Outlook (`src: 'Microsoft'`), and the real sender and subject replace "FW:".
  - **Teams:** the sender mentions teams.microsoft. **Drive:** comments-noreply or drive-shares. **Calendar:** invitation subjects.
- **Feed v9, `share`:** text from the iPhone shortcut "Send to TBZ" is stored in the Google Sheet "TBZ PR – Shared inbox" and returned by `inbox` with `src: 'Shared'`.
  - The shortcut takes the Shortcut Input, or else the clipboard, and POSTs JSON `{ key, action: 'share', text }` to the feed URL.
  - The app shows the URL and key with copy buttons, inside the set-up steps only.
- **App (`#/in`):** `db.mail`, at most 800 items. Each item is `new`, `later`, `filed` or `done`.
  - **Checking:** `pullInbox` runs on start and when the app comes back to the screen (at most every 10 minutes), or on "Check now". It asks only for mail since the last check, minus 2 minutes, and skips ids it already has.
  - **Suggested kind** (`mailKind`):
    - Calendar or invitation → event.
    - No-reply, newsletter or thank-you mail → FYI. "👁 N FYI → done" clears these in one tap.
    - A vague subject with no date → Review. This makes a task "Review: <subject>" due today, with the Gmail link.
    - Otherwise the capture rules (`capKinds`).
  - **Filing** uses `capSave`, so everything is in the capture log with its status.
  - The Today list shows "N to sort", and home has an Inbox row.
- **AI** (`AI_APPS`): Gemini (default) and Copilot are the approved assistants; ChatGPT is not approved for school data. `openAI` copies the prompt and opens the chosen assistant. Every "ChatGPT" label in the UI now shows the chosen one. The OpenAI key and direct answers only apply when ChatGPT is chosen.
