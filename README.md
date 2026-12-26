# CoMed

<img src="frontend/public/icon.svg" width="72" alt="CoMed comet logo">

A self-hosted study app for clinical rotations (koas). Flashcards with spaced repetition, a Duolingo-style path through each system, notes, guidelines and YouTube videos — in one place, running on your own TrueNAS.

The interface switches between **Bahasa Indonesia** and **English**. Notes and cards can stay in Bahasa.

![The Cardiology path with friends' faces on the bubbles, desktop and phone](docs/screens/path.png)

| | |
|---|---|
| ![Home on desktop and phone](docs/screens/home.png) | ![A review card with the answer shown, desktop and phone](docs/screens/study.png) |
| **Home**: Kome's nudge, what's due, daily goal, Socials panel | **Review**: answer shown, next interval on every button |
| ![A subtopic note on desktop and phone](docs/screens/notes.png) | ![Course leaderboard on desktop and phone](docs/screens/leaderboard.png) |
| **Notes**: per system and per disease, with callouts | **Leaderboard**: weekly and all-time, per course |
| ![Socials list with statuses on desktop and phone](docs/screens/people.png) | ![A profile with banner, status and stats](docs/screens/profile.png) |
| **Socials**: who's studying, online, away or busy | **Profiles**: photo, banner, bio and study stats |
| ![Messages with a photo and a course invite](docs/screens/messages.png) | ![Admin invites on desktop and phone](docs/screens/invites.png) |
| **Messages**: text, photos and course invites | **Admin → Invites**: single-use sign-up links |
| ![The path in night-shift mode, desktop and phone](docs/screens/path-dark.png) | ![Streak celebration and the notification inbox](docs/screens/notifications.png) |
| **Night shift**: the dark theme | **Streaks and notifications**: Kome celebrates and nags |

## What's inside

**Studying**
- **Study from zero ("Belajar dari nol")**: read 5–10 cards (adjustable) with question *and* answer shown, then the same batch is quizzed back. Cards you miss come back before the batch ends.
- **Spaced repetition (FSRS)**: the same algorithm family modern Anki uses. Again / Hard / Good / Easy with the next interval shown on each button. Undo, star, suspend, and leech detection (cards you keep forgetting get flagged).
- **Review ahead**: when nothing is due, study the cards coming up in the next 1, 3 or 7 days, soonest first (from Home or the end of a review). Handy before an exam or a day off. The cards are rescheduled from today as normal.
- **High-yield drill**: quick-fire questions filtered by category (red flags, treatment, diagnosis & tests…), weak cards or starred cards. Drills don't change your review schedule, so they're safe the night before an exam.
- **Card categories built for rotations**: Definition & criteria · Clinical features · Investigations · Treatment · Red flags · Other · Physiology. New cards are taught in that order, so **physiology comes last** (admins can turn this off in Admin → Server → Study rules).
- **Rating buttons** carry an emoji: 😵 Again · 😓 Hard · 🙂 Good · 🤩 Easy.
- **Swipe to answer** on phones and tablets: once the answer shows, swipe **left** 😵 Again, **down** 😓 Hard, **right** 🙂 Good, **up** 🤩 Easy. Tap the card to show the answer. A long answer scrolls first; the card only moves once you reach the end. A short animated guide appears the first time, and Settings → Study can turn swiping off or show the guide again.
- **Permissions** (Course settings → Permissions, for admins and the owner of a non-featured course): give each part of running a course to whoever helps with it — *Edit flashcards & roadmap*, *Edit quiz*, *Add notes*, *Add guidelines*, *Add videos*, *Manage members* and *Copy & download*. Each can go to groups (**Editors**: everyone with the Editor role; **Everyone in this course**), to role tags (e.g. everyone tagged *Dokter Muda*) and to specific people, in any mix. Admins (and the owner of a non-featured course) can always do everything. **Featured courses are read-only** for everyone else unless given a permission. When upgrading, every existing featured course gets the Editors group on cards, quiz, notes, guidelines and videos, so editors keep working until you change it.
- **Personal items ("Only you")**: on the Notes, Guidelines and Videos tabs of any course, topic or subtopic you can open (featured ones included), an *Only you* box sits under the shared items. Add your own notes (text or PDF), files (PDF, JPG, PNG, WebP, Word, PowerPoint, up to 50 MB each, or just a link) and videos. Nobody else sees them, admins included: they're left out of everyone else's lists, search, Library, course copies and downloads. You can edit or delete your own items any time.
- **Course members**: Course settings → **Members** (admins and anyone with *Manage members*), or the people button in Admin → Courses: see who's in a course, add people (search and tick several at once) and remove them. In an open course removed people can join again, so set *Who can join* to a code or closed to keep them out.
- **Copy and download** (*Make my own copy*, *Download JSON*, *Download .comed*) are for admins, the owner of a non-featured course, and anyone given *Copy & download*.
- **Leaderboard at a glance**: a small *#3 this week* chip in the course header and a top-3 strip above the topics on the Learn tab (both open the full board), plus little faces on each topic showing who has studied there lately (friends first). Only people who share their progress appear.
- **Reminders from Kome** are space-themed with a medical wink (orbit, launch countdowns, meteor showers… and the occasional code blue).
- **Personal highlights** on flashcards and quiz questions (stem, options and explanation). Only you see yours, on every device you sign in on. Select words (mouse, or long-press on touch) and pick a colour, or press **H** to use your last colour. For tablets and phones, turn on the **highlighter** (marker button in the top bar, or **H** with nothing selected) and drag a finger, pen or mouse over the words; one finger draws, two fingers still scroll. Tap a highlight to recolour or remove it (in highlighter mode a tap removes it). Highlighting over an existing highlight merges them. Swiping and tap-to-reveal pause while the highlighter is on. Highlights are saved as the words plus a little surrounding text, so they survive edits elsewhere on the card; if the highlighted words themselves are changed, that highlight disappears.
- **Flag a card** (🏳 button or `R`): anyone can **report a problem** (wrong, outdated, typo, unclear, duplicate, other, plus a note). People who can edit the course can also flag it to **edit later**. Both land in **Cards to fix** (profile menu, with a count), where editors open the card in the editor, mark it fixed or dismiss the report. The course owner, or the admins for a featured course, get a notification for each new report.
  - **Turn a card off** (top of the same window): **Hide just for me** takes it out of your own Learn and Review until you press *Show again*. People who can edit the course can also **Turn off for everyone** (with an optional reason), which takes it out of everyone's studying, due counts and roadmap progress until it's turned back on. Turned-off cards are listed at the top of **Cards to fix** with *Turn back on*, and show as *Turned off* in the card list.
- **Skip until tomorrow** (⏩ button or `S`): the card leaves this session and comes back on the next study day. A due card's date moves to tomorrow; a new card stays new but is left out of Learn until then. Its memory data doesn't change.

**Courses**
- **A course is a system** (Neurologi, Kardiologi, Obsgin, Bedah…). Inside it are **topics** (Neuroanatomi, Stroke, Infeksi, Degeneratif…), and inside each topic is the **roadmap** of subtopics (Stroke iskemik, Stroke hemoragik…) with their cards. Stats show progress **by course**.
- Each person has an **active course** (switch it from the menu or the course page). Reviews still cover every course you've joined, so nothing falls behind.
- **Featured courses** come from you, the admin (the "provider"). They're official and anyone can join. Mark one as **auto-join** and every current and future account gets it, like the built-in *Kurikulum Koas*.
- **Private courses**: anything a user creates or imports is visible only to them.
- **Public courses**: a user can share their course. It shows up under *Shared by the community* in **Discover**, where others can join it, but only the owner can edit it. Anyone can also **make their own copy** of a course to edit freely.
- **Discover** page: search, **Featured** courses, then **Joined** (the courses you're in), then courses **shared by the community**, plus buttons to create a course or import an .apkg as a new course. Joined courses leave the Featured and Community lists. Everyone can **Arrange** their own Joined section; that order is also used in the course switcher and on Home. The order of Featured and Community is set by admins and editors only (**Discover order & categories**, in Discover or Admin → Courses). There they can also make **categories** for Featured courses (for example *Preclinical* and *Clinical*, or *Internal medicine* and *Major rotations*): each has a name in Indonesian and English, they're dragged into order, and each featured course gets one from a dropdown. Discover then shows Featured courses under those headings, with any course without a category under *Other*. Deleting a category keeps its courses featured. Community courses are *most joined first* until someone picks *My order*.
- **Selling access** (course settings → *Who can join* → *Selling access*, when joining needs a code): a **price** ("Rp 79.000"), a **Buy** button that goes to a payment page, an order form, an email or a WhatsApp number (written as 0812…, it opens a chat with a ready message), and a Markdown **What's inside**. People previewing the locked course see a sales card on top of the Learn tab (what's inside, counts of topics, subtopics, cards, quiz questions, notes and guidelines, the price, *Buy* and *I have a code*), the price on the Preview bar and in Discover, and the Buy button in the Unlock pop-up. Payment happens wherever the link goes; then send the buyer a code. For sales batches, make up to **200 codes at once** (one per buyer, with a note), **download all codes as CSV**, and see a summary (redeemed, unused, made, joins per week for 8 weeks) above the code list.
- **Who can join** (public and featured courses, in the course's settings tab or Admin → Courses): **Anyone**, **With a code**, or **Closed**. With a code (or Closed), people who aren't members can still **preview** the course: its topics, each topic's roadmap of subtopics, the quiz roadmap, and how many cards, notes, guidelines and videos there are, all shown locked. Opening anything (a subtopic, Learn, a note, a quiz topic) brings up the **Unlock** pop-up, which asks for a **join code**; the right code joins them and opens the course on the spot. Card text, notes, files, videos and questions are never sent to someone previewing. The owner (or an admin) makes codes in the course's settings tab or from **Codes** in Admin → Courses: single-use or up to 100 uses (or no limit), an expiry (1 / 7 / 30 / 90 days or never), a note saying who it's for, and up to 50 at once (e.g. one single-use code per student, with *Copy all*). The list shows how many times each code was used and by whom; cancel any code at any time. People can type a code on the course page, or use **Have a code?** in Discover, which takes them straight to the right course. A code's link (`/discover?code=ABCD-2345`) fills it in for them. Closed keeps current members and lets no one new in. A course invite sent in Messages gets past a code but not a closed course.
- **Free preview** (courses that need a code): editors can open parts of the course to everyone previewing it. Tick *Free preview* on a topic (all its subtopics plus the topic's notes, guidelines and videos), on a subtopic (its cards and items; there's also a quick **Free** button per subtopic in Manage), or on a quiz topic. Previewers see a green **Free** tag on those items. They can Learn and Review free cards, read free notes and guidelines, watch free videos, and play free quiz topics with stars, all without joining. Their progress stays when they unlock the course. Everything else stays locked, and endless mode, drills and personal items need the course.
- **SKDI levels** on subtopics (4A, 4B, 3A, 3B, 2, 1), set in the subtopic form or from a deck file. With the **SKDI order** study rule on (the default), a subtopic is placed by its level when it's added or its level changes (4 → 3A/3B → 2 & 1 → no level, inside its section), and *Learn new* in a course picks the highest-level next subtopic across its topics. Editors can still move subtopics by dragging or typing a position, or press **Sort by SKDI** in Manage to re-sort a roadmap. Each bubble shows its level.
- **Quiz tab on every course**: a roadmap of quiz subtopics ("Stroke & TIA", "Epilepsi"…), each holding clinical questions:
  - **Case vignettes with options A–E** (one correct answer) and **fill-in-the-blank** questions (several accepted answers; capitals, spaces and punctuation don't matter, and there's a "my answer means the same" button).
  - After answering: right/wrong, the **explanation**, and links to **related cards and notes** in the course.
  - **Runs and stars**: each topic has a fixed set of questions (same questions, same order every time). A run goes through all of them and scores up to 3★: **3★ for a perfect run, 2★ from 70%, 1★ from 50%**. Your best run is the one that counts, so a better run replaces the old score and a worse one never lowers it. The result screen shows your stars, score and whether it's a new best.
  - **Unlocking**: the first topic with questions is open; each next one opens once every topic before it that has questions has at least 1★. Topics without questions ("coming soon") never block. Editors with the *Edit quiz* permission see everything open.
  - **Endless mode** sits at the end of the roadmap and opens once every topic has at least 1★: shuffled questions from all topics for as long as you like, with a running score and streak (it doesn't change your stars).
  - **After a run**: if you passed (1★+), the result screen offers **Next: <topic>** and **Back to Quiz** (plus a small *Try again for more stars*). If you didn't, it offers *Try again* and *Back to Quiz*. **Endless mode** is only offered after the last topic, once every topic has a star. The result screen also lists the questions you **missed this time**, with *Practise the ones I missed*.
  - **While answering**, the same tools as on flashcards: the **highlighter** (`H`), **report this question** (🏳 or `R`: wrong, outdated, typo, unclear, duplicate, other, plus a note; editors can also flag it to *edit later*), **skip for now** (⏩ or `S`: moves it to the end of the run), **star** (☆ or `F`) and, for editors, **edit** (`E`, opens in a new tab). Reported questions show up for the course's editors in **To fix**, next to reported cards.
  - **Starred questions**: a *Starred questions* button on the Quiz tab practises every question you starred in that course (no stars, like practising wrong answers).
  - **On the quiz map**, little faces show where other members are (the furthest quiz topic each has started, same privacy rules as the Learn roadmap), and a ring around each topic shows your best score.
  - **Import questions** (Quiz tab, for people with *Edit quiz*): upload a .json or .comed file with quiz topics and questions; a preview shows how many are new or updated before anything is saved. The file can be a whole deck, `{"quiz": [...]}`, or just the list of quiz topics. Each quiz topic can name the course topic it belongs to (`"topic": "Stroke"`), and questions can link flashcards by their deck id or CoMed card number. There's an example file and an AI prompt in the same window.
  - **Quiz after the roadmap.** Link a quiz topic to a course topic (edit the quiz topic → *Linked topic*). Once every subtopic with cards on that topic's roadmap is finished, the topic page shows a **Roadmap finished!** card with *Take the quiz*, the roadmap ends in a gold trophy stop that opens the quiz, and the last Learn batch for that topic offers it too. After you pass (1★ or more) the card shrinks to a line with your best stars and a *Retake* button. With no quiz linked, it points to the course's Quiz tab instead.
  - *Retry wrong* still lets you practise the questions you missed, without stars.
  - Order: new quiz subtopics are placed by SKDI level (4 → 3 → 2 & 1); editors use **Arrange** to move them by hand or **Sort by SKDI**. The question editor is full screen with a live preview and a search box for linking cards and notes. Time spent on questions counts as study time.
  - Starting content: Neurologi has an outline of 11 quiz subtopics ordered by SKDI, with **three example questions in "Stroke & TIA"** (two vignettes, one fill-in-the-blank) to copy the format from. Every other course gets one placeholder quiz subtopic per topic, with no questions or SKDI level yet.
- **Notes, Guidelines and Videos tabs on every course**: add items for the whole course (an overview, a study plan, the main guideline), and everything added to its topics and subtopics shows up there too, grouped by topic.
- **Leaderboards (on by default)**: in each shared course, members show their XP, cards learned, mastery and streak. There's a weekly and an all-time view. XP is 1–3 per answer (by grade), +5 per new card learned, +1 per correct drill answer. Anyone can hide themselves from a course's board (Leaderboard tab) or for every new course they join (Settings → Privacy), and the admin can switch leaderboards off for the whole server.

**Customisable Home**

- Under the big *Cards due now* card, Home is a list of cards each person can arrange: **Customize Home** (bottom of Home) lets you move cards up or down, remove them, and add more. The choice is saved to your account, so it's the same on every device; *Reset to the default cards* brings back the starting set.
- Default cards: Focus & courses, Next quiz, Continue learning, Quick drills, Last 7 days.
- Optional cards: **Today's goal** (a ring with card and quiz answers split out), **Streak** (current, longest, last 30 days), **Coming up** (cards due over the next 7 days), **Memory** (30-day retention of mature cards), **Study time** (today, this week, all time), **Quiz stars** (stars earned out of all possible, per course), **Leaderboard** (your rank this week on the Overall board of your focus course), **Activity** (12-week heatmap) and **Course progress** (learned and mature per course).
- The server only computes the data for the cards someone actually has on Home, so extra cards cost nothing for people who don't use them.

**Focus and packages**
- **Packages** bundle courses, e.g. *Paket Stase Mayor* (IPD, IKA, Obsgin, Bedah) or *Paket UKMPPD* (every system). Admins create them in **Admin → Packages**; they appear at the top of **Discover**.
- **Focus**: tap *Focus on this* on a package, or pick your own courses (Home → *Set your focus*, or Discover → *Pick my own*). Courses you aren't in yet are joined for you.
- **A focus takes over**: while one is set, Home, the Review button and its badge, Learn, reminders and the "next quiz" suggestion only use the focused courses. Other courses are paused (Home says how many) until you clear the focus; opening a course directly still works. New cards are shared out so the focused course you've studied least today comes next. When everything in the focus is learned, Learn says so instead of drifting into other courses.
- **Rotations are now part of Focus.** The focus picker has optional *Stase details*: a name ("Stase Neurologi"), start and end dates, and an exam date. Home shows them in one **Your focus** card with the countdown, progress across the focused courses, today's target and *Continue*. Settings → **Focus** shows and edits it. When upgrading, each person's active rotation becomes their focus (its course, name and dates); creating a rotation through the old API sets the focus too.
- Home also suggests the **next quiz topic** to take (inside the focus when one is set).

**Desktop layout**
- The left menu has five places: **Home, Learn, Review, Discover, Library**. Above them sits your **current course**, which you can switch from a dropdown. With a focus, the current course follows the focus: it's the focused course you picked, or the first one. Opening another course, for example to preview it, never changes it. Home's focus and course cards have an **Open course** button. Below the menu, today's goal fills up as you study.
- **Putting things in order**: lists you can reorder (topics, subtopics, quiz topics, questions, packages, role tags, your joined courses, Discover order) have a grip to **drag** (works with a finger) and a **number box**: type 1 to send an item to the top. With a keyboard, focus the grip and press ↑ or ↓.
- **After a session**: finishing or closing Learn, Review or a drill on one subtopic goes back to its topic's **roadmap**, with that bubble highlighted.
- Collapse the menu to an icon strip with the button next to the logo (or **Ctrl+\\**). It remembers your choice.
- The top bar holds **search** (**Ctrl+K**), the **streak flame** (tap it for the last 7 days), the **notification bell**, **messages**, the **Socials panel** toggle (**Ctrl+.**) and your **profile menu** (status, profile, stats, import, settings, admin, language, sign out).
- The **Socials panel** on the right shows who's studying, online, away or offline, friend requests you can accept in one tap, and recent chats. Hover a person for **Add friend** and **Message** buttons. On the People and Messages pages it starts closed, and the panel button opens it there too. On wide screens it sits beside the page; on smaller ones it slides over and closes when you click outside it.
- Phones keep the bottom bar (Home, Learn, Review, Socials, Me), with Discover, notifications, messages and search in the top bar.

**Friends on the path**
- **Three leaderboards** per course (Leaderboard tab): **Learn** (flashcard XP or study time), **Quiz** (total of your best stars per quiz topic, accuracy breaks ties) and **Overall** (1 point per card answer + 10 per quiz star + 1 per study minute), each for this week or all time. The Quiz tab has a small stars podium with your rank that opens the Quiz board.
- Each person shows up as a small photo on the bottom corner of the furthest bubble they've quizzed on, so you can see who's ahead and who's catching up. Hover (or tap on a phone) to see their names; tapping a bubble also lists them.
- It follows the leaderboard setting: people who hide their progress in a course don't appear, and blocked people never do.

**Reminders and streaks (Kome ☄️)**
- **Kome**, the comet, talks to you on Home and in notifications, in Indonesian or English, with a different line each day: *"Resep hari ini 💊 12 kartu, diminum sekarang."*, *"Code blue! 🚨 Streak 9 hari butuh resusitasi segera."*
- **Study reminder** at a time you pick (default 19:00) if you haven't studied yet; **streak alert** (default 21:00) when the streak is about to end; **milestones** at 3, 7, 14, 21, 30, 50, 100… days; **friend requests**.
- Your **first session each day** ends with a flame showing your new streak (with confetti on milestones).
- **Flame colours**: every streak (your own and each chat's) changes colour as it grows: Spark (day 1), Ember (3), Rose (10), Violet (25), Blue (50), Aurora (100), Jade (200), Golden (300) and Prism (500). The day a flame is lit, and the first day of each new colour, a big flame moment fills most of the screen. Tap the streak flame in the top bar to see your colour and when the next one comes.
- Like Duolingo, if you ignore five reminders in a row Kome says so and stops until you study again.
- Everything also lands in the **bell inbox**, so nothing is lost if notifications are off.
- **Phone and desktop notifications** need the app's **https address**. Turn them on in Settings → Notifications (or from the bell) on each device. **iPhone/iPad**: add CoMed to the Home Screen first (profile menu or Settings → *Add to home screen* shows the steps), open it from there, then turn notifications on (iOS 16.4+). Android, Windows, Mac and Linux work straight from the browser.
- All the wording lives in `backend/app/notify_copy.py` if you want to change Kome's jokes.

**Socials**
- **Everyone on the server sees everyone** in the Socials tab. Friends are an extra layer on top: send a request, they accept, and you show up in each other's *Friends* list. You can remove a friend at any time.
- **Role tag**: *Preclinical* (Preklinik), *Clinical* (Dokter Muda) or *Doctor* (Dokter), shown next to your name on your profile, in Socials and on leaderboards. Pick it when you sign up or in Settings → Profile (or *Don't show*); admins can set it in Admin → Users. Admins manage the list in **Admin → Server → Role tags**: rename a tag (Indonesian and English names), pick its colour, reorder, add new ones (e.g. *Residen*) or delete one, which removes it from everyone who had it.
- **Status** next to every photo: 🟢 *Studying &lt;course&gt;* (during a learn, review or drill session) or *Online*, 🟡 *Away* (tab still open but no activity for 15 minutes), 🔴 *Do not disturb*, ⚪ *Offline*. Pick *Online* (switches to Studying or Away by itself), *Do not disturb* (no message or reminder pop-ups; they still land in the bell) or *Appear offline* from the status dropdown in your profile menu, at the top of Socials, or in Settings → Socials.
- **Who can see my status**: everyone (default), friends only, or nobody. People who can't see it see you as offline. A private course's name is only shown to people who can open that course.
- **Profiles**: photo, banner (an image or one of 8 colours), a short bio, streak, cards learned, reviews this week, friends and public courses. Photos are cropped and shrunk in the browser before upload.
- **Group chats**: Messages → the people button → name, emoji and members (anyone you can message). Anyone in the group can rename it and add people; the owner removes people; anyone can leave (if the owner leaves, the next member takes over). Lines like "Sari added Bima" appear in each reader's language.
- **Do together** (the flame button next to the message box, in a direct chat or a group): pick a **quiz topic** (offered first) or **flashcards** (a subtopic or a whole topic) from a course, and how many: **3, 5, 10** or type a number (up to 50). Everyone in the chat gets the same items, shown as a card in the chat with who has finished. Picking the same topic again gives questions the chat hasn't done yet (once they've all been used, the ones done longest ago come back first). While playing, the others' faces move along the progress bar, and the highlighter, star and report tools work like in a normal quiz. It's done when everyone who was in the chat at the start has finished; doing one on consecutive days builds the chat's **🔥 streak**, shown beside the chat's name in the chat and in the Messages list. Only one at a time per chat: once started it's set, so finish it, or the person who started it cancels it. Everyone must be able to open the course (or the item must be free to preview). Quiz answers count towards your own streak and daily goal; flashcards here are a quick self-check that doesn't change your review schedule.
- **Messages**: one-to-one chats with text, photos and course invites. Attach any course you can share: a private course can only be shared by its owner, and people who join it can study it but not edit it. Unsend your own messages, see when the last one was read, and limit who can message you (everyone or friends only). New messages arrive within a few seconds while the chat is open; the unread count shows in the menu.
- **Block** someone from their profile (⋯ menu): you disappear from each other's Socials, the friendship ends and messages stop. They aren't told. Unblock in Settings → Socials.

> **Privacy note:** messages (direct and group) aren't end-to-end encrypted. They're stored in the database on your TrueNAS, so whoever runs the server can read them. Fine for "what time is visite?", but keep patient details out of chats.

> **Privacy note:** private courses hide cards, notes, PDFs and search results from other users. But images and audio inside cards are served by an unguessable link to any signed-in user who has that link. Don't put identifiable patient photos in cards.

**Admin panel** (`/admin`, admins only)
- **Overview**: users, weekly activity, courses by visibility, card count, storage used, backup download, search re-index.
- **Invites**: create sign-up codes and links (`https://your-address/join/ABCD-EFGH`). Choose single-use or up to 50 uses, and an expiry (1 / 7 / 30 days or never). Copy the link or send it straight to WhatsApp. The list shows who used each invite; cancel any that haven't been used up.
- **Users**: add, reset passwords, delete, and set roles. Roles are **User** (can make their own courses), **Editor** (can also edit featured courses) and **Admin**. The only way to make someone an Editor or Admin is to change their role here.
- **Courses**: every course on the server, including private ones. Change visibility (private / public / featured), toggle auto-join, set who can join, or delete. **Discover order** arranges Featured and Community courses (a newly listed course goes to the end).
- **Sales**: code sales across all courses. Totals (codes redeemed this week and in 30 days, unused codes, courses joined by code, expired or cancelled), joins per week for 8 weeks, a card per course on sale (price, redeemed, last 30 days, unused, members, *Make code*, CSV), the latest redemptions, and **All codes**: every code with filters by course and status, search by code, note or name, copy, cancel, and a CSV of what's shown.
- **Themes**: build custom themes for everyone. Pick 10 colours for light and for dark mode, a font and corner style, with a live preview.
- **Server**: server name (shown in the menu, browser tab and link previews), who can create an account (invite only / anyone / nobody), public address (used in invite links and link previews), theme for new users, leaderboards on/off, and default language.
- **Study rules** (Admin → Server): cards per batch, target retention, most reviews per day, when a new day starts, subtopics unlocking in order, physiology last and quiz shuffling. They apply to everyone. Members keep their own new-cards-per-day, daily goal and time zone in Settings.
- **See as a regular user**: from the profile menu (or Settings on a phone). The app reloads as a regular member would see it, with admin tools hidden and admin actions blocked, on that device only. A dark bar at the top has *Back to admin view*.

**Accounts**
- **Email is required** when creating an account (each address can only be used once) and can be used instead of the username to sign in. Accounts made before this, or made by an admin without an email, are asked for one right after their next sign-in. It's never shown to other members; admins see it in Admin → Users and can change it there. There's no email verification (no mail server needed).
- Sign-up is **invite only** by default. Make an invite in **Admin → Invites** and send the link: it opens *Create account* with the code already checked, straight to the name and password step. Without the link, people type the code first and see the rest of the form once it's valid.
- Every self-made account is a regular **User**, whatever the invite. Promote people in Admin → Users.
- Admin → Server can switch sign-up to **Anyone** (no code needed) or **Nobody** (you add accounts yourself under Admin → Users).

**Themes**
- New accounts start in **light** mode (the admin can change this default). Each person can pick **light / night shift (dark) / follow device**, an **accent colour** (8 presets), or any **custom theme** the admin made. Button text colour adjusts automatically so it stays readable.

**Organising**
- **Systems → subtopics → cards**, with a path for each system. Subtopics unlock in order (Duolingo-style). You can turn locking off, or open a single locked subtopic if a patient needs it today. Each subtopic node shows progress, and goes gold once ≥80% of its cards are mature.
- **Stase / exam countdown**: part of Focus (see above). Add the exam date and Home shows a countdown and how many new cards per day you need to finish in time.
- **Quiz counts too**: answering quiz questions keeps your streak and counts toward the daily goal (the goal is now *answers per day*: cards plus quiz questions). The first quiz answer of the day shows the streak celebration, like flashcards.
- **Notes**: full notes and summaries for a whole system *and* for each disease. Markdown with tables, images, and callouts (`> [!REDFLAG]`, `> [!PEARL]`, `> [!NOTE]`…). There's a one-tap high-yield template (definition, diagnostic criteria, tests, DDx, management, red flags, when to refer…). Adjustable text size for reading on a phone.
- **Guidelines & textbooks**: link or upload PDFs per system/subtopic, tagged guideline / textbook / journal with the year. Anything 5+ years old is marked, which helps for journal-reading requirements.
- **Built-in PDF reader** (PDF.js) for uploaded PDFs, the same on phones, tablets and computers: page jump, zoom (buttons, pinch, or Ctrl + scroll), tap the percentage to switch between *fit* and *full width*, search inside the PDF, dark pages, download, and **Contents** for PDFs that have bookmarks (a side panel on computers and tablets that can stay open, a sheet on phones; chapters fold open, the section you're reading is marked, and jumping keeps your zoom). It reopens each PDF at the page you left it on (per device), and only downloads the reader the first time you open a PDF. Keys: ←/→ pages, +/− zoom, Ctrl+F search, Esc close.
- **PDF notes**: a note can carry a PDF (slides, handouts). Use **Add PDF** on any Notes tab, or attach/replace/remove one in the note editor; the note page shows the PDF in the reader (with a full-screen button) and any text you write below it. Notes with a PDF show a PDF badge in the list.
- **Videos**: paste YouTube links (timestamps and playlists work). They play inside the app.
- **Library** page with every guideline and video, and **full-text search** across cards, notes, subtopics, guidelines and videos.

**Getting content in**
- **Anki .apkg import**: old and new Anki formats (including the zstd-compressed `collection.anki21b`), images, audio, cloze, and reversed cards. Subdecks can become subtopics automatically, and categories are guessed from Anki tags. Re-importing a deck updates its cards instead of making duplicates.
- **Card editor**: cards are edited the way they look. The toolbar has bold, italic, underline, highlight, red text, heading, lists, sub/superscript, links, images (or just paste a screenshot), tables (Tab moves between cells), pearl and red-flag boxes, and a **Cloze** button (`Ctrl+Shift+C`) that hides the selected words. `</>` shows the HTML. Cards imported from Anki keep their own layout. **New cards open full screen** with a live preview (`Ctrl+Enter` saves and starts the next one); editing during a review still uses the quick pop-up.
- **Paste many**: paste lines of `front | back | category` (tabs, semicolons and Markdown tables also work). The paste window has a **Copy prompt** button. Paste that prompt and your notes into Claude/ChatGPT, then paste the result back in.
- **First-run outline**: 20 systems plus a suggested subtopic outline for each, so the paths are ready to fill in. There's also a small sample subtopic (Acute Coronary Syndrome, based on ESC 2023). Sample content: always verify against current guidelines.

**Everything else**
- Multi-user: share one server with your study group. Progress is personal. Featured content is protected, while users fully control their own courses.
- Stats: activity heatmap, streak, 30-day retention, 14-day forecast, progress per course and per category, and **study time** (today, this week, all time, split into cards / reading / questions).
- **Study time** counts only while someone is active on cards, notes or questions, and stops 5 minutes after their last tap, key or scroll; the server also never credits more time than has really passed. Course leaderboards have an **XP / Study time** switch, and profiles show the last 7 days.
- "Night shift" dark mode, mobile-first layout with a bottom tab bar, and an installable home-screen app (PWA).
- Keyboard shortcuts on desktop: `Space`/`Enter` reveal, or next card while reading · `1–4` grade · `S` skip until tomorrow · `R` flag or report · `U` undo · `F` star · `←/→` while reading · `Esc` exit.

---

## Security, speed and checks

See **docs/PREPRODUCTION.md** for the pre-production review: speed measurements on a large server, the security
changes (login and join-code limits, safe file serving, Content-Security-Policy and other headers, size caps),
the access probe, and operating notes (backups, reverse proxy, version check at `/api/health`).
Settings worth knowing: `COMED_API_DOCS=1` turns the interactive API docs back on (off by default).

## Deploying on TrueNAS SCALE (24.10 or newer)

TrueNAS custom apps are Docker Compose files, but they need a **prebuilt image**. Pick one route.

### Step 0: create a dataset for the data (both options)

1. **Datasets** → select your pool → **Add Dataset** → name it, e.g. `apps/comed`, and use the **Apps** preset.
2. Make sure the dataset is owned by user/group **apps (568)**. The container also fixes this itself on start.

Everything the app stores (database, uploaded PDFs, Anki media) lives in that dataset.

### Option A: GitHub builds the image (recommended; easy updates)

1. Create a GitHub repository (e.g. `comed`) and upload this whole folder to it. The included workflow `.github/workflows/docker-publish.yml` builds the image automatically on each push, for amd64 (what TrueNAS SCALE runs on).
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

The first visit asks you to create the **admin account** and choose whether to add the subtopic outline and sample subtopic. These go into a featured, auto-join course called *Kurikulum Koas*. To bring friends in, send them an invite link from **Admin → Invites**, or add accounts yourself under **Admin → Users**.

### Upgrading from the first version

Just update the image and restart. On start-up the database upgrades itself:
- All existing systems/subtopics/cards move into a **featured, auto-join course** named *Kurikulum Koas* (rename it from the course page).
- Every existing user is enrolled in it, and **all progress, notes and files are kept**.
- Existing users keep their old "can edit content" flag, which now means **Editor** (can edit featured courses). Review it under Admin → Users.

Snapshot the dataset before upgrading, just in case.

**Coming from the MedStudy name?** The database file is renamed from `medstudy.db` to `comed.db` automatically on first start, and a server name still set to "MedStudy" becomes "CoMed". The Docker image is now `ghcr.io/<your-username>/comed`. Change the `image:` line of the app in TrueNAS (Apps → the app → Edit) once the new build has finished. Your dataset path stays exactly as it is.

### Naming

CoMed's hierarchy is **course** (a system, e.g. Neurologi) → **topic** (e.g. Stroke) → the **roadmap** of **subtopics** inside it. In deck files and the code these are still called `systems`/`subtopics` (topics) and `topics` (subtopics), so older files keep working.

### Upgrading to 1.8.0

Nothing to do. Two things look different:
- Opening a course no longer makes it your current course. With a focus, the current course is always one of the focused courses.
- Discover lists your courses under **Joined**, below Featured. Community courses stay *most joined first* until an admin or editor picks *My order*.

### Upgrading to the join-codes version

Nothing to do. Each course's old shared join code becomes a no-limit, no-expiry code in its codes list, so codes you already handed out keep working.

### Upgrading to the Quiz version (schema 7)

Runs by itself on start: every course gets a Quiz roadmap (Neurologi with its outline and three example questions, the others with one placeholder per topic), and today's SKDI order of each flashcard roadmap is saved as its order, so nothing moves. From now on you can reorder subtopics by hand.

### Upgrading to the email + SKDI version

Nothing to do on the server. Everyone (you included) is asked for an email address the next time they open CoMed. Subtopics start without an SKDI level; set them in each subtopic's edit form or with `"skdi"` in a deck file. Cards you edit in the new editor are saved as HTML; Markdown cards you don't touch stay as they are.

### Upgrading to the study-rules version

Nothing to do. Course-wide notes, join codes and the other new bits are added when the app starts. Two things change for everyone:
- The advanced study settings (batch size, retention, review limit, new-day hour, unlock order, physiology last, shuffle) are now one set for the whole server, starting from the defaults. Check them in **Admin → Server → Study rules**.
- Featured courses follow the order in Admin → Courses. Use **Discover order** once to put them the way you like.

### Upgrading to the "one course per system" version (schema 6)

The old starter course **Kurikulum Koas** is split into **one featured course per system** (Kardiologi, Pulmonologi, Bedah, IKA…), each with its outline as placeholder subtopics, grouped into topics by the old unit headings ("Kegawatan kardiovaskular", "Penyakit kardiovaskular kronik", "Dasar ilmu"…). Everyone who was in Kurikulum Koas is in each new course, and the Kardiologi demo cards, notes and progress move along. Systems that already had their own course with real cards (Neurologi, Obsgin) don't get an empty duplicate: their members are added to the real course instead. Packages, focus and active-course settings that pointed at Kurikulum Koas now point at the new courses. New servers start with one course per system too.

### Upgrading to the "courses are systems" version

The database upgrades itself on start-up (schema 5). Your cards, progress, notes and members are kept:
- A topic imported from a 3-level Anki deck and flattened into one level (subtopics named *"Group › Subtopic"*) becomes **its own course**, with one topic per group. On the CoMed server this turns the *Obstetri & Ginekologi* deck inside *Kurikulum Koas* into an **Obstetri & Ginekologi** course with its 10 topics (399 cards, everyone's progress intact).
- Courses and topics still wearing the old import icons (🗂️ / 📚) get a fitting emoji (🧠 Neurologi, 🤰 Obsgin, ⚡ Kejang, 🩸 Perdarahan…). Change any of them from the course or topic's edit button. Imports now pick an emoji the same way.
- Course names that were just the file name (*"Neurologi - CoMed"*) lose the " - CoMed" part.
- Rotations point at the course of the system they used to point at.
- Session cookies are now stored **hashed** in the database, and deleted data (such as unsent messages) is **overwritten**, not just marked free. Nobody gets logged out.

### Upgrading to the invites version

The database upgrades itself on start-up. Three things change for existing servers:
- **Sign-up becomes invite only.** If you'd rather keep it open, set *Who can create an account* to **Anyone** in Admin → Server. If sign-ups were switched off before, they stay off.
- **Leaderboards are on for everyone** in the courses they've joined. Anyone who wants to stay hidden can turn it off on the course's Leaderboard tab.
- People who never chose a theme now get **light** instead of following their device. Anyone who picked a mode keeps it.
- **Reminders are on for everyone** (19:00 study reminder, 21:00 streak alert, in each person's time zone). They show in the bell inbox right away; phone and desktop notifications start once someone turns them on for a device.
- **Socials** appear for everyone. Nobody is friends with anyone yet, statuses are visible to everyone by default, and anyone can message anyone until they change it in Settings → Socials.

### Backups

- Easiest: set a **periodic snapshot task** on the `apps/comed` dataset (Data Protection → Periodic Snapshot Tasks). That captures the database, PDFs and media.
- The admin can also download a consistent copy of the database from **Settings → Data → Download database backup**.
- To restore: stop the app, put `comed.db` back into the dataset, and start it again.

### Using it outside your home network

The easiest secure option is the **Tailscale** app from the TrueNAS catalog: install Tailscale on your phone too and open `http://<truenas-tailscale-name>:8484`.

To use your own domain (for example `study.friendtilldawn.com` and `comed.friendtilldawn.com`), put it behind a reverse proxy with HTTPS, such as Nginx Proxy Manager or a Cloudflare Tunnel, rather than port-forwarding 8484 directly. Point every subdomain at the same app; it works on all of them. With HTTPS the app can also be installed to a phone's home screen. Keep sign-up on **Invite only** while it's on the internet.

### Link previews (WhatsApp, Telegram, Discord…)

Sending the address in a chat shows a landscape card: the CoMed name, a one-line description and a picture of the app on desktop (`frontend/public/og-image.jpg`, 1200×630). Invite links get their own title ("Kamu diundang ke CoMed"). The card uses the address you sent, so both subdomains work. To always use one address, set **Public address** in Admin → Server.

If a preview doesn't show up:
- The preview needs a public **https** address. WhatsApp can't see `192.168.x.x` or Tailscale addresses.
- Your proxy must pass the original host on. Nginx Proxy Manager and Cloudflare Tunnel do this by default.
- WhatsApp caches previews for a while. A link you sent before this update may show the old card. New links, or the same link with `?v=2` at the end, pick up the new one.

### Settings you can change (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `TZ` | `Asia/Jakarta` | Default time zone for new users (each user can change theirs) |
| `PUID` / `PGID` | `568` | User the app runs as; 568 is TrueNAS's `apps` user |
| `PORT` | `8000` | Port inside the container |
| `COMED_NOTIFY` | `1` | Set to `0` to stop sending reminders and streak alerts from this server |

---

## Writing good cards

- **Basic**: front = question, back = answer. Markdown works: `**bold**`, lists, tables, images.
- **Cloze**: `Trias Beck: {{c1::hipotensi}}, {{c2::JVP ↑}}, {{c3::bunyi jantung menjauh}}` makes 3 cards. Hints: `{{c1::4,5 jam::batas waktu}}`.
- **Extra** field: shown under the answer. Use it for the mnemonic, the guideline and the page.
- Keep one fact per card. Lists of 6+ items are better as a cloze, or split into several cards.

**Paste format** (subtopic → Cards → *Paste many*):

```
Kriteria SIRS? | ≥2 dari: suhu >38/<36°C, HR >90, RR >20, leukosit >12rb/<4rb | definisi
Dosis loading aspirin SKA? | 150–300 mg oral | tatalaksana
Trias Beck: {{c1::hipotensi}}, {{c2::JVP ↑}}, {{c3::bunyi jantung menjauh}} | | redflag
```

Category words accepted: `definisi/definition`, `klinis/clinical`, `penunjang/investigation`, `tatalaksana/treatment`, `redflag/tanda bahaya`, `fisiologi/physiology`, `lainnya/other`.

## CoMed deck files (JSON and .comed)

Besides Anki decks, CoMed has its own format that keeps the whole structure: **course (system) → topics → roadmap → cards**, with emojis, card categories, and optional notes, guidelines and videos.

- **Import**: one upload on the Import page takes `.apkg`, `.json` or `.comed`. It works out the type from the file itself and shows a **preview** (what's new, what's updated, missing images) before anything is saved.
- **Update by re-importing**: give items an `id` and import the edited file again. The same course, topics, subtopics and cards are updated, and everyone's progress is kept. Nothing that's missing from the file is deleted.
- **Export**: Course → About → *Download JSON* or *Download .comed (with images)*. You get the same format back.
- **Make decks with AI**: the Import page has an **AI prompt** button (and the Quiz tab's import window has one for questions). It opens the full prompt, in Bahasa Indonesia or English, with every field CoMed understands: topics, subtopics with SKDI levels, basic and cloze cards with categories, notes, guidelines, videos, and quiz topics linked to a course topic with questions that point to their flashcards. Copy it, paste it into ChatGPT, Claude or Gemini with your material, save the answer as a .json file and import it.
- Format reference: [`docs/comed-deck.md`](docs/comed-deck.md); a full example is in [`docs/example-deck.json`](docs/example-deck.json).

## Anki import notes

- Export from Anki with **File → Export → Anki Deck Package (.apkg)**. Either the "legacy" or the new format works.
- **As a new course** (default): creates a private course. Shared root decks are stripped. If the decks are flat, they become subtopics in one system; if they're nested, top-level deck → system and subdeck → subtopic.
- **Into one of my courses**: top-level deck → system, subdecks → subtopic, inside a course you can edit. Systems are matched by name (Indonesian or English), so `Cardiology::…` lands in Kardiologi.
- **Into a system** / **into one subtopic**: for adding to something that already exists.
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
  app/deck_json.py      CoMed deck format: detect, validate, import, export
  app/progress.py       path / unlock logic and progress stats
  app/perms.py          who can see / edit each course
  app/routers/courses.py  discover, join, copy, share, leaderboard
  app/routers/admin.py  admin overview, courses, server settings, themes, invites
  app/routers/social.py status, profiles, friends, blocking, messages, faces on the path
  app/routers/notifs.py notification inbox, push subscriptions
  app/routers/bundles.py packages and focus
  app/migrate_v5.py     one-time upgrades to "courses are systems" (v5) and one course per system (v6)
  app/emoji_guess.py    picks an emoji from a course or subtopic name
  app/notify.py         reminders/streak scheduler, Web Push sending
  app/notify_copy.py    everything Kome says (edit freely)
  app/seed.py           systems, topic outline, sample topic
  app/routers/          auth, content, cards, study, import
frontend/               React (Vite), no UI framework; fonts bundled for offline use
  src/i18n-dict.js      all interface text, ID + EN (add strings here)
  src/pages/Study.jsx   learn-from-zero, review, drill
  src/pages/Courses.jsx discover, course page, leaderboard, course settings
  src/pages/Admin.jsx   admin panel + theme editor
  src/pages/People.jsx  Socials list, profiles
  src/pages/Messages.jsx conversations and chat
  src/components/Social.jsx avatars, status dots, presence heartbeat
  src/components/Layout.jsx menu, top bar, bell, profile menu, course switcher
  src/components/SocialPanel.jsx right-hand Socials panel
  src/components/Celebrate.jsx Kome, streak celebration
  src/components/Fire.jsx      streak flame colours and the big flame moment
  src/components/Focus.jsx focus picker
  public/sw.js          service worker that shows notifications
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

API docs are at `/api/docs` if you start the server with `COMED_API_DOCS=1`. The developer guide is [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md).

## Ideas for next versions

- Course-level editors (invite a friend to co-edit your public course)
- Study streaks with friends and weekly leagues across courses
- Case-vignette (MCQ) mode for UKMPPD-style practice, linked to subtopics
- Lab reference values and drug-dose quick sheets pinned per system
- "Make a card from this sentence" while reading notes
- Optional AI helper (your own API key) that drafts cards from a note for you to approve
- Export a subtopic back to .apkg or CSV to share with friends who use Anki
- OSCE checklists per skill subtopic
