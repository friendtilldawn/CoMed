"""First-run content: systems, an optional topic outline per system, and a small demo topic."""
import uuid

from .db import now

# (name_id, name_en, icon, color)
SYSTEMS = [
    ("Kardiologi", "Cardiology", "🫀", "#B83A3A"),
    ("Pulmonologi", "Pulmonology", "🫁", "#2F7BA8"),
    ("Gastroenterohepatologi", "Gastroenterology & Hepatology", "🍽️", "#A0662A"),
    ("Nefrologi & Urologi", "Nephrology & Urology", "🫘", "#7A4E9C"),
    ("Endokrin & Metabolik", "Endocrinology & Metabolism", "🧪", "#C28A12"),
    ("Hematologi & Onkologi", "Hematology & Oncology", "🩸", "#A3283F"),
    ("Infeksi & Penyakit Tropis", "Infectious & Tropical Diseases", "🦠", "#3E8B4F"),
    ("Reumatologi & Imunologi", "Rheumatology & Immunology", "🦴", "#6B6F2A"),
    ("Neurologi", "Neurology", "🧠", "#5A55B0"),
    ("Psikiatri", "Psychiatry", "💭", "#8E5A8C"),
    ("Bedah", "Surgery", "✂️", "#2E6E66"),
    ("Obstetri & Ginekologi", "Obstetrics & Gynecology", "🤰", "#C2557A"),
    ("Ilmu Kesehatan Anak", "Pediatrics", "👶", "#D07A2D"),
    ("Oftalmologi", "Ophthalmology", "👁️", "#2B7F9E"),
    ("THT-KL", "ENT", "👂", "#97632F"),
    ("Dermatovenereologi", "Dermatology & Venereology", "🧴", "#B5684E"),
    ("Kegawatdaruratan & Anestesi", "Emergency Medicine & Anesthesia", "🚑", "#C0392B"),
    ("Radiologi", "Radiology", "🩻", "#46617A"),
    ("Forensik & Medikolegal", "Forensic & Medicolegal", "⚖️", "#5C5C5C"),
    ("Kedokteran Komunitas", "Community Medicine", "🏘️", "#4C7A3A"),
]

# Topic outline per system: list of (unit, [topic names]). "S:" = skill, "P:" = physiology/basic science.
OUTLINE = {
    "Kardiologi": [
        ("Kegawatan kardiovaskular", ["S:Dasar Interpretasi EKG", "Sindrom Koroner Akut (STEMI/NSTEMI/UAP)",
                                      "Gagal Jantung Akut (ADHF)", "Krisis Hipertensi", "Takiaritmia (SVT, AF, VT)",
                                      "Bradiaritmia & Blok AV"]),
        ("Penyakit kardiovaskular kronik", ["Hipertensi", "Gagal Jantung Kronik", "Angina Pektoris Stabil",
                                            "Fibrilasi Atrium", "Dislipidemia"]),
        ("Infeksi, katup & kongenital", ["Demam Rematik & Penyakit Jantung Rematik", "Endokarditis Infektif",
                                         "Perikarditis & Tamponade Jantung", "Penyakit Jantung Bawaan (ASD, VSD, PDA, ToF)"]),
        ("Dasar ilmu", ["P:Fisiologi & Anatomi Kardiovaskular"]),
    ],
    "Pulmonologi": [
        ("Kegawatan respirasi", ["S:Analisis Gas Darah", "Asma & Eksaserbasi Asma", "PPOK & Eksaserbasi Akut",
                                 "Pneumotoraks", "Edema Paru", "Emboli Paru", "Gagal Napas & ARDS"]),
        ("Infeksi & penyakit kronik", ["Pneumonia Komunitas", "Tuberkulosis Paru (Sensitif & Resisten Obat)",
                                       "Efusi Pleura", "Bronkiektasis", "Kanker Paru"]),
        ("Dasar ilmu", ["P:Fisiologi Respirasi"]),
    ],
    "Gastroenterohepatologi": [
        ("Saluran cerna atas", ["Dispepsia & Gastritis", "GERD", "Perdarahan Saluran Cerna Atas"]),
        ("Saluran cerna bawah", ["Diare Akut", "Perdarahan Saluran Cerna Bawah", "Inflammatory Bowel Disease"]),
        ("Hepatobilier & pankreas", ["Pendekatan Ikterus", "Hepatitis Virus (A, B, C)", "Sirosis Hepatis & Komplikasinya",
                                     "Abses Hati", "Pankreatitis Akut"]),
        ("Dasar ilmu", ["P:Fisiologi Gastrointestinal & Hepar"]),
    ],
    "Nefrologi & Urologi": [
        ("Ginjal & cairan", ["Acute Kidney Injury", "Penyakit Ginjal Kronik", "Gangguan Elektrolit (Na, K, Ca)",
                             "Gangguan Asam-Basa", "Sindrom Nefrotik & Nefritik"]),
        ("Urologi", ["Infeksi Saluran Kemih", "Batu Saluran Kemih", "Benign Prostatic Hyperplasia", "Retensi Urin"]),
        ("Dasar ilmu", ["P:Fisiologi Ginjal"]),
    ],
    "Endokrin & Metabolik": [
        ("Diabetes & kegawatannya", ["Diabetes Melitus Tipe 2", "Ketoasidosis Diabetik & HHS", "Hipoglikemia"]),
        ("Tiroid & adrenal", ["Hipertiroid & Krisis Tiroid", "Hipotiroid", "Insufisiensi & Krisis Adrenal", "Sindrom Cushing"]),
        ("Metabolik", ["Obesitas & Sindrom Metabolik"]),
        ("Dasar ilmu", ["P:Fisiologi Endokrin"]),
    ],
    "Hematologi & Onkologi": [
        ("Anemia", ["Anemia Defisiensi Besi", "Anemia Megaloblastik", "Anemia Hemolitik", "Thalassemia"]),
        ("Hemostasis & transfusi", ["Immune Thrombocytopenia (ITP)", "Hemofilia & DIC", "Transfusi Darah"]),
        ("Keganasan hematologi", ["Leukemia Akut", "Leukemia Kronik", "Limfoma", "Kegawatan Onkologi"]),
        ("Dasar ilmu", ["P:Fisiologi Hematopoiesis & Hemostasis"]),
    ],
    "Infeksi & Penyakit Tropis": [
        ("Infeksi tropis", ["Demam Dengue & DBD", "Demam Tifoid", "Malaria", "Leptospirosis", "Filariasis"]),
        ("Infeksi berat & kronik", ["Sepsis & Syok Septik", "HIV/AIDS & Infeksi Oportunistik", "Tetanus", "Rabies"]),
        ("Dasar ilmu", ["S:Prinsip Terapi Antimikroba", "P:Imunologi Infeksi"]),
    ],
    "Reumatologi & Imunologi": [
        ("Artritis", ["Artritis Gout", "Osteoartritis", "Artritis Reumatoid", "Spondiloartritis"]),
        ("Autoimun & alergi", ["Lupus Eritematosus Sistemik", "Reaksi Alergi & Anafilaksis"]),
        ("Dasar ilmu", ["P:Fisiologi Sistem Imun"]),
    ],
    "Neurologi": [
        ("Kegawatan neurologi", ["S:Pemeriksaan Neurologis", "Penurunan Kesadaran", "Stroke Iskemik", "Stroke Hemoragik",
                                 "Status Epileptikus", "Cedera Kepala", "Meningitis & Ensefalitis"]),
        ("Kasus poli saraf", ["Nyeri Kepala Primer (Migrain, TTH, Cluster)", "Epilepsi", "Vertigo", "Bell's Palsy",
                              "Neuropati Perifer", "Guillain-Barré Syndrome", "Myasthenia Gravis", "Parkinson",
                              "Tumor Otak / Space Occupying Lesion"]),
        ("Dasar ilmu", ["P:Neuroanatomi & Neurofisiologi"]),
    ],
    "Psikiatri": [
        ("Dasar klinis", ["S:Pemeriksaan Status Mental", "Kegawatdaruratan Psikiatri (Agitasi)", "Delirium"]),
        ("Psikotik & mood", ["Skizofrenia", "Gangguan Skizoafektif", "Gangguan Bipolar", "Gangguan Depresi Mayor"]),
        ("Cemas & lainnya", ["Gangguan Cemas Menyeluruh & Panik", "Obsessive-Compulsive Disorder", "PTSD",
                             "Gangguan Penggunaan Zat"]),
        ("Terapi & dasar ilmu", ["S:Psikofarmakologi", "S:Psikoterapi (CBT)", "P:Neurobiologi Gangguan Jiwa"]),
    ],
    "Bedah": [
        ("Trauma & kegawatan bedah", ["Primary Survey Trauma (ATLS)", "Syok Hemoragik", "Luka Bakar", "Abdomen Akut"]),
        ("Bedah digestif", ["Apendisitis Akut", "Hernia", "Ileus Obstruktif", "Peritonitis", "Kolelitiasis & Kolesistitis",
                            "Hemoroid & Kelainan Anorektal", "Kanker Kolorektal"]),
        ("Ortopedi & onkologi", ["Fraktur & Dislokasi", "Tumor Payudara"]),
        ("Dasar ilmu", ["S:Perawatan Luka & Teknik Dasar Bedah", "P:Penyembuhan Luka & Respons Stres Bedah"]),
    ],
    "Obstetri & Ginekologi": [
        ("Kehamilan", ["Antenatal Care", "Perdarahan Trimester Pertama (Abortus, KET, Mola)", "Hiperemesis Gravidarum",
                       "Preeklamsia & Eklamsia", "Perdarahan Antepartum (Plasenta Previa, Solusio)"]),
        ("Persalinan & nifas", ["Persalinan Normal & Partograf", "Ketuban Pecah Dini", "Persalinan Preterm",
                                "Perdarahan Postpartum", "Infeksi Nifas"]),
        ("Ginekologi", ["Kontrasepsi", "Perdarahan Uterus Abnormal", "Endometriosis", "Mioma Uteri", "Kista Ovarium",
                        "Kanker Serviks"]),
        ("Dasar ilmu", ["P:Fisiologi Siklus Menstruasi & Kehamilan"]),
    ],
    "Ilmu Kesehatan Anak": [
        ("Dasar pediatri", ["S:Tumbuh Kembang & Imunisasi", "Gizi Buruk & Stunting"]),
        ("Kasus tersering", ["Diare Akut & Dehidrasi pada Anak", "Pneumonia pada Anak", "Kejang Demam", "Asma pada Anak",
                             "Infeksi Saluran Kemih pada Anak", "Sindrom Nefrotik pada Anak", "Campak & Varisela",
                             "Anemia pada Anak"]),
        ("Neonatologi", ["Ikterus Neonatorum", "Sepsis Neonatorum", "Asfiksia Neonatorum"]),
        ("Dasar ilmu", ["P:Fisiologi Neonatus & Tumbuh Kembang"]),
    ],
    "Oftalmologi": [
        ("Pendekatan klinis", ["S:Pemeriksaan Visus & Oftalmologis", "Mata Merah Visus Normal", "Mata Merah Visus Turun",
                               "Mata Tenang Visus Turun Perlahan", "Mata Tenang Visus Turun Mendadak"]),
        ("Kasus lain", ["Kelainan Refraksi", "Ambliopia & Strabismus", "Trauma Mata", "Kelainan Palpebra"]),
        ("Dasar ilmu", ["P:Anatomi & Fisiologi Mata"]),
    ],
    "THT-KL": [
        ("Telinga", ["Otitis Eksterna", "Otitis Media Akut", "Otitis Media Supuratif Kronik", "Gangguan Pendengaran",
                     "Vertigo Perifer (BPPV)"]),
        ("Hidung & tenggorok", ["Rinitis Alergi", "Rinosinusitis", "Epistaksis", "Tonsilitis & Faringitis",
                                "Abses Peritonsil", "Benda Asing THT", "Karsinoma Nasofaring"]),
        ("Dasar ilmu", ["P:Fisiologi Pendengaran & Keseimbangan"]),
    ],
    "Dermatovenereologi": [
        ("Dermatitis & alergi", ["Dermatitis Atopik", "Dermatitis Kontak", "Dermatitis Seboroik", "Urtikaria",
                                 "Erupsi Obat (SJS/TEN, Eritema Multiforme)"]),
        ("Infeksi kulit", ["Pioderma", "Infeksi Jamur Superfisial", "Skabies", "Herpes Zoster & Varisela",
                           "Kusta (Morbus Hansen)"]),
        ("Lainnya", ["Psoriasis", "Akne Vulgaris", "Infeksi Menular Seksual"]),
        ("Dasar ilmu", ["S:Efloresensi & Deskripsi Lesi", "P:Anatomi & Fisiologi Kulit"]),
    ],
    "Kegawatdaruratan & Anestesi": [
        ("Resusitasi", ["Bantuan Hidup Dasar & Lanjut", "Tatalaksana Jalan Napas", "Syok", "Anafilaksis"]),
        ("Kasus IGD", ["Keracunan & Overdosis", "Gigitan Ular & Hewan"]),
        ("Anestesi", ["Anestesi Umum & Regional", "Terapi Cairan Perioperatif", "Manajemen Nyeri"]),
        ("Dasar ilmu", ["P:Farmakologi Anestesi"]),
    ],
    "Radiologi": [
        ("Interpretasi dasar", ["S:Foto Toraks", "S:Foto Polos Abdomen", "S:CT Scan Kepala", "S:USG Dasar & FAST",
                                "S:Radiologi Muskuloskeletal"]),
        ("Dasar ilmu", ["Proteksi Radiasi", "P:Fisika Dasar Pencitraan"]),
    ],
    "Forensik & Medikolegal": [
        ("Forensik klinik", ["Tanatologi", "Traumatologi Forensik", "Asfiksia", "Toksikologi Forensik", "Visum et Repertum"]),
        ("Medikolegal", ["Informed Consent & Rahasia Medis", "Etika & Hukum Kedokteran"]),
    ],
    "Kedokteran Komunitas": [
        ("Komunitas", ["Kedokteran Keluarga", "Diagnosis Komunitas", "Program Puskesmas", "Promosi Kesehatan",
                       "Kesehatan Kerja"]),
        ("Metodologi", ["S:Epidemiologi Dasar", "S:Biostatistik & Evidence-Based Medicine"]),
    ],
}

DEMO_TOPIC = "Sindrom Koroner Akut (STEMI/NSTEMI/UAP)"

DEMO_NOTE = """> [!NOTE]
> Contoh catatan bawaan aplikasi. Selalu cocokkan dengan pedoman terbaru (ESC 2023 ACS, pedoman nasional) sebelum dipakai.

## Definisi & klasifikasi
SKA adalah spektrum iskemia miokard akut:

| | EKG | Troponin |
|---|---|---|
| **STEMI** | Elevasi ST persisten (atau ekuivalen STEMI) | Meningkat |
| **NSTEMI** | Tanpa elevasi ST persisten (depresi ST, inversi T, atau normal) | Meningkat |
| **UAP** | Tanpa elevasi ST persisten | Tidak meningkat |

**Kriteria elevasi ST (4th UDMI):** elevasi ST baru di titik J pada ≥2 sadapan bersebelahan, ≥1 mm di semua sadapan kecuali V2–V3 (≥2 mm pria ≥40 th; ≥2,5 mm pria <40 th; ≥1,5 mm perempuan).

## Manifestasi klinis
- Nyeri/rasa tertekan retrosternal, menjalar ke lengan kiri, leher, atau rahang
- Keringat dingin, mual, sesak, sinkop
- Presentasi atipik lebih sering pada perempuan, lansia, dan pasien diabetes

## Pemeriksaan penunjang
1. **EKG 12 sadapan** ≤10 menit sejak kontak medis pertama; ulangi bila nyeri berulang
2. **Troponin hs** dengan algoritma 0/1 jam (alternatif 0/2 jam)
3. Ekokardiografi bila diagnosis belum jelas atau curiga komplikasi

## Tatalaksana
- **STEMI ≤12 jam:** IKP primer bila waktu diagnosis→reperfusi ≤120 menit; bila tidak memungkinkan, fibrinolisis ≤10 menit setelah diagnosis
- **Antitrombotik:** aspirin + inhibitor P2Y12 (DAPT, default 12 bulan) + antikoagulan parenteral selama tindakan
- Statin intensitas tinggi sedini mungkin

> [!REDFLAG]
> Syok kardiogenik, nyeri refrakter, aritmia mengancam nyawa, komplikasi mekanik, atau gagal jantung akut → angiografi invasif segera.

## Patofisiologi
Ruptur/erosi plak → agregasi trombosit dan koagulasi → trombus oklusif (STEMI) atau non-oklusif/intermiten (NSTE-ACS).
"""

DEMO_CARDS = [
    # (category, front, back)
    ("definition", "Apa saja spektrum **Sindrom Koroner Akut**?",
     "**STEMI, NSTEMI, dan angina pektoris tidak stabil (UAP).**\n\nDibedakan dengan EKG (ada/tidaknya elevasi ST persisten) dan troponin (meningkat pada infark)."),
    ("definition", "Kriteria **elevasi ST** pada STEMI (4th UDMI)?",
     "Elevasi ST baru di titik J pada **≥2 sadapan bersebelahan**:\n- ≥1 mm di semua sadapan kecuali V2–V3\n- V2–V3: ≥2 mm (pria ≥40 th), ≥2,5 mm (pria <40 th), ≥1,5 mm (perempuan)"),
    ("definition", "Definisi **infark miokard akut** menurut 4th UDMI?",
     "**Cedera miokard akut** (kenaikan dan/atau penurunan troponin dengan ≥1 nilai > persentil 99 batas atas normal) **+ bukti klinis iskemia**: gejala iskemia, perubahan EKG iskemik baru, gelombang Q patologis baru, bukti pencitraan kehilangan miokard viabel / gerakan dinding abnormal baru, atau trombus koroner pada angiografi/otopsi."),
    ("clinical", "Gambaran klinis khas **nyeri dada iskemik** pada SKA?",
     "Nyeri/rasa tertekan retrosternal, menjalar ke lengan kiri, leher, atau rahang, biasanya ≥20 menit dan tidak hilang dengan istirahat; bisa disertai keringat dingin, mual, sesak, sinkop.\n\nPresentasi **atipik** lebih sering pada perempuan, lansia, dan pasien diabetes."),
    ("investigation", "Target waktu perekaman & interpretasi **EKG 12 sadapan** pada suspek SKA?",
     "**≤10 menit** sejak kontak medis pertama (ESC 2023). Ulangi EKG bila gejala berulang atau diagnosis belum jelas."),
    ("investigation", "Algoritma **troponin hs** yang direkomendasikan ESC 2023 untuk suspek NSTE-ACS?",
     "Algoritma **0/1 jam** (pilihan utama) atau **0/2 jam**: troponin hs saat datang lalu diulang 1 (atau 2) jam kemudian untuk *rule-in* / *rule-out*."),
    ("investigation", "Elevasi ST di **II, III, aVF** — arteri yang biasanya terlibat dan apa yang perlu dicek?",
     "Infark **inferior**, umumnya **RCA** (kadang LCx).\n\nRekam **V3R–V4R** untuk mencari infark ventrikel kanan; bila ada dan pasien hipotensi, hindari nitrat dan diuretik."),
    ("treatment", "Strategi **reperfusi STEMI** dengan onset ≤12 jam?",
     "**IKP primer** bila perkiraan waktu dari diagnosis STEMI hingga reperfusi **≤120 menit**.\n\nBila >120 menit: **fibrinolisis ≤10 menit** setelah diagnosis (tanpa kontraindikasi), lalu rujuk ke pusat IKP."),
    ("treatment", "Target waktu STEMI (ESC 2023): diagnosis → *wire crossing* di pusat IKP ≤{{c1::60}} menit; pada pasien rujukan ≤{{c2::90}} menit; diagnosis → mulai fibrinolitik ≤{{c3::10}} menit.", ""),
    ("treatment", "Terapi **antiplatelet** default pada SKA (ESC 2023)?",
     "**DAPT**: aspirin (loading 150–300 mg oral) + inhibitor P2Y12 poten (prasugrel atau tikagrelor; klopidogrel bila keduanya tidak tersedia/kontraindikasi) selama **12 bulan**, kecuali risiko perdarahan tinggi."),
    ("treatment", "Sebutkan **kontraindikasi absolut fibrinolitik**.",
     "- Riwayat perdarahan intrakranial atau stroke tidak diketahui penyebabnya kapan pun\n- Stroke iskemik dalam 6 bulan\n- Kerusakan SSP, neoplasma, atau malformasi AV\n- Trauma mayor/operasi/cedera kepala dalam 1 bulan\n- Perdarahan GI dalam 1 bulan\n- Gangguan perdarahan diketahui (kecuali menstruasi)\n- Diseksi aorta\n- Pungsi non-kompresibel dalam 24 jam"),
    ("redflag", "Kriteria NSTE-ACS **risiko sangat tinggi** → angiografi invasif segera (<2 jam)?",
     "- Instabilitas hemodinamik / syok kardiogenik\n- Nyeri dada berulang atau refrakter meski terapi medis\n- Aritmia yang mengancam nyawa\n- Komplikasi mekanik IMA\n- Gagal jantung akut akibat iskemia berlangsung\n- Perubahan ST/T dinamis berulang, terutama elevasi ST intermiten"),
    ("redflag", "**Komplikasi mekanik** IMA yang harus diwaspadai?",
     "- **Ruptur dinding bebas** ventrikel → tamponade\n- **Ruptur septum ventrikel** → bising holosistolik baru, syok\n- **Ruptur otot papilaris** → regurgitasi mitral akut, edema paru mendadak\n\nSegera ekokardiografi dan konsultasi bedah jantung."),
    ("physiology", "Patofisiologi utama **SKA**?",
     "Ruptur atau erosi plak aterosklerotik → aktivasi & agregasi trombosit + kaskade koagulasi → trombus **oklusif** (umumnya STEMI) atau **non-oklusif/intermiten** (NSTE-ACS) → iskemia lalu nekrosis miokard dari subendokard menuju transmural."),
]

DEMO_SYSTEM_SUMMARY = """Ringkasan cepat untuk jaga dan visite. Lengkapi sesuai materi stase.

## Nyeri dada: jangan sampai terlewat
| Diagnosis | Petunjuk kunci | Pemeriksaan awal |
|---|---|---|
| SKA | Nyeri tipikal, faktor risiko | EKG ≤10 menit, troponin hs |
| Diseksi aorta | Nyeri robek menjalar ke punggung, beda tekanan darah lengan | CT angiografi |
| Emboli paru | Sesak mendadak, takikardia, faktor risiko VTE | Skor Wells, D-dimer, CTPA |
| Tamponade | Trias Beck, pulsus paradoksus | Ekokardiografi |
| Tension pneumotoraks | Suara napas hilang, deviasi trakea, hipotensi | Diagnosis klinis → dekompresi |

> [!PEARL]
> Catat waktu onset nyeri dan waktu EKG pertama — keduanya menentukan strategi reperfusi.
"""


def _kind(name):
    if name.startswith("S:"):
        return "skill", name[2:]
    if name.startswith("P:"):
        return "physiology", name[2:]
    return "disease", name


def seed_content(con, owner_id, outline=True, demo=True):
    """Create the featured starter courses (one per system, auto-joined by everyone) with an outline and a demo topic."""
    if con.execute("SELECT COUNT(*) FROM courses").fetchone()[0]:
        return None
    t = now()
    course_id = con.execute(
        "INSERT INTO courses(title, description, icon, color, owner_id, visibility, auto_enroll, created_at, updated_at)"
        " VALUES (?,?,?,?,?, 'featured', 1, ?, ?)",
        ("Kurikulum Koas", "Kurikulum klinis high-yield per sistem untuk rotasi koas: kriteria diagnosis, "
         "pemeriksaan penunjang, tatalaksana, dan red flag.", "🩺", "#0E6B66", owner_id, t, t),
    ).lastrowid
    for pos, (name, name_en, icon, color) in enumerate(SYSTEMS):
        sid = con.execute(
            "INSERT INTO systems(course_id, name, name_en, icon, color, position, created_at) VALUES (?,?,?,?,?,?,?)",
            (course_id, name, name_en, icon, color, pos, t),
        ).lastrowid
        topics = OUTLINE.get(name, []) if outline else []
        if demo and not outline and name == "Kardiologi":
            topics = [("Kegawatan kardiovaskular", [DEMO_TOPIC])]
        tpos = 0
        for unit, names in topics:
            for raw in names:
                kind, tname = _kind(raw)
                tid = con.execute(
                    "INSERT INTO topics(system_id, name, unit, kind, position, created_at) VALUES (?,?,?,?,?,?)",
                    (sid, tname, unit, kind, tpos, t),
                ).lastrowid
                tpos += 1
                if demo and tname == DEMO_TOPIC:
                    _seed_demo(con, sid, tid)
        if demo and name == "Kardiologi":
            con.execute(
                "INSERT INTO notes(system_id, topic_id, kind, title, body, updated_at) VALUES (?,?,?,?,?,?)",
                (sid, None, "summary", "Ringkasan Kardiologi", DEMO_SYSTEM_SUMMARY, t),
            )
    con.execute("INSERT OR IGNORE INTO course_members(user_id, course_id, joined_at, share_progress) VALUES (?,?,?,1)", (owner_id, course_id, t))
    # Courses are systems: turn the starter curriculum into one featured course per system (units become subtopics).
    from .migrate_v5 import split_curriculum_courses
    made = split_curriculum_courses(con).get(course_id) or []
    from .quiz_seed import seed_quiz_all
    seed_quiz_all(con)
    return made[0] if made else course_id


def _seed_demo(con, sid, tid):
    t = now()
    con.execute(
        "INSERT INTO notes(system_id, topic_id, kind, title, body, updated_at) VALUES (?,?,?,?,?,?)",
        (sid, tid, "full", "Sindrom Koroner Akut", DEMO_NOTE, t),
    )
    for pos, (cat, front, back) in enumerate(DEMO_CARDS):
        if "{{c" in front:
            group = uuid.uuid4().hex
            for n in (1, 2, 3):
                con.execute(
                    "INSERT INTO cards(topic_id, type, format, front, back, cloze_ord, group_id, category, position, source, created_at, updated_at)"
                    " VALUES (?, 'cloze', 'md', ?, '', ?, ?, ?, ?, 'demo', ?, ?)",
                    (tid, front, n, group, cat, pos, t, t),
                )
        else:
            con.execute(
                "INSERT INTO cards(topic_id, type, format, front, back, category, position, source, created_at, updated_at)"
                " VALUES (?, 'basic', 'md', ?, ?, ?, ?, 'demo', ?, ?)",
                (tid, front, back, cat, pos, t, t),
            )
    con.execute(
        "INSERT INTO resources(system_id, topic_id, kind, title, organization, year, url, description, position, created_at)"
        " VALUES (?,?,?,?,?,?,?,?,?,?)",
        (sid, tid, "guideline", "2023 ESC Guidelines for the management of acute coronary syndromes",
         "European Society of Cardiology", 2023, "https://doi.org/10.1093/eurheartj/ehad191",
         "Eur Heart J 2023;44(38):3720–3826", 0, t),
    )
