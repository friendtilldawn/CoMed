# CoMed deck format (`comed-deck`, version 2)

A CoMed deck describes one **course** (a system, e.g. Neurologi) with its **subtopics** (e.g. Stroke),
each subtopic's **roadmap** of topics in study order (e.g. Stroke iskemik → Stroke hemoragik), and the
**cards** in each topic. Notes, guidelines and videos can ride along.

It comes in two shapes, and CoMed's importer recognises both by their content:

| File | What it is |
|---|---|
| `something.json` | The deck as plain JSON. Images can point at files already on the server (`/media/…`). |
| `something.comed` | A zip holding `deck.json` and a `media/` folder. Cards refer to images as `media/ecg.png`. |

Go to **Import** in CoMed, pick the file, check the preview, then press **Import**. **Course → Export** gives
you the same format back, so you can back a course up, share it, edit it (by hand or with an AI), and
import it again.

## Example

```json
{
  "format": "comed-deck",
  "version": 1,
  "course": { "id": "neurologi", "name": "Neurologi", "emoji": "🧠" },
  "subtopics": [
    {
      "id": "stroke",
      "name": "Stroke",
      "emoji": "⚡",
      "roadmap": [
        {
          "id": "stroke-iskemik",
          "title": "Stroke iskemik",
          "cards": [
            { "id": "si-01", "category": "definition",
              "front": "Definisi **stroke** menurut WHO?",
              "back": "Defisit neurologis fokal/global **mendadak**, >24 jam atau menyebabkan kematian." },
            { "id": "si-02", "type": "cloze", "category": "treatment",
              "front": "Alteplase dalam {{c1::4,5 jam}} sejak onset, dosis {{c2::0,9 mg/kgBB}}." }
          ]
        }
      ]
    }
  ]
}
```

A longer example with notes, a guideline, a video, an HTML card and an image is in
[`example-deck.json`](example-deck.json). The Import page offers the same file to download, minus the image, so it imports cleanly as plain JSON.

## Fields

**Top level**: `format` (`"comed-deck"`), `version` (`1` or `2`), `course`, `subtopics`, `quiz`.

Version 2 (CoMed 1.7.1) adds `unit` and lets questions and guidelines move to another topic; see [Updating](#updating). Version 1 files still import. An older CoMed refuses a version 2 file, because it would copy the moved questions instead of moving them.

**course**
| Field | Required | Notes |
|---|---|---|
| `id` | recommended | Stable id. Importing a file with the same course id again updates that course (if you can edit it) instead of making a new one. |
| `name` | yes | e.g. "Neurologi" |
| `emoji` | no | One emoji. If missing, CoMed picks one from the name. |
| `color`, `description` | no | `color` as `#RRGGBB`. |

**subtopics[]**: `id`, `name` (required), `emoji`, `color`, `description`, `notes`, `resources`, `videos`, `roadmap`.

**roadmap[]** (topics, in study order): `id`, `title` (required), `kind` (`disease` · `skill` · `physiology`), `skdi` (`4A` · `4B` · `3A` · `3B` · `2` · `1`), `unit`, `description`, `notes`, `resources`, `videos`, `cards`. If `skdi` is left out, a card tag like `SKDI::4A` or `skdi-3b` sets it (the highest level found). With the SKDI study rule on, topics are ordered 4 → 3 → 2 → 1 inside each section.

`unit` is the section label on the roadmap (the dark pill, e.g. "Hipertiroid"). Neighbours with the same `unit` share one label. `""` means no label. If `unit` is left out, an existing label stays, except when the item moves to another topic.

**cards[]**
| Field | Required | Notes |
|---|---|---|
| `id` | recommended | Stable id, so editing a card and re-importing updates it and keeps everyone's progress. |
| `type` | no | `basic` (front/back) or `cloze`. Guessed from the text if left out. |
| `front` | yes | Question, or the cloze text with `{{c1::answer}}`, `{{c2::…}}`. One card is made per number. |
| `back` | basic cards | Answer. |
| `extra` | no | Shown after the answer (explanation, source). |
| `format` | no | `md` (default, Markdown) or `html`. HTML is cleaned before it is shown. Cards saved from CoMed's own editor are `html`. |
| `category` | no | `definition` · `clinical` · `investigation` · `treatment` · `redflag` · `other` · `physiology`. New cards are taught in this order, physiology last. If left out, it's guessed from `tags`. |
| `tags` | no | List of words, e.g. `["high-yield", "UKMPPD"]`. |

**notes[]**: `{ "kind": "full" | "summary", "title": "…", "body": "Markdown" }`. One of each kind per subtopic or topic.

**resources[]**: `{ "kind": "guideline" | "textbook" | "journal" | "other", "title", "organization", "year", "url", "description" }`.

**videos[]**: `{ "title", "url", "description" }`. YouTube links play inside CoMed.

## Quiz (optional)

`quiz` is a list of quiz topics for the course's Quiz tab:

```json
"quiz": [
  { "id": "q-stroke", "name": "Stroke & TIA", "emoji": "⚡", "skdi": "3B",
    "questions": [
      { "id": "q1", "type": "mcq",
        "stem": "Laki-laki 62 tahun … **Tata laksana yang paling tepat adalah…**",
        "options": ["Aspirin", "Alteplase IV 0,9 mg/kgBB", "…", "…", "…"], "answer": "B",
        "explanation": "Why B is right …", "cards": ["si-02"], "notes": ["Stroke iskemik"] },
      { "id": "q2", "type": "blank",
        "stem": "Skor risiko stroke setelah TIA adalah skor ______.",
        "answers": ["ABCD2", "ABCD²"], "explanation": "…" }
    ] }
]
```

`type` is `mcq` (2–5 `options`, `answer` as a letter or 0-based number) or `blank` (`answers`, any of which counts). `cards` are card ids from this file or course (or CoMed card numbers); `notes` are note titles in the course. Re-importing updates questions with the same `id`.

A quiz topic can also say which course topic it belongs to: `"topic": "stroke"` (that topic's `id` from `subtopics`, or its name). Once that topic's roadmap is finished, the app suggests this quiz.

Add `"free": true` to a topic, a subtopic (roadmap entry) or a quiz topic to open it to people previewing a course that needs a code (see *Free preview* in the README). Leave it out to keep what the course already has; `"free": false` closes it again. Exports include it.

Add `"endless_only": true` to a quiz topic to make it a **question bank for endless mode**: it doesn't appear on the quiz map, never has to be passed to unlock anything, and can't be played as a starred run; its questions are simply mixed into endless mode (which still opens once every regular quiz topic has 1★). Editors see these banks in a list under the quiz map, and can switch the setting in the quiz topic's edit window.

**Quiz-only files.** The Quiz tab's *Import questions* takes a file with just the quiz: `{"quiz": [...]}` or the bare list `[...]`. It goes into that course; nothing else changes.

## Updating

- Items are matched by `id` first, then by name (subtopics, topics) or identical front text (cards).
- Matching items are updated; new ones are added; anything in the course that isn't in the file is left alone.
- **Reorganising.** Keep the `id`s and put items where you want them: a roadmap item under another subtopic, a card under
  another roadmap item, a question under another quiz topic, a guideline (same `url`) on another item. They move, with
  everyone's progress and answers. To split something, keep the old `id` on one part and give the others new ones.
- Subtopics and quiz topics take the order of the file. Ones that aren't in the file stay right after the one they followed.
- Question ids only have to be unique inside their quiz topic, but a question can only move if its id is unique in the file.
- Review progress belongs to the card, so it survives updates.
- Images: in a `.comed` file, put them in `media/` and write `![ECG](media/ecg.png)` (Markdown) or
  `<img src="media/ecg.png">` (HTML). PNG, JPG, GIF, WebP and MP3/M4A/OGG/WAV audio are accepted. CoMed
  remembers the names per course, so a later `.json`-only update can still say `media/ecg.png`.

## Limits

Up to 20,000 cards and 50 MB per JSON file; a `.comed` file can hold up to 500 MB.
