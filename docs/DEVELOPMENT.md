# CoMed developer guide

How CoMed's code is organised, how to run it on your own computer, and how to change it safely.

`README.md` covers what the app does and how to deploy it. `docs/comed-deck.md` covers the deck file format. This file covers the code.

> **Which version this describes:** CoMed 1.9.1 (26 December 2026, database schema 7). [Section 13](#13-what-changed-in-181-and-190) lists what the last two versions changed.

## Contents

1. [Overview](#1-overview)
2. [Names: screen, code and database](#2-names-screen-code-and-database)
3. [Run it on your computer](#3-run-it-on-your-computer)
4. [Project map](#4-project-map)
5. [Backend](#5-backend)
6. [Database](#6-database)
7. [How the main features work](#7-how-the-main-features-work)
8. [API map](#8-api-map)
9. [Frontend](#9-frontend)
10. [Recipes](#10-recipes)
11. [Testing](#11-testing)
12. [Release and deploy](#12-release-and-deploy)
13. [What changed in 1.8.1 and 1.9.0](#13-what-changed-in-181-and-190)
14. [Troubleshooting](#14-troubleshooting)

---

## 1. Overview

CoMed is one Docker container. A Python server answers the API and also serves the built React app. All data lives in one folder, `/data`.

```
Browser (React app)
   │  /api/...  JSON, login cookie "ms_session"
   │  /media/... images and audio inside cards
   ▼
FastAPI server (backend/app, port 8000 in the container, 8484 on the NAS)
   ├── routers/        one file per feature area
   ├── tick()          once a minute: reminders and streak alerts
   ▼
/data
   ├── comed.db        SQLite: users, courses, cards, progress, messages
   ├── media/          images and audio used in cards, chats and profiles
   ├── files/          PDFs and other uploaded documents
   └── tmp/            short-lived files during imports and backups
```

| Part | Built with |
|---|---|
| Backend | Python 3.12, FastAPI, uvicorn |
| Database | SQLite (WAL mode, foreign keys on), FTS5 for search |
| Spaced repetition | `fsrs` package |
| Frontend | React 19, React Router 7, Vite 8, plain JavaScript and CSS |
| Card and note rendering | `marked` (Markdown), `DOMPurify` (cleans HTML), `pdfjs-dist` (PDF reader) |
| Notifications | Web Push through `pywebpush` |
| Hosting | GitHub Actions builds the image, ghcr.io stores it, TrueNAS runs it |

**Run only one server process.** The study rules cache and the message rate limit are kept in memory, so a second uvicorn worker would have its own, different copy.

## 2. Names: screen, code and database

This is the easiest thing to get wrong. The words on screen were renamed, but the code kept the old ones.

| On screen (EN / ID) | Example | In the code and database | In deck JSON |
|---|---|---|---|
| Course / Kursus | Neurologi | `courses` | `course` |
| **Topic** / Topik | Stroke | **`systems`** | `subtopics[]` |
| **Subtopic** / Subtopik | Stroke iskemik | **`topics`** | `roadmap[]` |
| Card / Kartu | | `cards` | `cards[]` |
| Quiz topic | Stroke & TIA | `quiz_sets` | `quiz[]` |
| Question | | `questions` | `questions[]` |
| Package / Paket | Paket Stase Mayor | `bundles` | |
| Role tag | Dokter Muda | `stage_tags`, `users.stage` | |

So when code says `topic_id`, it means a **subtopic** on screen, and the page at `/systems/12` shows a **topic**. Don't rename these in the code: old deck files and links depend on them.

## 3. Run it on your computer

You need Python 3.12 or newer, Node.js 22 and Git.

**First time**

```bash
git clone https://github.com/friendtilldawn/comed.git
cd comed

# backend
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

# frontend
cd ../frontend
npm ci
```

**Every time**, in two terminals:

```bash
# terminal 1: API on port 8000, restarts when you save a .py file
cd backend
source .venv/bin/activate
DATA_DIR=./data COMED_NOTIFY=0 uvicorn app.main:app --reload
```

```bash
# terminal 2: website on port 5173, refreshes when you save
cd frontend
npm run dev
```

Open <http://localhost:5173>. The first visit asks you to create an admin account. Vite passes `/api` and `/media` on to port 8000.

- These commands are for Linux and macOS. In Windows PowerShell, activate with `.venv\Scripts\Activate.ps1`, and run `$env:DATA_DIR='./data'; $env:COMED_NOTIFY='0'` before `uvicorn app.main:app --reload`.
- `DATA_DIR=./data` keeps test data in `backend/data`, which Git ignores. Without it the server tries to use `/data`.
- To start again from nothing, stop the server and delete `backend/data`.
- For the interactive API docs, add `COMED_API_DOCS=1` in front of `uvicorn` and open <http://localhost:8000/api/docs>. They're off by default.

**Test with real data:** download a backup in the app (Admin → Overview), save it as `backend/data/comed.db`, and start the server. Images and PDFs will be missing because the backup only holds the database. That file contains everyone's emails and messages, so delete it when you're done.

### Environment variables

| Variable | Default | What it does |
|---|---|---|
| `DATA_DIR` | `/data` | Where the database and files live |
| `STATIC_DIR` | `/app/static` in Docker | Where the built website is |
| `TZ` | `Asia/Jakarta` | Default time zone for users |
| `COMED_NOTIFY` | `1` | `0` turns off reminders and streak alerts |
| `COMED_API_DOCS` | off | `1` turns on the API docs at `/api/docs` |
| `PORT` | `8000` | Port inside the container |
| `PUID`, `PGID` | `568` | User the app runs as (TrueNAS `apps`) |

Other server settings (site name, sign-up mode, study rules) are saved in the database and changed in the Admin panel.

## 4. Project map

```
backend/app/
  main.py            starts the app, serves the website, link previews, reminder loop
  db.py              database schema, upgrades, connections
  common.py          settings, study rules, login, SKDI, categories, dates, search index
  perms.py           who can see and edit each course
  progress.py        roadmap: locked / available / completed, progress numbers
  scheduler.py       FSRS wrapper: next review date
  apkg.py            Anki .apkg importer
  deck_json.py       CoMed deck format: detect, check, import, export
  notify.py          inbox, Web Push, reminder schedule
  notify_copy.py     everything Kome says
  seed.py            starting courses and the sample subtopic
  quiz_seed.py       starting quiz topics
  migrate_v5.py      one-time upgrades for schema 5 and 6
  emoji_guess.py     picks an emoji from a name
  throttle.py        limits sign-in, sign-up and join-code attempts
  routers/           the API, one file per area (see section 8)

frontend/src/
  App.jsx            all page addresses
  context.jsx        login, language, toasts, theme, useLoad
  api.js             fetch wrapper
  i18n-dict.js       every interface text, English and Indonesian
  render.js          Markdown / HTML / cloze to safe HTML
  theme.js           colours, accents, custom themes
  util.js            small helpers
  styles.css         all styling
  pages/             one file per page or group of pages
  components/        shared pieces

frontend/public/     icons, service worker (sw.js), app manifest
docker/entrypoint.sh fixes /data ownership, drops root, starts uvicorn
.github/workflows/   builds the Docker image
```

## 5. Backend

### A typical endpoint

```python
@router.patch("/courses/{course_id}")
def update_course(course_id: int, data: CourseIn,
                  user=Depends(get_current_user),
                  con=Depends(get_db, scope="function")):
    c = require_view(con, user, course_id)          # 404 if they can't see it
    if not is_course_manager(user, c):
        raise HTTPException(403, "forbidden")       # a code, not a sentence
    con.execute("UPDATE courses SET title=? WHERE id=?", (data.title, course_id))
    return {"ok": True}                             # get_db commits for you
```

Rules the whole backend follows:

- **Always write `Depends(get_db, scope="function")`.** This saves the data before the response is sent. Without `scope`, the browser's next request can run before the save.
- **Don't call `con.commit()` in endpoints.** `get_db` commits at the end and rolls back if there's an error.
- **Check permission first,** using `perms.py`.
- **Errors are short codes** like `"name_required"`. The frontend translates them through `err_name_required`.
- **Use `?` for values in SQL.** Only table and column names written in the code may go in with an f-string.
- **Times are whole seconds since 1970** (`now()`). Study days are text dates (`2026-12-22`).
- **Update the search index** with `index_item`, `index_card` or `unindex_item` when you add, edit or delete searchable content.

### Login

- Passwords are hashed with scrypt and a random salt per user.
- Logging in creates a random token, valid for 60 days. The browser gets it in the `ms_session` cookie; the database only stores its SHA-256 hash.
- `get_current_user` returns the user or a 401. `require_admin` also returns 403 for non-admins.
- With **See as a regular user**, `get_current_user` returns an admin with `is_admin=0`, so ordinary permission checks apply automatically.

### Permissions (`perms.py`)

| Course visibility | Who can open it | Who can always edit it |
|---|---|---|
| `private` | Owner, admins, anyone added as a member | Owner, admins |
| `public` | Everyone if joining is `open`; otherwise members | Owner, admins |
| `featured` | Same as public | Admins only |

`join_policy` is `open`, `code` or `closed`. Anyone else can be granted a permission: `cards`, `quiz`, `notes`, `guidelines`, `videos`, `members` or `copy`. Grants go to a person, a group (`editor`, `members`) or a role tag, and are stored in `course_grants`.

| Use this | To check |
|---|---|
| `require_view(con, user, course_id)` | They can open the course |
| `require_edit(con, user, course_id, "quiz")` | They have that permission |
| `view_topic`, `edit_topic`, `view_system`, `edit_system` | The same, starting from a subtopic or topic id |

A course someone can't see returns **404, not 403**, so nobody can find out that it exists.

Personal notes, files and videos have `private_to` set to their owner's id. **Any new query on `notes`, `resources` or `videos` must handle `private_to`,** or it will leak them, including to admins.

### Settings

`user_settings(user)` combines three layers; later ones win:

1. `DEFAULT_SETTINGS` in `common.py`
2. the person's own choices (`users.settings`, JSON)
3. the study rules an admin set for the whole server (`STUDY_RULE_KEYS`)

## 6. Database

There are 44 tables plus the search index. The main ones:

```
users ──< course_members >── courses ──< systems ──< topics ──< cards
  │                             │         (Topic)   (Subtopic)    │
  │                             ├──< quiz_sets ──< questions      │
  │                             └──< notes, resources, videos     │
  └──────────────< card_progress, review_log >────────────────────┘
```

| Area | Tables |
|---|---|
| Accounts | `users`, `sessions`, `signup_invites`, `invite_redemptions`, `stage_tags` |
| Courses | `courses`, `course_members`, `course_grants`, `course_join_codes`, `course_code_redemptions`, `bundles`, `bundle_courses` |
| Content | `systems`, `topics`, `cards`, `notes`, `resources`, `videos`, `deck_media` |
| Study progress | `card_progress`, `review_log`, `user_topics`, `study_time`, `rotations` |
| Quiz | `quiz_sets`, `questions`, `question_attempts`, `quiz_runs` |
| Personal and reports | `highlights`, `card_reports` |
| Social | `friendships`, `blocks`, `messages`, `chat_groups`, `chat_group_members`, `group_messages`, `together_sessions`, `together_answers`, `together_results` |
| Notifications | `notifications`, `notify_state`, `push_subscriptions` |
| Server | `meta` (settings, schema version, push keys), `themes`, `search_index` |

Good to know:

- `card_progress` has one row per person per card. **No row means the card is new to them.**
- `review_log` keeps every answer. Streaks, XP and undo are worked out from it.
- `course_id` on notes, resources and videos is filled in by database triggers.
- Deleting a course, topic or subtopic also deletes everything inside it, including people's progress.

### How upgrades work

`init_db()` runs on every start:

1. Creates any missing tables from `SCHEMA`.
2. Adds any missing columns.
3. Runs one-time data changes if the saved `schema_version` is older than `SCHEMA_VERSION`.

| Change | What to do |
|---|---|
| New table | Add `CREATE TABLE IF NOT EXISTS` to `SCHEMA` |
| New column | Add a line to the `(table, column, type)` list in `init_db()` |
| Rewriting existing data | Raise `SCHEMA_VERSION`, add `if version < N:` with your function |

Three traps:

- **A new column marked `NOT NULL` needs a `DEFAULT`,** or SQLite refuses to add it.
- **An index on a new column can't go in `SCHEMA`.** That runs before the column exists, so existing servers fail to start. Create the index after the column is added.
- **A brand-new database skips the `version < N` steps.** If new servers need that data too, also add it to `seed.py`.

There's no downgrade. Take a TrueNAS snapshot before releasing a database change.

## 7. How the main features work

### Learning new cards: `GET /api/study/learn`

1. Picks a subtopic: the one asked for, or the next one in your focus courses. Without a focus, the active course comes first, then the person's own course order.
2. Inside a course, the highest SKDI level goes first (4, then 3, then 2 and 1).
3. Sorts new cards by category: definition, clinical, investigation, treatment, red flag, other, physiology.
4. Returns one batch (7 by default), limited by the daily new-card limit.

### Reviewing: `GET /api/study/review` and `POST /api/study/answer`

- The queue holds cards that are due in joined courses, or only in the focus courses if there's a focus. Cards still being learned come first; the rest are shuffled.
- Answers are 1 Again, 2 Hard, 3 Good, 4 Easy. `scheduler.py` passes them to FSRS, which returns the next date.
- The card's earlier state is saved in `review_log.prev`. **Undo** restores it, for up to an hour.
- A card is **mature** at 21 days' stability. After 8 lapses it's a **leech** and gets starred.
- **Drill** answers are logged but never change the review schedule.

### Roadmap (`progress.py`)

A subtopic is complete when none of its non-physiology cards are new. That opens the next one. Empty subtopics never block the path. It turns gold when at least 80% of its cards are mature.

### Quiz (`routers/quiz.py`)

- A run uses every question in the quiz topic, in a fixed order. The best run counts.
- 3★ is 100%, 2★ from 70%, 1★ from 50%. The rule is in `stars_for()`.
- A quiz topic opens when all earlier ones that have questions have at least 1★. Endless mode opens when all of them do.
- Fill-in answers ignore capitals, spaces, punctuation and accents.

### Days, streaks and XP

- A study day starts at 04:00 in the person's own time zone. Use `study_date()` and `day_start_ts()`, never the server's date.
- A streak counts days in a row with at least one card or quiz answer, drills included.
- XP per answer: Again 1, Hard 2, Good or Easy 3, plus 5 for a new card. A correct drill answer gives 1.
- Study time is reported every 30 seconds while someone is active, and stops 5 minutes after their last action. The server limits what it accepts.

### Importing

`POST /api/import` accepts `.apkg`, `.json` and `.comed`, and recognises them by content, not file name. With `dry_run=true` it does the import, collects the numbers for the preview, then rolls back.

| | Anki `.apkg` | CoMed deck |
|---|---|---|
| Code | `apkg.py` | `deck_json.py` |
| Matches existing cards by | Anki's `guid` and card number | `id`, then name or identical front text |
| Saved as | HTML, card type `anki` | Markdown or HTML |
| Importing again | Updates cards, keeps progress | Same |

Importing never deletes cards that are missing from the file.

**Deck file versions:** 1.7.1 reads versions 1 and 2. Version 2 files can move items to another topic, so older versions refuse them with "This deck needs a newer CoMed (2)". Details are in `comed-deck.md`.

### Notifications

`tick()` in `notify.py` runs once a minute and checks each person's local time. `notify()` saves to the inbox and sends a push to their devices, except in *Do not disturb*. After five ignored reminders it pauses until they study again. Push only works over HTTPS (or on localhost).

## 8. API map

There are 208 operations. The complete list, with every field, is at `/api/docs` on your computer (start the server with `COMED_API_DOCS=1`). Use this table to find the right file.

| File in `routers/` | Handles | Main addresses |
|---|---|---|
| `auth_routes.py` | Sign-in, sign-up, own account, user admin, backup | `/api/auth/*`, `/api/me`, `/api/users`, `/api/admin/backup` |
| `courses.py` | Courses, joining, codes, members, permissions, leaderboard | `/api/courses/*`, `/api/join-codes/*`, `/api/join-by-code` |
| `content.py` | Topics, subtopics, notes, guidelines, videos, images, search | `/api/systems`, `/api/topics`, `/api/notes`, `/api/resources`, `/api/videos`, `/api/media`, `/api/search` |
| `cards.py` | Create, edit, paste and bulk-change cards | `/api/cards/*`, `/api/topics/{id}/cards` |
| `study.py` | Learn, review, drill, undo, Home, statistics, rotations | `/api/study/*` and others |
| `quiz.py` | Quiz topics, questions, runs, endless mode | `/api/quiz-sets/*`, `/api/questions/*`, `/api/quiz-runs/*` |
| `importer.py` | Import and export | `/api/import`, `/api/courses/{id}/export` |
| `reports.py` | Reported cards, "Cards to fix" | `/api/reports`, `/api/cards/{id}/report` |
| `highlights.py` | Personal highlights | `/api/highlights` |
| `timing.py` | Study time | `/api/time` |
| `bundles.py` | Packages and focus | `/api/bundles`, `/api/focus` |
| `social.py` | Status, profiles, friends, blocks, direct messages | `/api/people`, `/api/friends`, `/api/blocks`, `/api/messages`, `/api/presence` |
| `groups.py` | Group chats: members, messages, system lines | `/api/groups/*` |
| `together.py` | Do together: start, play, cancel, chat streaks | `/api/together/*`, `/api/together-options` |
| `notifs.py` | Inbox and push | `/api/notifications`, `/api/push/*` |
| `admin.py` | Overview, server settings, themes, invites, role tags, Discover order, sales | `/api/admin/*`, `/api/themes` |

Status codes: `400` bad input, `401` not signed in, `403` not allowed, `404` missing or hidden, `413` file too large, `429` too fast.

## 9. Frontend

### A typical page

```jsx
export default function MyPage() {
  const { t, errorText } = useT()
  const toast = useToast()
  const { data, error, loading, reload } = useLoad(() => api.get('/api/courses'))

  const save = async () => {
    try {
      await api.post('/api/courses', { title: 'Neurologi' })
      toast(t('saved'))
      reload()
    } catch (e) {
      toast(errorText(e), 'error')   // turns the error code into a sentence
    }
  }
  if (loading) return <Spinner />
  // ...
}
```

| Need | Use | From |
|---|---|---|
| Signed-in user, server settings | `useAuth()` | `context.jsx` |
| Translated text | `useT()` → `t('key')` | `context.jsx` |
| Small pop-up message | `useToast()` | `context.jsx` |
| Load data | `useLoad(fn, deps)` | `context.jsx` |
| Call the API | `api.get / post / patch / put / del / form` | `api.js` |
| Buttons, windows, tabs, form fields | `Modal`, `Tabs`, `Field`, `ConfirmButton`… | `components/ui.jsx` |
| Count study time on a page | `useStudyClock(kind, courseId)` | `components/studyClock.js` |

Rules:

- **All interface text goes in `i18n-dict.js`,** in both `en` and `id`.
- **Card, note and question HTML must go through `render.js`.** It removes dangerous code. Never put raw content into `dangerouslySetInnerHTML`.
- **Use colour variables** such as `var(--brand)`, `var(--surface)` and `var(--ink)`. Fixed colours break dark mode and custom themes.
- **Check phone, tablet and desktop.** Below 900 px the side menu becomes a bottom bar.
- **Wrap `localStorage` in `try/catch`** when you save to it. Keys start with `ms_`.

There's no live connection. Open chats refresh every 4 seconds, the chat list every 15, and online status every 45.

The service worker only shows notifications. It doesn't store the app, so CoMed needs a connection to work.

## 10. Recipes

### Add a field to courses

This example adds a one-line `motto`. The same steps work for most tables.

1. **Column**: in `db.py`, add to the list inside `init_db()`:

   ```python
   ("courses", "motto", "TEXT"),  # one line shown under the course title
   ```

2. **API**: in `routers/courses.py`, add the field to `CourseIn`:

   ```python
   motto: str | None = None
   ```

   Then save it in `update_course`, before the `visibility` part:

   ```python
   if data.motto is not None:
       con.execute("UPDATE courses SET motto=? WHERE id=?", (data.motto.strip()[:120] or None, course_id))
   ```

   Reading needs no change, because courses are loaded with `SELECT c.*`. To set it while creating a course, also add it to the `INSERT` in `create_course`.

3. **Text**: in `i18n-dict.js`, add to `en` and `id`:

   ```js
   course_motto: 'Motto',
   ```

4. **Form**: in `CourseForm` (`pages/Courses.jsx`), add `motto: v.motto` to `body`, and this field:

   ```jsx
   <Field label={t('course_motto')}><input value={v.motto || ''} onChange={set('motto')} maxLength={120} /></Field>
   ```

5. **Show it** where you want: `{c.motto && <p className="muted small">{c.motto}</p>}`

6. **Copies and exports**: decide whether `copy_course` and `deck_json.py` should carry it. They only copy fields they name.

### Common small changes

| Change | Where |
|---|---|
| Interface wording | `frontend/src/i18n-dict.js` |
| What Kome says | `backend/app/notify_copy.py`; keep the `{placeholders}` |
| Star percentages | `stars_for()` in `routers/quiz.py` |
| XP amounts | `XP_SQL` in `routers/courses.py` |
| Default settings | `DEFAULT_SETTINGS` in `common.py` |
| Mature and leech limits | top of `scheduler.py` |
| Accent colours | `ACCENTS` in `theme.js` |
| Category order | `CATEGORIES` in `common.py` and in `util.js` |
| Emoji guessing | `RULES` in `emoji_guess.py` |

### Add an API file

Create `routers/myfeature.py` with `router = APIRouter(prefix="/api")`, import it in `main.py`, and add `app.include_router(myfeature.router)` next to the others.

### Add a page

Create it in `pages/`, then add a `<Route>` in `App.jsx`. Put it inside `<Route element={<Layout />}>` to get the menus, or outside for full screen.

## 11. Testing

There are no tests in the GitHub repository yet. This one is a good start. It creates a course, studies a card, and checks that a private course stays hidden.

Save it as `backend/tests/test_smoke.py`:

```python
"""Run from backend/:  python tests/test_smoke.py"""
import os
import sys
import tempfile

os.environ["DATA_DIR"] = tempfile.mkdtemp()  # must be set before importing the app
os.environ["COMED_NOTIFY"] = "0"
sys.path.insert(0, ".")

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


def ok(r, code=200):
    assert r.status_code == code, (r.status_code, r.text[:300])
    return r.json()


with TestClient(app) as admin, TestClient(app) as bob:
    ok(admin.post("/api/auth/setup", json={"username": "boss", "password": "secret123", "seed_outline": False, "seed_demo": False}))
    ok(admin.patch("/api/admin/site", json={"registration": "open"}))
    ok(bob.post("/api/auth/register", json={"username": "bob", "password": "secret123", "email": "bob@example.com"}))

    course = ok(admin.post("/api/courses", json={"title": "Neurologi"}))["id"]
    topic = ok(admin.post("/api/systems", json={"course_id": course, "name": "Stroke"}))["id"]
    subtopic = ok(admin.post("/api/topics", json={"system_id": topic, "name": "Stroke iskemik"}))["id"]
    ok(admin.post("/api/cards", json={"topic_id": subtopic, "front": "Q", "back": "A", "category": "definition"}))

    queue = ok(admin.get(f"/api/study/learn?topic_id={subtopic}"))["cards"]
    assert len(queue) == 1
    res = ok(admin.post("/api/study/answer", json={"card_id": queue[0]["id"], "rating": 3, "mode": "learn"}))
    assert res["state"] in ("learning", "review")

    ok(bob.get(f"/api/courses/{course}"), 404)  # a private course must look like it doesn't exist

print("ok")
```

Run it:

```bash
cd backend
pip install httpx            # needed for tests only
python tests/test_smoke.py   # prints "ok"
```

You may see a deprecation warning about `httpx`. It's harmless.

**Check that both languages have the same texts:**

```bash
cd frontend
node --input-type=module -e "
import { DICT } from './src/i18n-dict.js'
const [en, id] = [DICT.en, DICT.id].map((d) => new Set(Object.keys(d)))
console.log('missing in id:', [...en].filter((k) => !id.has(k)), 'missing in en:', [...id].filter((k) => !en.has(k)))"
```

**Before each release:**

- [ ] `python tests/test_smoke.py` prints `ok`
- [ ] `npm run build` finishes without errors
- [ ] The server starts with a copy of the real database, if the database changed
- [ ] You looked at the change on phone and desktop width, in light and dark, in both languages
- [ ] You tried it as a regular user, not only as admin

## 12. Release and deploy

```
your computer ──git push──> GitHub ──Actions──> ghcr.io/friendtilldawn/comed:latest ──pull──> TrueNAS
```

**1. Work on a branch**, so unfinished work never reaches the server:

```bash
git switch main && git pull
git switch -c my-feature
# edit, test
git add -A
git commit -m "Add course motto"
git push -u origin my-feature
```

**2. Merge into `main`** when it's ready, with a pull request on GitHub or:

```bash
git switch main
git merge my-feature
git push
```

Only pushes to `main` and tags starting with `v` build an image.

**3. Wait for the green check** in the Actions tab.

**4. Snapshot the dataset** on TrueNAS if the database changed.

**5. Update the app** in the TrueNAS shell, then stop and start it on the Apps page:

```bash
sudo docker pull ghcr.io/friendtilldawn/comed:latest
```

**Going back:** each build from `docker-publish.yml` also gets a `sha-xxxxxxx` tag. Put an older tag in the app's `image:` line to run it. If the newer version changed the database, restore the snapshot too.

**One workflow builds the image:** `.github/workflows/docker-publish.yml`, for amd64 only.

**Backups:** the download in Admin → Overview only holds the database. PDFs and images are in `/data/files` and `/data/media`, so TrueNAS snapshots of the whole dataset are the real backup.

## 13. What changed in 1.8.1 and 1.9.0

### 1.9.1 (26 December 2026)

| Area | Change | Affects section |
|---|---|---|
| Roadmaps | `usePathTop()` in `PathView.jsx` measures the first stop's label and leaves enough room above it, so a tall label (Start, a long name, SKDI, stars, score) no longer sticks out of the top of the quiz or learning map. | 9 |
| Quiz map | Locked quiz topics look like locked subtopics (grey bubble, lock, grey label); topics without questions yet are greyed too. SKDI chips and stars beside locked stops turn grey on both maps. | 9 |

### 1.9.0 (26 December 2026)

| Area | Change | Affects section |
|---|---|---|
| Group chats | New tables `chat_groups`, `chat_group_members` (with `last_read_id` for unread counts) and `group_messages` (`kind` text / system / together). New `routers/groups.py`. Outsiders get 404 for everything about a group. `/api/social/counts` adds group unread messages to `unread`. | 6, 8 |
| System lines | Stored as `{"event": ..., ...}` in `meta` (groups and direct messages); the app words them with the `sys_<event>` strings, so each reader sees their own language. | 9 |
| Direct messages | `messages` gains `kind`, `together_id` and `meta`. Only text messages can be unsent. The thread returns the chat's `streak` and active `together`; polling with `after` also returns `together_updates` so cards refresh. | 8 |
| Do together | `together_sessions` (chat key `g:<id>` or `u:<lo>:<hi>`, fixed `item_ids`, `participants` snapshot, `status`, `done_day`), `together_answers` (first answer counts) and `together_results`. New `routers/together.py`. One active session per chat (409 `together_active`); only the starter cancels; done when every participant still in the chat has finished; the starter leaving a group cancels it. Everyone must pass `can_open` (course member, or previewer on a free item) when it starts and when they answer. | 7, 8 |
| Streaks | A chat's streak counts consecutive `done_day`s, using the reader's time zone for "today". Quiz answers in a session also go into `question_attempts`, so they count towards personal streaks and goals. | 7 |
| Frontend | `components/Together.jsx` (card, picker, `/together/:id` play screen); `pages/Messages.jsx` handles `/messages/g/:gid`, new group and group info. | 9 |

### 1.8.1 (26 December 2026)

| Area | Change | Affects section |
|---|---|---|
| Free preview | `systems`, `topics` and `quiz_sets` gain `free_preview` (0/1). Editors set it with `free_preview` on the existing create/update endpoints, or `"free"` in deck files. | 6, 7 |
| Access | New helpers in `perms.py`: `view_topic_free`, `view_system_free`, `view_card_free`, `view_or_free`, `row_is_free`, `set_is_free`, `free_topic_ids`. They return `(course, previewing)`; `previewing=True` means a non-member on a free item. Use them instead of `require_view` wherever a previewer may read a free item. | 5 |
| Where free items open | Topic and subtopic pages, the cards list, one card, Learn and Review scoped to a free topic or subtopic, answer and skip, flag and hide, card reports (not editing), highlights, notes, note PDFs, guideline files, course materials (free items only), quiz topic, runs, practice, answers and finish. | 7 |
| Never for previewers | Joining: `_ensure_member` is skipped when previewing, so studying a free card never joins the course. Course-wide items, endless mode, drills, personal items and editing stay member-only. Answer links (cards, notes) under a free question only list free items. | 5, 7 |
| Pages | `GET /api/systems/{id}` returns the whole free topic with `free: true`, or a locked roadmap where free subtopics carry `free: true` and a real status. `GET /api/courses/{id}` returns `free: {topics, subtopics, quiz}`. The course quiz preview returns real status for free quiz topics plus `free_sets`. | 8 |

## 14. Troubleshooting

| Problem | Likely cause |
|---|---|
| `Permission denied: '/data'` when starting locally | `DATA_DIR=./data` is missing |
| Page loads but every request fails | The backend in terminal 1 isn't running |
| `no such column` when an existing server starts | An index on a new column was put in `SCHEMA` (section 6) |
| Saved data is missing in the very next request | `scope="function"` is missing on `get_db` |
| The screen shows a word like `course_motto` | That key isn't in `i18n-dict.js` |
| The error message is always the general one | No `err_<code>` text for that error |
| A new card or note doesn't show up in search | The code didn't update the index. Rebuild it from Admin → Overview |
| Colours look wrong in dark mode | A fixed colour instead of a variable |
| Notifications can't be turned on | Not on HTTPS, or on iPhone not opened from the Home Screen |
| "This deck needs a newer CoMed (2)" when importing | The app is older than 1.7.1. Update it (section 12) and check `/api/health` |
| TrueNAS can't pull the image | The package is private, or the image name has capital letters |
| TrueNAS still runs the old version | The build hasn't finished, or the app wasn't restarted after `docker pull` |

Logs: the TrueNAS Apps page, or `sudo docker logs <container name>` (find the name with `sudo docker ps`).
