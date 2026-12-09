# CoMed

<img src="frontend/public/icon.svg" width="72" alt="CoMed comet logo">

A self-hosted study app for clinical rotations (koas). Flashcards with spaced repetition, a Duolingo-style path through each system, notes, guidelines and YouTube videos — in one place, running on your own TrueNAS.

The interface switches between **Bahasa Indonesia** and **English**. Notes and cards can stay in Bahasa.

![CoMed logo, sign-up and home](docs/preview-comed.png)
![Home, system path, study-from-zero reading, and quiz](docs/preview.png)
![Discover, course leaderboard, a custom theme in night-shift mode, and appearance settings](docs/preview-v2.png)

## What's inside

**Studying**
- **Study from zero ("Belajar dari nol")**: read 5–10 cards (adjustable) with question *and* answer shown, then the same batch is quizzed back. Cards you miss come back before the batch ends.
- **Spaced repetition (FSRS)**: the same algorithm family modern Anki uses. Again / Hard / Good / Easy with the next interval shown on each button. Undo, star, suspend, and leech detection (cards you keep forgetting get flagged).
- **High-yield drill**: quick-fire questions filtered by category (red flags, treatment, diagnosis & tests…), weak cards or starred cards. Drills don't change your review schedule, so they're safe the night before an exam.
- **Card categories built for rotations**: Definition & criteria · Clinical features · Investigations · Treatment · Red flags · Other · Physiology. New cards are taught in that order, so **physiology comes last** (toggle in Settings).

**Courses (like Duolingo)**
- Content is grouped into **courses** → systems → topics → cards. Each person has an **active course** (switch it from the course page). Reviews still cover every course you've joined, so nothing falls behind.
- **Featured courses** come from you, the admin (the "provider"). They're official and anyone can join. Mark one as **auto-join** and every current and future account gets it, like the built-in *Kurikulum Koas*.
- **Private courses**: anything a user creates or imports is visible only to them.
- **Public courses**: a user can share their course. It shows up under *Shared by the community* in **Discover**, where others can join it, but only the owner can edit it. Anyone can also **make their own copy** of a course to edit freely.
- **Discover** page: featured courses, community courses, your courses, search, plus buttons to create a course or import an .apkg as a new course.
- **Leaderboards (opt-in)**: in each shared course, members choose to show their XP, cards learned, mastery and streak. There's a weekly and an all-time view. XP is 1–3 per answer (by grade), +5 per new card learned, +1 per correct drill answer. Your row is visible only to you until you opt in. You can set a default in Settings → Privacy, and the admin can switch leaderboards off for the whole server.

> **Privacy note:** private courses hide cards, notes, PDFs and search results from other users. But images and audio inside cards are served by an unguessable link to any signed-in user who has that link. Don't put identifiable patient photos in cards.

**Admin panel** (`/admin`, admins only)
- **Overview**: users, weekly activity, courses by visibility, card count, storage used, backup download, search re-index.
- **Users**: add, reset passwords, delete, and set roles. Roles are **User** (can make their own courses), **Editor** (can also edit featured courses) and **Admin**. The only way to make someone an Editor or Admin is to change their role here.
- **Courses**: every course on the server, including private ones. Change visibility (private / public / featured), toggle auto-join, or delete.
- **Themes**: build custom themes for everyone. Pick 10 colours for light and for dark mode, a font and corner style, with a live preview.
- **Server**: server name (shown in the menu and browser tab), sign-ups on/off, leaderboards on/off, and default language.

**Accounts**
- The sign-in page has a **Create account** tab, which is on by default. Every self-made account is a regular **User**. Promote people in Admin → Users. If you'd rather hand out accounts yourself, switch sign-ups off under Admin → Server.

**Themes**
- Every user picks **auto / light / night-shift (dark)** mode, an **accent colour** (8 presets), or any **custom theme** the admin made. Button text colour adjusts automatically so it stays readable.

**Organising**
- **Systems → topics → cards**, with a path for each system. Topics unlock in order (Duolingo-style). You can turn locking off, or open a single locked topic if a patient needs it today. Each topic node shows progress, and goes gold once ≥80% of its cards are mature.
- **Rotation mode (Stase)**: set your current rotation, link it to a system, add the exam date. Home then shows a countdown and how many new cards per day you need to finish in time.
- **Notes**: full notes and summaries for a whole system *and* for each disease. Markdown with tables, images, and callouts (`> [!REDFLAG]`, `> [!PEARL]`, `> [!NOTE]`…). There's a one-tap high-yield template (definition, diagnostic criteria, tests, DDx, management, red flags, when to refer…). Adjustable text size for reading on a phone.
- **Guidelines & textbooks**: link or upload PDFs per system/topic, tagged guideline / textbook / journal with the year. Anything 5+ years old is marked, which helps for journal-reading requirements.
- **Videos**: paste YouTube links (timestamps and playlists work). They play inside the app.
- **Library** page with every guideline and video, and **full-text search** across cards, notes, topics, guidelines and videos.

**Getting content in**
- **Anki .apkg import**: old and new Anki formats (including the zstd-compressed `collection.anki21b`), images, audio, cloze, and reversed cards. Subdecks can become topics automatically, and categories are guessed from Anki tags. Re-importing a deck updates its cards instead of making duplicates.
- **Paste many**: paste lines of `front | back | category` (tabs, semicolons and Markdown tables also work). The paste window has a **Copy prompt** button. Paste that prompt and your notes into Claude/ChatGPT, then paste the result back in.
- **First-run outline**: 20 systems plus a suggested topic outline for each, so the paths are ready to fill in. There's also a small sample topic (Acute Coronary Syndrome, based on ESC 2023). Sample content: always verify against current guidelines.

**Everything else**
- Multi-user: share one server with your study group. Progress is personal. Featured content is protected, while users fully control their own courses.
- Stats: activity heatmap, streak, 30-day retention, 14-day forecast, progress per system and per category.
- "Night shift" dark mode, mobile-first layout with a bottom tab bar, and an installable home-screen app (PWA).
- Keyboard shortcuts on desktop: `Space` reveal · `1–4` grade · `U` undo · `F` star · `←/→` while reading · `Esc` exit.

---

## Deploying on TrueNAS SCALE (24.10 or newer)

TrueNAS custom apps are Docker Compose files, but they need a **prebuilt image**. Pick one route.

### Step 0: create a dataset for the data (both options)

1. **Datasets** → select your pool → **Add Dataset** → name it, e.g. `apps/comed`, and use the **Apps** preset.
2. Make sure the dataset is owned by user/group **apps (568)**. The container also fixes this itself on start.

Everything the app stores (database, uploaded PDFs, Anki media) lives in that dataset.

### Option A: GitHub builds the image (recommended; easy updates)

1. Create a GitHub repository (e.g. `comed`) and upload this whole folder to it. The included workflow `.github/workflows/docker-publish.yml` builds the image automatically on each push, for both amd64 and arm64.
2. Wait for the **Actions** tab to show a green check. The image will be at `ghcr.io/<your-username>/comed:latest`.
3. On GitHub: your profile → **Packages** → `comed` → **Package settings** → **Change visibility → Public**. Otherwise TrueNAS can't pull it without credentials.
4. In TrueNAS: **Apps → Discover Apps → ⋮ (next to *Custom App*) → Install via YAML**. Paste the contents of `truenas-app.yaml`, replace `YOUR_GITHUB_USERNAME` and the pool name, and save.
5. Open `http://<truenas-ip>:8484`.

**To update later:** push your changes to GitHub and wait for the build to finish. Then run `sudo docker pull ghcr.io/<your-username>/comed:latest` in the TrueNAS shell and stop/start the app from the Apps page. Your data stays in the dataset.

### Option B: build directly on the TrueNAS box (no GitHub)

1. Copy this folder to the NAS, e.g. `/mnt/tank/apps/comed-src`.
2. **System → Shell** (or SSH), then:
   ```bash
   cd /mnt/tank/apps/comed-src
   # edit docker-compose.yml: set the volume path to your dataset
   sudo docker compose up -d --build
   ```
3. Open `http://<truenas-ip>:8484`.

This works, but the container won't appear in the TrueNAS Apps UI. If you prefer a UI, install **Dockge** from the TrueNAS app catalog and paste `docker-compose.yml` there.

### First run

The first visit asks you to create the **admin account** and choose whether to add the topic outline and sample topic. These go into a featured, auto-join course called *Kurikulum Koas*. Friends can create their own accounts from the sign-in page, or you can add them under **Admin → Users**.

### Upgrading from the first version

Just update the image and restart. On start-up the database upgrades itself:
- All existing systems/topics/cards move into a **featured, auto-join course** named *Kurikulum Koas* (rename it from the course page).
- Every existing user is enrolled in it, and **all progress, notes and files are kept**.
- Existing users keep their old "can edit content" flag, which now means **Editor** (can edit featured courses). Review it under Admin → Users.

Snapshot the dataset before upgrading, just in case.

**Coming from the MedStudy name?** The database file is renamed from `medstudy.db` to `comed.db` automatically on first start, and a server name still set to "MedStudy" becomes "CoMed". The Docker image is now `ghcr.io/<your-username>/comed`. Change the `image:` line of the app in TrueNAS (Apps → the app → Edit) once the new build has finished. Your dataset path stays exactly as it is.

### Backups

- Easiest: set a **periodic snapshot task** on the `apps/comed` dataset (Data Protection → Periodic Snapshot Tasks). That captures the database, PDFs and media.
- The admin can also download a consistent copy of the database from **Settings → Data → Download database backup**.
- To restore: stop the app, put `comed.db` back into the dataset, and start it again.

### Using it outside your home network

The easiest secure option is the **Tailscale** app from the TrueNAS catalog: install Tailscale on your phone too and open `http://<truenas-tailscale-name>:8484`. If you put it behind a reverse proxy with HTTPS (e.g. Nginx Proxy Manager or Tailscale Serve), the app also becomes installable to your phone's home screen. Don't port-forward it straight to the internet.

### Settings you can change (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `TZ` | `Asia/Jakarta` | Default time zone for new users (each user can change theirs) |
| `PUID` / `PGID` | `568` | User the app runs as; 568 is TrueNAS's `apps` user |
| `PORT` | `8000` | Port inside the container |

---

## Writing good cards

- **Basic**: front = question, back = answer. Markdown works: `**bold**`, lists, tables, images.
- **Cloze**: `Trias Beck: {{c1::hipotensi}}, {{c2::JVP ↑}}, {{c3::bunyi jantung menjauh}}` makes 3 cards. Hints: `{{c1::4,5 jam::batas waktu}}`.
- **Extra** field: shown under the answer. Use it for the mnemonic, the guideline and the page.
- Keep one fact per card. Lists of 6+ items are better as a cloze, or split into several cards.

**Paste format** (topic → Cards → *Paste many*):

```
Kriteria SIRS? | ≥2 dari: suhu >38/<36°C, HR >90, RR >20, leukosit >12rb/<4rb | definisi
Dosis loading aspirin SKA? | 150–300 mg oral | tatalaksana
Trias Beck: {{c1::hipotensi}}, {{c2::JVP ↑}}, {{c3::bunyi jantung menjauh}} | | redflag
```

Category words accepted: `definisi/definition`, `klinis/clinical`, `penunjang/investigation`, `tatalaksana/treatment`, `redflag/tanda bahaya`, `fisiologi/physiology`, `lainnya/other`.

## Anki import notes

- Export from Anki with **File → Export → Anki Deck Package (.apkg)**. Either the "legacy" or the new format works.
- **As a new course** (default): creates a private course. Shared root decks are stripped. If the decks are flat, they become topics in one system; if they're nested, top-level deck → system and subdeck → topic.
- **Into one of my courses**: top-level deck → system, subdecks → topic, inside a course you can edit. Systems are matched by name (Indonesian or English), so `Cardiology::…` lands in Kardiologi.
- **Into a system** / **into one topic**: for adding to something that already exists.
- Imported cards keep their HTML and media. Your Anki review history is **not** imported (progress starts fresh with FSRS).
- Very large decks (tens of thousands of cards with many images) can take a few minutes. Keep the page open.

---

## Project layout

```
backend/                FastAPI + SQLite (no external database needed)
  app/main.py           app + static frontend
  app/db.py             schema (tables are created automatically)
  app/scheduler.py      FSRS wrapper
  app/apkg.py           Anki importer (legacy + anki21b, cloze, media)
  app/progress.py       path / unlock logic and progress stats
  app/perms.py          who can see / edit each course
  app/routers/courses.py  discover, join, copy, share, leaderboard
  app/routers/admin.py  admin overview, courses, server settings, themes
  app/seed.py           systems, topic outline, sample topic
  app/routers/          auth, content, cards, study, import
frontend/               React (Vite), no UI framework; fonts bundled for offline use
  src/i18n-dict.js      all interface text, ID + EN (add strings here)
  src/pages/Study.jsx   learn-from-zero, review, drill
  src/pages/Courses.jsx discover, course page, leaderboard, course settings
  src/pages/Admin.jsx   admin panel + theme editor
  src/theme.js          theme engine (accents, custom themes, derived colours)
  src/components/PathView.jsx   the ECG-style system path
Dockerfile              multi-stage build (Node → Python slim)
docker-compose.yml      for building locally
truenas-app.yaml        paste into TrueNAS "Install via YAML"
```

**Local development**

```bash
# terminal 1
cd backend && pip install -r requirements.txt && DATA_DIR=./data uvicorn app.main:app --reload
# terminal 2
cd frontend && npm install && npm run dev      # http://localhost:5173 (proxies /api to :8000)
```

API docs are at `/api/docs` while the app is running.

## Ideas for next versions

- Course-level editors (invite a friend to co-edit your public course)
- Friend/follow lists and weekly leagues across courses
- Case-vignette (MCQ) mode for UKMPPD-style practice, linked to topics
- Lab reference values and drug-dose quick sheets pinned per system
- "Make a card from this sentence" while reading notes
- Optional AI helper (your own API key) that drafts cards from a note for you to approve
- Export a topic back to .apkg or CSV to share with friends who use Anki
- OSCE checklists per skill topic
