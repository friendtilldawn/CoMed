# Pre-production checks (Run 7.4, December 2026)

What was checked before CoMed goes to real users, what was found, and what was changed.
Re-run the backend test suites (25 of them) after any big change; `test_r15` is the security probe.

## Speed and server load

Measured on a synthetic large server: 300 users, 18,000 cards, 750,000 progress rows, 1.9 million answers
(`/tmp/ms_big`, built by a script; much bigger than a koas group). Times are server-side for one heavy user.

| Page / call | Before | After | What was wrong |
|---|---|---|---|
| Menu badge + streak (`/api/study/counts`, called on every page) | 5.6 s | 0.05 s | "Is this card in one of my courses?" was a correlated subquery, re-run for every progress row |
| Home (`/api/dashboard`) | 30.6 s | 0.56 s | same subquery, five times; topic stats recomputed per course |
| Stats page | 34.3 s | 0.13 s | same, plus 14 separate forecast queries (now one) |
| Topic page with classmates' faces | 3.3 s | 0.15 s | read the whole answer log; now reads card progress by an index |
| Leaderboard | 7.0 s | 2.8 s first, 0.1 s after | streak days read every answer row (now one row per day from study time); learned/mature counts kept for 60 s |

Also:
- **Compression**: JSON, JS and CSS are gzipped (the review queue went from 297 KB to 41 KB, a big card list from 620 KB to 13 KB). PDFs, pictures and range requests are left alone.
- **Caching**: built JS/CSS (hashed names) are cached by browsers for a year; `index.html`, `sw.js` and the manifest are always revalidated; API responses are `no-store`.
- **SQLite**: `synchronous=NORMAL` (safe with WAL), 16 MB page cache, in-memory temp tables, new indexes (`card_progress(card_id)`, `question_attempts(user_id, answered_at)`), `ANALYZE` at start and `PRAGMA optimize` every 6 hours. Without fresh statistics SQLite picked a plan 20x slower for the classmates query.
- **First load**: pages now load when first opened. The main bundle dropped from 886 KB to 582 KB (187 KB gzipped); the PDF reader (725 KB) only loads when a PDF is opened.
- One process, no extra workers: the in-memory caches and limits below assume that (it's how the image runs).

## Security

| Area | Finding | Change |
|---|---|---|
| Password guessing | No limit on login attempts | 10 wrong passwords per account or 30 per address in 15 min → wait (HTTP 429). A correct login clears the account's count |
| Account discovery | Unknown usernames answered faster (no hashing) | Login always does the same scrypt work |
| Sign-up floods | No limit | 10 sign-up attempts per address per hour |
| Join-code guessing | No limit (codes are 8 characters, so guessing was already impractical) | 20 wrong codes per person per hour |
| Imported Anki media | Any file type from an .apkg was saved and served from this site, so an `.html` file inside a deck could run as a page with the viewer's login | Only pictures, audio and video open in the browser; anything else is a download (`application/octet-stream`, attachment). SVGs are sandboxed |
| Zip bombs | A tiny .apkg could unpack to gigabytes | Card database capped at 3 GB, each media file at 200 MB after unpacking |
| Pasted media | No size limit (whole file read into memory) | 25 MB per file |
| Response headers | None | `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy`, HSTS over HTTPS |
| Content-Security-Policy | None | Scripts only from the site (the one inline theme script by hash), frames only YouTube, no plugins, no other sites framing CoMed. Checked: PDF reader, YouTube, highlights, every page as admin and user, phone and desktop |
| API map | `/api/docs` and `/api/openapi.json` were public | Off unless `COMED_API_DOCS=1` |
| Buy links (new) | — | Only `https://`, `http://`, `mailto:` or a phone number (turned into a WhatsApp link); `javascript:` and friends are refused |
| Codes CSV (new) | — | Notes starting with `= + - @` are prefixed so spreadsheets don't run them as formulas |

Checked and fine: passwords are scrypt-hashed; session tokens are stored hashed, cookies are `HttpOnly`,
`SameSite=Lax` and `Secure` over HTTPS; SQL is parameterised (the few built-up statements only use fixed column
names); card, note and quiz HTML goes through DOMPurify; search only covers joined courses and never someone
else's private notes; no secrets are in the repository (push keys are generated into the database).

**Access probe** (`test_r15`): a stranger called all 261 combinations of GET routes and private ids from someone
else's private course (cards, notes, guideline file, video, quiz, questions) and 19 write actions (edit, delete,
turn off, make codes, permissions, members, import, admin settings). Nothing leaked and nothing was allowed.
Members' private notes stayed hidden from the course owner and from admins.

## Health

- Every page crawled as an admin and a regular user, on desktop and phone sizes: no JavaScript errors, no
  server errors, no CSP blocks.
- `pyflakes` on the backend: no undefined names (a few unused imports remain; harmless).
- Fixed along the way: deck files used the resource kind "article" while the app uses "journal", so journal
  articles became "other" after an export and re-import.

## Running it

- **Image**: there were two GitHub workflows building and pushing the same `:latest` image on every push. Only
  `docker-publish.yml` is left, building for amd64 (TrueNAS); add `linux/arm64` there if ever needed.
- **Start-up**: the entrypoint now only fixes files under `/data` whose owner is wrong, instead of re-owning every
  file on each start.
- **Version**: `/api/health` reports the running version (`1.11.0`), handy to confirm TrueNAS pulled the new image.
- **Behind a reverse proxy**: uvicorn trusts `X-Forwarded-*` from any address (`--forwarded-allow-ips="*"`), which
  is right when only the proxy can reach the container. If the container port is also open on the LAN, someone there
  could fake their address for the per-address limits (the per-account limits still hold).
- **Backups**: Admin → Backup downloads a consistent copy of the database. Uploaded PDFs and media live in
  `/data/files` and `/data/media`, so also snapshot the TrueNAS dataset (e.g. daily, keep 14).
- Not built here: the Docker image itself (no Docker daemon in this environment). The frontend build, a clean
  install and the upgrade path from older databases are covered by the test suites; GitHub Actions builds the image.
