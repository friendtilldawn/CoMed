"""Pick a fitting emoji for a course (a system) or a subtopic from its name (Indonesian or English).

Used for imports that bring no emoji, and to replace the old importer defaults (🗂️ / 📚).
Rules are checked in order, so specific ones come before general ones.
"""
import re

RULES = [
    # specific subtopics first
    (r"perdarahan intrakranial|intracranial h(a)?emorrhage|\bich\b|\bsah\b", "🩸"),
    (r"kehamilan awal|early pregnancy|trimester (1|i|pertama)", "🌱"),
    (r"penyulit|komplikasi kehamilan|pregnancy complication", "⚠️"),
    (r"persalinan|ketuban|labou?r|delivery|partus", "👶"),
    (r"payudara|laktasi|mamma|breast|menyusui", "🍼"),
    (r"kontrasepsi|contracept|\bkb\b|keluarga berencana", "💊"),
    (r"vulva|vagina|dasar panggul|pelvic floor|prolaps", "🌸"),
    (r"onkologi|kanker|tumou?r|cancer|neoplas|massa", "🎗️"),
    (r"fertil|endokrin|hormon|endocrin", "🧪"),
    (r"perdarahan|bleed|h(a)?emorrhag", "🩸"),
    (r"stroke|serebrovaskular|cerebrovascular", "🧠"),
    (r"kejang|epilep|seizure|status epileptikus", "⚡"),
    (r"infeksi|infection|meningit|ensefalit|\bims\b|\bsti\b|sepsis|tropis|tropical", "🦠"),
    (r"medula|spinal|radiks|vertebra|tulang belakang", "🦴"),
    (r"saraf tepi|neuropati|neuropath|\bnmj\b|perifer|peripheral|myasthen|guillain", "🔌"),
    (r"degenerat|demensia|dementia|parkinson|alzheimer|fungsi luhur|kognitif|cognitive", "🧓"),
    (r"nyeri kepala|sakit kepala|headache|migrain|migraine|vertigo|wajah|facial", "🤕"),
    (r"anak|pediatr|paediatr|kongenital|congenital|neonat|bayi", "👶"),
    (r"trauma|cedera|injury|fraktur|fracture", "🩹"),
    (r"kronik|chronic|menahun", "⏳"),
    (r"\bpoli\b|rawat jalan|outpatient|klinik", "🏥"),
    (r"kegawat|emergen|resusitasi|resuscitat|gawat darurat", "🚑"),
    (r"anestesi|anaesthe|anesthe", "😴"),
    (r"farmako|pharmaco|obat|drug", "💊"),
    (r"radiolog|imaging|pencitraan|rontgen|x-?ray", "🩻"),
    # systems (courses)
    (r"neurolog|neuro|saraf", "🧠"),
    (r"obstetri|ginekolog|obgyn|obsgyn|kandungan|reproduksi|kebidanan", "🤰"),
    (r"kardio|cardio|jantung|heart|koroner|coronary", "🫀"),
    (r"pulmo|paru|respir|lung", "🫁"),
    (r"gastro|hepato|hepar|liver|pencernaan|digest", "🍽️"),
    (r"nefro|nephro|ginjal|kidney|\burolog|\brenal", "🫘"),
    (r"metabolik|metabolic|diabetes|tiroid|thyroid", "🧪"),
    (r"hemato|darah|blood|anemia", "🩸"),
    (r"reumat|rheumat|imunolog|immunolog|autoimun", "🦴"),
    (r"psikiatri|psychiat|jiwa|mental", "💭"),
    (r"bedah|surgery|surgical|operasi", "✂️"),
    (r"oftalmo|ophthalm|mata\b|\beye", "👁️"),
    (r"\btht\b|\bent\b|telinga|hidung|tenggorok|otolaryng", "👂"),
    (r"dermato|kulit|skin|kelamin|venereo", "🧴"),
    (r"forensi|medikolegal|medicolegal|legal", "⚖️"),
    (r"komunitas|community|kesehatan masyarakat|public health|ikm", "🏘️"),
    (r"ipd|penyakit dalam|internal medicine|interna", "🩺"),
    # generic last
    (r"anatomi|anatomy|dasar|basic|fundamental|pengantar|introduc|fisiologi|physiolog", "🔬"),
]
_COMPILED = [(re.compile(p, re.I), e) for p, e in RULES]
IMPORT_DEFAULTS = {"🗂️", "📚", "", None}


def guess_emoji(name: str, fallback: str = "📘", avoid: str | None = None) -> str:
    """First matching emoji for `name`; `avoid` skips one emoji (e.g. the course's own) when another fits."""
    hits = [e for rx, e in _COMPILED if rx.search(name or "")]
    for e in hits:
        if e != avoid:
            return e
    return hits[0] if hits else fallback
