"""Placeholder Quiz roadmaps. Every course gets one quiz topic per subtopic (no questions yet, no SKDI
level, so editors can fill them in). Neurologi gets a worked outline ordered by SKDI level, and its
"Stroke & TIA" topic carries three example questions that show the format."""
import json

from .common import skdi_sorted
from .db import now

# Neurologi: groups of diseases, with the highest SKDI 2012 level among the diseases in each group.
NEURO_OUTLINE = [
    ("Nyeri kepala primer", "🤕", "4A", "Migrain, tension-type headache, nyeri kepala klaster."),
    ("Vertigo", "🌀", "4A", "BPPV, neuritis vestibular, penyakit Meniere; membedakan vertigo sentral dan perifer."),
    ("Bell's palsy & neuropati kranial", "😐", "4A", "Bell's palsy, neuralgia trigeminal."),
    ("Stroke & TIA", "⚡", "3B", "Stroke iskemik, stroke hemoragik (ICH, SAH), TIA."),
    ("Epilepsi & status epileptikus", "🌩️", "3B", "Kejang, epilepsi, status epileptikus."),
    ("Infeksi susunan saraf pusat", "🦠", "3B", "Meningitis, ensefalitis, abses otak, tetanus, rabies, neurosifilis."),
    ("Cedera kepala & medula spinalis", "🪖", "3B", "Cedera kepala ringan–berat, perdarahan epidural/subdural, cedera medula spinalis."),
    ("Neuropati perifer & radikulopati", "🦵", "3A", "HNP, carpal tunnel syndrome, polineuropati, Guillain–Barré."),
    ("Demensia & gangguan gerak", "🧓", "3A", "Demensia Alzheimer/vaskular, penyakit Parkinson."),
    ("Gangguan neuromuskular", "💪", "2", "Miastenia gravis, distrofi otot."),
    ("Tumor SSP & peningkatan TIK", "🧠", "2", "Tumor otak primer dan metastasis, hidrosefalus, herniasi."),
]

STROKE_QUESTIONS = [
    {
        "type": "mcq",
        "stem": "Laki-laki 62 tahun dibawa ke IGD **2 jam** setelah tiba-tiba lemah tubuh sisi kanan dan sulit berbicara. "
                "Riwayat hipertensi tidak terkontrol. TD 170/100 mmHg, nadi 88x/menit reguler, GCS 15, hemiparesis kanan dan afasia motorik. "
                "Gula darah sewaktu 132 mg/dL. CT scan kepala tanpa kontras tidak menunjukkan perdarahan.\n\n"
                "**Tata laksana yang paling tepat saat ini adalah…**",
        "options": [
            "Aspirin 325 mg per oral segera",
            "Alteplase (rt-PA) IV 0,9 mg/kgBB",
            "Menurunkan TD hingga <140/90 mmHg dalam 1 jam",
            "Manitol 20% IV",
            "Heparin IV dosis penuh",
        ],
        "answer": "B",
        "explanation": "Pasien stroke iskemik akut dalam **jendela 4,5 jam**, tanpa perdarahan di CT, dan TD sudah **<185/110 mmHg** "
                       "sehingga memenuhi syarat trombolisis IV. Dosis alteplase **0,9 mg/kgBB (maks. 90 mg)**: 10% bolus dalam 1 menit, "
                       "sisanya infus 60 menit.\n\n"
                       "- Aspirin diberikan 24–48 jam setelah onset, dan **ditunda 24 jam** setelah trombolisis.\n"
                       "- Penurunan TD agresif tidak dianjurkan; targetnya hanya <185/110 sebelum dan <180/105 selama 24 jam setelah alteplase.\n"
                       "- Manitol untuk edema serebri/peningkatan TIK, bukan terapi awal.\n"
                       "- Antikoagulan dosis penuh tidak dipakai pada stroke iskemik akut.\n\n"
                       "*Sumber: AHA/ASA Guidelines for the Early Management of Acute Ischemic Stroke (2019); PERDOSSI.*",
        "keywords": ["trombolisis", "alteplase", "rt-pa", "iskemik"],
    },
    {
        "type": "mcq",
        "stem": "Perempuan 55 tahun mengeluh nyeri kepala hebat yang muncul **mendadak saat mengedan**, ia menyebutnya "
                "\"nyeri kepala terberat seumur hidup\", disertai muntah. Pemeriksaan: GCS 14, **kaku kuduk (+)**, tanpa defisit motorik fokal. "
                "CT scan kepala tanpa kontras menunjukkan gambaran **hiperdens di sisterna basalis**.\n\n"
                "**Diagnosis yang paling mungkin adalah…**",
        "options": [
            "Perdarahan intraserebral",
            "Perdarahan subaraknoid",
            "Meningitis bakterialis",
            "Migrain dengan aura",
            "Hematoma subdural akut",
        ],
        "answer": "B",
        "explanation": "*Thunderclap headache*, tanda rangsang meningeal, dan darah di sisterna basalis pada CT adalah gambaran khas "
                       "**perdarahan subaraknoid (PSA)**, paling sering akibat **ruptur aneurisma**.\n\n"
                       "- Langkah berikutnya: CT angiografi untuk mencari aneurisma.\n"
                       "- **Nimodipin** oral 60 mg tiap 4 jam selama 21 hari untuk mencegah vasospasme.\n"
                       "- ICH biasanya disertai defisit fokal; hematoma subdural tampak sebagai bulan sabit di tepi otak; "
                       "meningitis disertai demam dan CT umumnya normal.\n\n"
                       "*Sumber: AHA/ASA Guideline for the Management of Aneurysmal Subarachnoid Hemorrhage (2023).*",
        "keywords": ["subaraknoid", "aneurisma", "nimodipin"],
    },
    {
        "type": "blank",
        "stem": "Seorang pasien datang setelah keluhan lemah sesisi selama 20 menit yang kemudian pulih sempurna. "
                "Skor untuk menilai risiko stroke dalam 2 hari setelah TIA, yang terdiri dari **usia, tekanan darah, klinis, durasi, "
                "dan diabetes**, adalah skor ______.",
        "answers": ["ABCD2", "ABCD²", "ABCD 2"],
        "explanation": "**Skor ABCD²** (0–7 poin): **A**ge ≥60 th (1), **B**lood pressure ≥140/90 (1), **C**linical: lemah sesisi (2) "
                       "atau gangguan bicara tanpa kelemahan (1), **D**urasi ≥60 menit (2) atau 10–59 menit (1), **D**iabetes (1).\n\n"
                       "Skor ≥4 berarti risiko tinggi: rawat inap dan evaluasi segera (pencitraan, EKG, USG karotis).",
        "keywords": ["abcd2", "abcd²", "transient ischemic", "serangan iskemik sesaat"],
    },
]


def _sets_for_course(con, course) -> list[dict]:
    if (course["title"] or "").lower().startswith("neurolog"):
        return [{"name": n, "icon": i, "skdi": lv, "description": d} for n, i, lv, d in NEURO_OUTLINE]
    rows = con.execute("SELECT id, name, icon FROM systems WHERE course_id=? ORDER BY position, id", (course["id"],)).fetchall()
    return [{"name": r["name"], "icon": r["icon"] or "", "skdi": None, "description": "", "system_id": r["id"]} for r in rows]


def _find_links(con, course_id, keywords):
    """Up to 3 cards and 2 notes in this course that mention the keywords (best effort)."""
    cards, notes = [], []
    for kw in keywords:
        like = f"%{kw}%"
        for (cid,) in con.execute(
                "SELECT k.id FROM cards k JOIN topics t ON t.id=k.topic_id JOIN systems s ON s.id=t.system_id "
                "WHERE s.course_id=? AND (lower(k.front) LIKE ? OR lower(k.back) LIKE ?) ORDER BY k.id LIMIT 3",
                (course_id, like, like)):
            if cid not in cards and len(cards) < 3:
                cards.append(cid)
        for (nid,) in con.execute("SELECT id FROM notes WHERE course_id=? AND private_to IS NULL AND (lower(title) LIKE ? OR lower(body) LIKE ?) LIMIT 2",
                                  (course_id, like, like)):
            if nid not in notes and len(notes) < 2:
                notes.append(nid)
    return cards, notes


def seed_quiz_for_course(con, course) -> int:
    if con.execute("SELECT 1 FROM quiz_sets WHERE course_id=? LIMIT 1", (course["id"],)).fetchone():
        return 0
    t = now()
    made = 0
    for pos, s in enumerate(_sets_for_course(con, course)):
        sid = con.execute("INSERT INTO quiz_sets(course_id, name, icon, skdi, description, system_id, position, created_at) "
                          "VALUES (?,?,?,?,?,?,?,?)",
                          (course["id"], s["name"], s["icon"], s["skdi"], s["description"], s.get("system_id"), pos, t)).lastrowid
        made += 1
        if s["name"] == "Stroke & TIA":
            for qpos, q in enumerate(STROKE_QUESTIONS):
                cards, notes = _find_links(con, course["id"], q["keywords"])
                opts = [{"key": "ABCDE"[i], "text": o} for i, o in enumerate(q.get("options", []))]
                answer = q["answer"] if q["type"] == "mcq" else json.dumps(q["answers"], ensure_ascii=False)
                con.execute("INSERT INTO questions(set_id, type, format, stem, options, answer, explanation, card_ids, note_ids, "
                            "position, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                            (sid, q["type"], "md", q["stem"], json.dumps(opts, ensure_ascii=False), answer, q["explanation"],
                             json.dumps(cards), json.dumps(notes), qpos, t, t))
    # SKDI order for the roadmap (Neurologi has levels; the placeholders keep subtopic order).
    rows = skdi_sorted(con.execute("SELECT * FROM quiz_sets WHERE course_id=? ORDER BY position, id", (course["id"],)).fetchall(), unit_key=None)
    for pos, r in enumerate(rows):
        con.execute("UPDATE quiz_sets SET position=? WHERE id=?", (pos, r["id"]))
    return made


def seed_quiz_all(con):
    for c in con.execute("SELECT * FROM courses ORDER BY id").fetchall():
        seed_quiz_for_course(con, c)


def migrate_v7(con):
    """Schema 7: roadmaps keep a stored order (SKDI now places topics instead of re-sorting on display),
    so freeze today's SKDI order once; then give every course a placeholder Quiz roadmap."""
    from .common import study_rules
    try:
        skdi_on = study_rules().get("skdi_first", True)
    except Exception:  # noqa: BLE001 - rules not readable during a very early migration
        skdi_on = True
    if skdi_on:
        for (sid,) in con.execute("SELECT id FROM systems").fetchall():
            rows = skdi_sorted(con.execute("SELECT * FROM topics WHERE system_id=? ORDER BY position, id", (sid,)).fetchall())
            for pos, r in enumerate(rows):
                con.execute("UPDATE topics SET position=? WHERE id=?", (pos, r["id"]))
    seed_quiz_all(con)
