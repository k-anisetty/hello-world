# TBZ Story Studio

An iPhone web app (Safari, "Add to Home Screen") that turns event photos and videos into
on-brand Instagram stories for Tariq Bin Ziad School, using text co-written with Claude.

**Flow:** describe the event to Claude → paste the event pack into the app → shoot → pick a moment
and template → review → **Prepare story** → **Share** → Instagram → Story → post manually.

## Templates (1080×1920, Instagram safe zones respected)

| Template | Use |
|---|---|
| Cover | Opening story: logo, kicker, event title, date and place |
| Speaker | Lower third: name (pale gold), gold rule, role. EN left, AR right |
| Caption | Narration line over the moment, event name above |
| Quote | Key phrase in a navy box with speaker credit |
| Card | Full navy card with the brand pattern; no photo needed |
| Logo only | Logo bug (and optional handle) on the media |

Each template can be Bilingual, English only or Arabic only. Text animates in on video exports.

## Brand source

From *TBZ Brand Guideline – NewFont* (Drive):
- Navy `#002554` (Pantone 655C, 60%) · Gold `#BD9A5F` (Pantone 7562C, 40%)
- Secondary: Turquoise `#1ECAD3`, Yellow `#FFC629`, Cool Gray `#4C5156`, Maroon `#6F1D46`
- Typeface: **QF** (Latin + Arabic), which replaced DIN / QF Arabic
- Logo: `TBZ Final Logo Pantone.ai`, converted to transparent PNGs in `assets/`
- Name-card style follows the TBZ After Effects brand kit (pale gold `#F3E3BC` names, gold divider)

## Fonts

The QF font files are **not committed** (licensed Qatar Foundation typeface, public repo).
Either place `QF-Regular.woff2`, `QF-Medium.woff2`, `QF-Bold.woff2` in `fonts/` on the host,
or load them once on the phone via **Settings → Load QF font files** (stored on the device).

## Event pack format (what Claude writes)

```json
{
  "event":    { "titleEN": "", "titleAR": "", "kickerEN": "", "kickerAR": "", "subEN": "", "subAR": "" },
  "speakers": [ { "id": "s1", "nameEN": "", "nameAR": "", "roleEN": "", "roleAR": "" } ],
  "moments":  [ { "id": "m1", "label": "", "template": "cover|speaker|caption|quote|card|plain",
                  "speaker": "s1", "titleEN": "", "titleAR": "", "textEN": "", "textAR": "" } ],
  "caption":  { "en": "", "ar": "", "hashtags": [] }
}
```

A partial pack (for example only `"moments"`) replaces just that section.

## Notes

- Video export records in real time (a 30 s clip takes about 30 s). Keep the screen on.
- Works offline after the first load, which helps at venues with poor signal.
- Sample event: `sample-pack.json`.
