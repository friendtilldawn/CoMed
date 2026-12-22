// Full prompts people paste into an AI chat (ChatGPT, Claude, Gemini…) together with their material.
// The AI answers with a file CoMed imports: a whole course (Library → Import) or quiz questions (Quiz tab → Import).
// Keep these in step with backend/app/deck_json.py.

const DECK_EXAMPLE = `{
  "format": "comed-deck",
  "version": 1,
  "course": {
    "id": "neurologi",
    "name": "Neurologi",
    "emoji": "🧠",
    "description": "Stase neurologi: kasus tersering dan kegawatan."
  },
  "subtopics": [
    {
      "id": "stroke",
      "name": "Stroke",
      "emoji": "⚡",
      "description": "Stroke iskemik dan hemoragik.",
      "notes": [{ "kind": "summary", "title": "Ringkasan stroke", "body": "## Inti\\n- **FAST**…" }],
      "resources": [{ "kind": "guideline", "title": "Pedoman Nasional Pelayanan Kedokteran Tata Laksana Stroke", "organization": "Kemenkes RI", "year": 2019, "url": "https://…" }],
      "videos": [{ "title": "Pemeriksaan neurologis singkat", "url": "https://www.youtube.com/watch?v=…" }],
      "roadmap": [
        {
          "id": "stroke-iskemik",
          "title": "Stroke iskemik",
          "kind": "disease",
          "skdi": "3B",
          "cards": [
            { "id": "si-01", "category": "definition", "front": "Apa definisi stroke iskemik?", "back": "Defisit neurologis fokal akut **> 24 jam** akibat oklusi pembuluh darah otak." },
            { "id": "si-02", "type": "cloze", "category": "treatment", "front": "Dosis alteplase pada stroke iskemik akut: {{c1::0,9 mg/kgBB}} (maks {{c2::90 mg}})." },
            { "id": "si-03", "category": "redflag", "front": "Kontraindikasi absolut trombolisis?", "back": "- Perdarahan intrakranial pada CT\\n- …", "extra": "Sumber: AHA/ASA 2019", "tags": ["trombolisis"] }
          ]
        }
      ]
    }
  ],
  "quiz": [
    {
      "id": "kuis-stroke",
      "name": "Stroke & TIA",
      "emoji": "⚡",
      "skdi": "3B",
      "topic": "stroke",
      "questions": [
        {
          "id": "ks-01",
          "type": "mcq",
          "stem": "Laki-laki 62 tahun datang 2 jam setelah onset kelemahan sisi kanan… Tata laksana yang paling tepat?",
          "options": ["Aspirin 300 mg", "Alteplase 0,9 mg/kgBB IV", "Heparin IV", "Manitol 20%", "Observasi"],
          "answer": "B",
          "explanation": "Onset < 4,5 jam dan CT tanpa perdarahan → trombolisis. **Aspirin** ditunda 24 jam setelah alteplase.",
          "cards": ["si-02", "si-03"]
        },
        {
          "id": "ks-02",
          "type": "blank",
          "stem": "Batas waktu trombolisis IV pada stroke iskemik adalah ___ jam sejak onset.",
          "answers": ["4,5", "4.5"],
          "explanation": "Jendela waktu standar alteplase IV adalah 4,5 jam."
        }
      ]
    }
  ]
}`

const QUIZ_EXAMPLE = `{
  "quiz": [
    {
      "id": "kuis-stroke",
      "name": "Stroke & TIA",
      "emoji": "⚡",
      "skdi": "3B",
      "topic": "Stroke",
      "questions": [
        {
          "id": "ks-01",
          "type": "mcq",
          "stem": "Laki-laki 62 tahun, onset kelemahan sisi kanan 2 jam… Tata laksana yang paling tepat?",
          "options": ["Aspirin 300 mg", "Alteplase 0,9 mg/kgBB IV", "Heparin IV", "Manitol 20%", "Observasi"],
          "answer": "B",
          "explanation": "Onset < 4,5 jam dan CT tanpa perdarahan → trombolisis.",
          "cards": ["si-02"]
        },
        {
          "id": "ks-02",
          "type": "blank",
          "stem": "Batas waktu trombolisis IV adalah ___ jam sejak onset.",
          "answers": ["4,5", "4.5"],
          "explanation": "Jendela waktu standar alteplase IV."
        }
      ]
    }
  ]
}`

const EN = {
  deck: `You are building study material for CoMed, a flashcard and quiz app for Indonesian clinical clerkship students (koas). From the material I give you, write ONE JSON object that follows the format below exactly. Reply with the JSON only: no explanation before or after it, and no Markdown code fence.

HOW COMED IS ORGANISED (the JSON keys keep older names, so read this carefully)
- "course" = the course or system, e.g. Neurologi, Kardiologi, Obstetri.
- "subtopics" = the TOPICS inside the course (shown in the app as topics), e.g. Stroke, Infeksi SSP, Epilepsi.
- "roadmap" = the SUBTOPICS inside each topic, in the order they should be studied, e.g. Stroke iskemik → Stroke hemoragik → TIA. Each one holds the flashcards.
- "quiz" = quiz topics, each with clinical questions. Optional.

FORMAT (a complete example; copy its shape, not its content)
${DECK_EXAMPLE}

FIELDS
course: id, name (required), emoji, description. It may also have notes, resources and videos (same shape as below).
subtopics[] (topics): id, name (required), emoji, description, notes[], resources[], videos[], roadmap[].
roadmap[] (subtopics): id, title (required), kind = "disease" | "skill" | "physiology", skdi = "4A" | "4B" | "3A" | "3B" | "2" | "1" (the SKDI 2012 competence level; leave it out if unsure), description, notes[], resources[], videos[], cards[].
cards[]:
- Basic card: front and back (both required).
- Cloze card: "type": "cloze" and only front, with gaps written {{c1::answer}}, {{c2::answer}}… Each number becomes its own card. You can add a hint: {{c1::answer::hint}}.
- category (required): one of definition, clinical, investigation, treatment, redflag, physiology, other.
- Optional: extra (shown under the answer: a source, mnemonic or clinical pearl), tags (list of single words).
notes[]: kind = "full" | "summary", title, body (Markdown). Use summary for a one-screen recap of a topic.
resources[]: kind = "guideline" | "textbook" | "journal" | "other", title (required), organization, year, url, description. Only list sources that really exist; never invent a URL.
videos[]: title and url (both required), description. Only real, public links.
quiz[]: id, name (required), emoji, skdi, description, topic (the id or name of the course topic in "subtopics" that this quiz tests; the app suggests the quiz once that topic's roadmap is finished), questions[]. Add "endless_only": true for a bank of mixed questions that is only played in endless mode (it doesn't appear on the quiz map and gives no stars).
questions[]:
- Multiple choice: "type": "mcq", stem, options (2–5 strings, without the letters), answer = "A" | "B" | "C" | "D" | "E".
- Fill in the blank: "type": "blank", stem with ___ where the answer goes, answers = every accepted spelling (e.g. ["4,5", "4.5"]).
- explanation: why the answer is right and why the tempting wrong options are wrong (Markdown).
- cards: ids of the flashcards in this same file that teach the point, so students can jump to them after answering. notes: titles of notes in this file.

RULES
1. Give every course, topic, subtopic, card, quiz topic and question a short, stable id: lowercase letters, numbers and dashes, unique in the file (e.g. "si-01"). Keep the same ids when I ask you to update a file, so re-importing updates instead of duplicating.
2. One fact per card. Front = a clear question or cloze sentence; back = the shortest complete answer. Prefer what is high-yield for the UKMPPD exam and for work on the wards: diagnostic criteria, red flags, first-line treatment with doses, and key investigations.
3. Doses, cut-offs and criteria must match current Indonesian practice (PNPK, PPK IDI, Kemenkes) or major international guidelines. If the material I give you disagrees with a current guideline, follow my material and mention the difference in "extra".
4. Text fields use Markdown: **bold**, lists, tables, line breaks as \\n. Escape double quotes inside text as \\".
5. Quiz stems are short clinical vignettes (age, sex, complaint, key findings) ending in one clear question. Wrong options must be plausible. Aim for about 10 questions per quiz topic unless I ask otherwise.
6. Write everything in Indonesian (medical terms may stay in English) unless I ask for another language.
7. Use only what is in my material plus well-established medical knowledge. If something is uncertain, leave it out rather than guessing.
8. If the material is long, cover all of it. If it's too much for one reply, end the JSON cleanly at the end of a topic and tell me to say "continue". Then reply with the next topics in a new, complete JSON object that has the same course id.

My material:
`,
  quiz: `You are writing clinical quiz questions for CoMed, a study app for Indonesian clinical clerkship students (koas). From the material I give you, write ONE JSON object that follows the format below exactly. Reply with the JSON only: no explanation before or after it, and no Markdown code fence.

FORMAT (a complete example; copy its shape, not its content)
${QUIZ_EXAMPLE}

FIELDS
quiz[] = quiz topics, in the order students should take them (easier and more common first):
- id, name (required), emoji, skdi = "4A" | "4B" | "3A" | "3B" | "2" | "1" (SKDI 2012 level; leave it out if unsure), description.
- endless_only (optional): true for a bank of mixed questions only played in endless mode (not on the quiz map, no stars).
- topic: the name (or id) of the course topic this quiz goes with, exactly as it is named in the course (e.g. "Stroke"). The app suggests the quiz once that topic's roadmap is finished. Leave it out if you don't know the course's topics.
- questions[]:
  - Multiple choice: "type": "mcq", stem, options (2–5 strings, without the letters), answer = "A" | "B" | "C" | "D" | "E".
  - Fill in the blank: "type": "blank", stem with ___ where the answer goes, answers = every accepted spelling (e.g. ["4,5", "4.5"]).
  - explanation: why the answer is right and why the tempting wrong options are wrong (Markdown).
  - cards (optional): ids of flashcards in the course that teach the point, only if I give you the card ids.

RULES
1. Every quiz topic and question gets a short, stable id: lowercase letters, numbers and dashes, unique in the file (e.g. "ks-01"). Keep the same ids when I ask you to update a file, so re-importing updates questions instead of duplicating them.
2. Stems are short clinical vignettes (age, sex, complaint, key findings, vital signs or labs where they matter) ending in one clear question: diagnosis, next investigation, first-line treatment, dose, complication or red flag. Use UKMPPD style.
3. Exactly one best answer. Wrong options must be plausible (common confusions), similar in length to the right one, and not "all of the above" or "none of the above". Spread the right answer across A–E.
4. Doses, cut-offs and criteria must follow current Indonesian practice (PNPK, PPK IDI, Kemenkes) or major international guidelines.
5. Aim for about 10 questions per quiz topic, mostly mcq with a few blanks, unless I ask otherwise.
6. Text uses Markdown (**bold**, lists, line breaks as \\n). Escape double quotes inside text as \\".
7. Write in Indonesian (medical terms may stay in English) unless I ask for another language.
8. Use only my material plus well-established medical knowledge; leave out anything uncertain.

My material:
`,
}

const ID = {
  deck: `Kamu menyusun bahan belajar untuk CoMed, aplikasi flashcard dan kuis untuk mahasiswa koas di Indonesia. Dari materi yang kuberikan, tulis SATU objek JSON yang persis mengikuti format di bawah. Balas dengan JSON-nya saja: tanpa penjelasan sebelum atau sesudahnya, dan tanpa blok kode Markdown.

SUSUNAN COMED (kunci JSON memakai nama lama, jadi baca baik-baik)
- "course" = kursus atau sistem, mis. Neurologi, Kardiologi, Obstetri.
- "subtopics" = TOPIK di dalam kursus (di aplikasi tampil sebagai topik), mis. Stroke, Infeksi SSP, Epilepsi.
- "roadmap" = SUBTOPIK di dalam tiap topik, sesuai urutan belajar, mis. Stroke iskemik → Stroke hemoragik → TIA. Tiap subtopik berisi flashcard.
- "quiz" = topik kuis, masing-masing berisi soal klinis. Opsional.

FORMAT (contoh lengkap; tiru bentuknya, bukan isinya)
${DECK_EXAMPLE}

ISIAN
course: id, name (wajib), emoji, description. Boleh juga punya notes, resources, dan videos (bentuknya sama seperti di bawah).
subtopics[] (topik): id, name (wajib), emoji, description, notes[], resources[], videos[], roadmap[].
roadmap[] (subtopik): id, title (wajib), kind = "disease" | "skill" | "physiology", skdi = "4A" | "4B" | "3A" | "3B" | "2" | "1" (tingkat kompetensi SKDI 2012; kosongkan bila ragu), description, notes[], resources[], videos[], cards[].
cards[]:
- Kartu biasa: front dan back (keduanya wajib).
- Kartu cloze: "type": "cloze" dan hanya front, dengan rumpang {{c1::jawaban}}, {{c2::jawaban}}… Setiap nomor menjadi kartu tersendiri. Bisa diberi petunjuk: {{c1::jawaban::petunjuk}}.
- category (wajib): salah satu dari definition, clinical, investigation, treatment, redflag, physiology, other.
- Opsional: extra (tampil di bawah jawaban: sumber, jembatan keledai, atau mutiara klinis), tags (daftar kata tunggal).
notes[]: kind = "full" | "summary", title, body (Markdown). Pakai summary untuk ringkasan satu layar sebuah topik.
resources[]: kind = "guideline" | "textbook" | "journal" | "other", title (wajib), organization, year, url, description. Hanya sumber yang benar-benar ada; jangan mengarang URL.
videos[]: title dan url (keduanya wajib), description. Hanya tautan publik yang nyata.
quiz[]: id, name (wajib), emoji, skdi, description, topic (id atau nama topik kursus di "subtopics" yang diuji kuis ini; aplikasi menyarankan kuisnya setelah roadmap topik itu selesai), questions[]. Tambahkan "endless_only": true untuk bank soal campuran yang hanya dimainkan di mode tanpa akhir (tidak tampil di peta kuis dan tidak memberi bintang).
questions[]:
- Pilihan ganda: "type": "mcq", stem, options (2–5 teks, tanpa huruf), answer = "A" | "B" | "C" | "D" | "E".
- Isian: "type": "blank", stem dengan ___ di tempat jawaban, answers = semua ejaan yang diterima (mis. ["4,5", "4.5"]).
- explanation: alasan jawaban benar dan mengapa pilihan pengecoh salah (Markdown).
- cards: id flashcard di file yang sama yang mengajarkan poin ini, supaya mahasiswa bisa membukanya setelah menjawab. notes: judul catatan di file ini.

ATURAN
1. Beri setiap course, topik, subtopik, kartu, topik kuis, dan soal id pendek yang tetap: huruf kecil, angka, dan tanda hubung, unik dalam file (mis. "si-01"). Pertahankan id yang sama saat kuminta memperbarui file, supaya impor ulang memperbarui, bukan menggandakan.
2. Satu fakta per kartu. Front = pertanyaan atau kalimat cloze yang jelas; back = jawaban lengkap yang sesingkat mungkin. Utamakan yang high-yield untuk UKMPPD dan kerja di bangsal: kriteria diagnosis, tanda bahaya, terapi lini pertama beserta dosis, dan pemeriksaan kunci.
3. Dosis, nilai batas, dan kriteria harus sesuai praktik terkini di Indonesia (PNPK, PPK IDI, Kemenkes) atau pedoman internasional utama. Bila materiku berbeda dengan pedoman terkini, ikuti materiku dan sebutkan perbedaannya di "extra".
4. Isian teks memakai Markdown: **tebal**, daftar, tabel, ganti baris sebagai \\n. Tanda kutip ganda di dalam teks ditulis \\".
5. Stem kuis berupa vinyet klinis singkat (usia, jenis kelamin, keluhan, temuan penting) yang diakhiri satu pertanyaan jelas. Pilihan pengecoh harus masuk akal. Targetkan sekitar 10 soal per topik kuis kecuali kuminta lain.
6. Tulis semuanya dalam bahasa Indonesia (istilah medis boleh bahasa Inggris) kecuali kuminta bahasa lain.
7. Pakai hanya isi materiku ditambah pengetahuan medis yang sudah mapan. Bila ragu, lebih baik tidak dimasukkan daripada menebak.
8. Bila materinya panjang, bahas semuanya. Bila terlalu banyak untuk satu balasan, akhiri JSON dengan rapi di akhir sebuah topik dan minta aku mengetik "lanjut". Lalu balas topik berikutnya dalam objek JSON baru yang lengkap dengan id course yang sama.

Materiku:
`,
  quiz: `Kamu menulis soal kuis klinis untuk CoMed, aplikasi belajar untuk mahasiswa koas di Indonesia. Dari materi yang kuberikan, tulis SATU objek JSON yang persis mengikuti format di bawah. Balas dengan JSON-nya saja: tanpa penjelasan sebelum atau sesudahnya, dan tanpa blok kode Markdown.

FORMAT (contoh lengkap; tiru bentuknya, bukan isinya)
${QUIZ_EXAMPLE}

ISIAN
quiz[] = topik kuis, sesuai urutan dikerjakan (yang lebih mudah dan sering lebih dulu):
- id, name (wajib), emoji, skdi = "4A" | "4B" | "3A" | "3B" | "2" | "1" (tingkat SKDI 2012; kosongkan bila ragu), description.
- endless_only (opsional): true untuk bank soal campuran yang hanya dimainkan di mode tanpa akhir (tidak tampil di peta kuis, tanpa bintang).
- topic: nama (atau id) topik kursus yang dipasangkan dengan kuis ini, persis seperti namanya di kursus (mis. "Stroke"). Aplikasi menyarankan kuisnya setelah roadmap topik itu selesai. Kosongkan bila kamu tidak tahu daftar topik kursusnya.
- questions[]:
  - Pilihan ganda: "type": "mcq", stem, options (2–5 teks, tanpa huruf), answer = "A" | "B" | "C" | "D" | "E".
  - Isian: "type": "blank", stem dengan ___ di tempat jawaban, answers = semua ejaan yang diterima (mis. ["4,5", "4.5"]).
  - explanation: alasan jawaban benar dan mengapa pilihan pengecoh salah (Markdown).
  - cards (opsional): id flashcard di kursus yang mengajarkan poin ini, hanya bila aku memberikan id kartunya.

ATURAN
1. Setiap topik kuis dan soal diberi id pendek yang tetap: huruf kecil, angka, dan tanda hubung, unik dalam file (mis. "ks-01"). Pertahankan id yang sama saat kuminta memperbarui file, supaya impor ulang memperbarui soal, bukan menggandakan.
2. Stem berupa vinyet klinis singkat (usia, jenis kelamin, keluhan, temuan penting, tanda vital atau lab bila relevan) yang diakhiri satu pertanyaan jelas: diagnosis, pemeriksaan lanjutan, terapi lini pertama, dosis, komplikasi, atau tanda bahaya. Gaya UKMPPD.
3. Tepat satu jawaban terbaik. Pengecoh harus masuk akal (kekeliruan yang sering terjadi), panjangnya mirip dengan jawaban benar, dan bukan "semua benar" atau "semua salah". Sebar jawaban benar di A–E.
4. Dosis, nilai batas, dan kriteria mengikuti praktik terkini di Indonesia (PNPK, PPK IDI, Kemenkes) atau pedoman internasional utama.
5. Targetkan sekitar 10 soal per topik kuis, sebagian besar mcq dengan beberapa isian, kecuali kuminta lain.
6. Teks memakai Markdown (**tebal**, daftar, ganti baris sebagai \\n). Tanda kutip ganda di dalam teks ditulis \\".
7. Tulis dalam bahasa Indonesia (istilah medis boleh bahasa Inggris) kecuali kuminta bahasa lain.
8. Pakai hanya materiku ditambah pengetahuan medis yang sudah mapan; buang yang meragukan.

Materiku:
`,
}

/** kind: 'deck' (a whole course) or 'quiz' (quiz topics and questions only). */
export function aiPrompt(kind, lang) {
  return (lang === 'id' ? ID : EN)[kind]
}
