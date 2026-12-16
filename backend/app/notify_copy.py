"""What Kome (the comet ☄️) says in reminders, streak alerts and celebrations.

Each kind has several (title, body) pairs; one is picked per user per day so the wording rotates.
Placeholders: {name} {streak} {due} {topic}. Edit freely: keep the placeholders that a kind uses.
"""

COPY = {
    "id": {
        "reminder_due": [
            ("{due} kartu menunggu 👀", "Mereka mulai gelisah. 5 menit aja, janji."),
            ("Kartu-kartumu kangen 🥺", "{due} kartu jatuh tempo hari ini. Jangan di-ghosting ya."),
            ("Resep hari ini 💊", "{due} kartu, diminum sekarang. Tidak perlu ditebus di apotek."),
            ("Visite kartu dimulai 🩺", "{due} pasien, eh, kartu, sudah menunggu di bangsal ulangan."),
            ("Kome di sini ☄️", "Aku sudah menyiapkan {due} kartu. Tinggal kamu yang belum datang."),
            ("Diagnosis: lupa belajar 📋", "Terapi: satu sesi ulangan singkat. Prognosis: baik. {due} kartu menunggu."),
            ("Kalau kamu baca ini…", "…berarti HP-mu lagi di tangan. Pas banget buat {due} kartu 😏"),
            ("Konsulen nggak bakal nunggu", "Kartu juga nggak. {due} kartu siap diulang ⏳"),
        ],
        "reminder_new": [
            ("Topik baru menunggu 🌱", "{topic} belum kamu sentuh. 7 kartu aja dulu?"),
            ("Hari ini belum ada ilmu baru", "Kome sudah siapkan {topic}. Yuk mulai ☄️"),
            ("Anamnesis singkat 📋", "Keluhan utama: belum belajar hari ini. Rencana: buka {topic}."),
            ("5 menit, 7 kartu ⏱️", "Cukup buat satu langkah lagi di {topic}."),
            ("Otakmu minta asupan 🧠", "Menu hari ini: {topic}. Porsi kecil, gizi tinggi."),
            ("Pssst… 🤫", "{topic} nggak akan belajar dirinya sendiri."),
        ],
        "reminder_generic": [
            ("Kome kangen ☄️", "Sudah seharian nggak ketemu. Mampir sebentar?"),
            ("Belajar dikit yuk 📚", "Sedikit-sedikit, lama-lama jadi spesialis 🩺"),
            ("Jam belajar! ⏰", "Satu sesi singkat hari ini, biar besok nggak numpuk."),
        ],
        "streak_risk": [
            ("🔥 Streak {streak} harimu dalam bahaya!", "Satu sesi singkat sebelum hari berganti, dan apinya tetap menyala."),
            ("Code blue! 🚨", "Streak {streak} hari butuh resusitasi segera. Satu ulangan sudah cukup."),
            ("Tanda vital streak menurun 📉", "{streak} hari berturut-turut. Jangan sampai flatline malam ini."),
            ("Apinya mulai redup 🕯️", "Streak {streak} harimu tinggal beberapa jam lagi. Tiup lagi yuk."),
            ("Kome panik ☄️💦", "Kita sudah {streak} hari bareng. Jangan putus sekarang!"),
            ("{streak} hari. Masa berhenti di sini?", "Satu kartu saja sudah menyelamatkan streakmu 🔥"),
        ],
        "paused": [
            ("Pengingat ini sepertinya nggak mempan 😢", "Kome berhenti mengirim dulu ya. Kalau rindu, kamu tahu harus ke mana."),
        ],
        "milestone": [
            ("🔥 {streak} hari berturut-turut!", "Kamu resmi lebih konsisten dari jadwal jaga."),
            ("🔥 {streak} hari berturut-turut!", "Kome bangga. Sangat bangga. ☄️✨"),
            ("🔥 {streak} hari berturut-turut!", "Ini bukan kebetulan lagi, ini kebiasaan."),
            ("🔥 {streak} hari berturut-turut!", "Kalau konsistensi itu obat, kamu sudah di dosis terapi 💊"),
            ("🔥 {streak} hari berturut-turut!", "Hipokampusmu mengucapkan terima kasih 🧠"),
        ],
        "celebrate": [
            ("🔥 {streak} hari!", "Streak bertambah. Apinya makin besar!"),
            ("🔥 {streak} hari!", "Satu hari lagi tercatat. Kome menari ☄️💃"),
            ("🔥 {streak} hari!", "Konsisten itu keren. Kamu keren."),
        ],
        "celebrate_first": [
            ("🔥 Hari pertama!", "Streak baru dimulai. Semua spesialis juga mulai dari sini."),
        ],
        "goal_met": [
            ("Target harian beres ✅", "Istirahat dulu, dok. Besok kita lanjut."),
            ("Target tercapai 🎯", "Kome bangga. Sisanya bonus."),
        ],
        "friend_request": [("{name} ingin berteman 👋", "Terima, lalu kalian bisa saling lihat progres.")],
        "friend_accepted": [("{name} menerima permintaanmu 🤝", "Sekarang kalian berteman. Siapa duluan sampai topik berikutnya?")],
        "test": [("Halo dari Kome ☄️", "Notifikasi sudah aktif di perangkat ini. Sampai jumpa di pengingat berikutnya!")],
        "card_report": [("{name} melaporkan kartu 🩺", "Di {course}: {reason}. Cek di Kartu perlu diperbaiki.")],
    },
    "en": {
        "reminder_due": [
            ("{due} cards are waiting 👀", "They're getting restless. Five minutes, promise."),
            ("Your cards miss you 🥺", "{due} cards are due today. Don't ghost them."),
            ("Today's prescription 💊", "{due} cards, to be taken now. No pharmacy needed."),
            ("Card rounds are starting 🩺", "{due} patients, sorry, cards, are waiting on the review ward."),
            ("Kome here ☄️", "I've lined up {due} cards. You're the only one missing."),
            ("Diagnosis: forgot to study 📋", "Treatment: one short review. Prognosis: good. {due} cards waiting."),
            ("If you're reading this…", "…your phone's already in your hand. Perfect for {due} cards 😏"),
            ("Your consultant won't wait", "Neither will your cards. {due} ready for review ⏳"),
        ],
        "reminder_new": [
            ("A new topic is waiting 🌱", "You haven't touched {topic} yet. Just 7 cards?"),
            ("Nothing new learned today", "Kome has {topic} ready for you. Let's go ☄️"),
            ("Quick history 📋", "Chief complaint: hasn't studied today. Plan: open {topic}."),
            ("5 minutes, 7 cards ⏱️", "Enough for one more step in {topic}."),
            ("Your brain is hungry 🧠", "Today's menu: {topic}. Small portion, very nutritious."),
            ("Pssst… 🤫", "{topic} won't learn itself."),
        ],
        "reminder_generic": [
            ("Kome misses you ☄️", "We haven't seen each other all day. Drop by?"),
            ("A little studying? 📚", "Little by little, all the way to specialist 🩺"),
            ("Study o'clock! ⏰", "One short session today so tomorrow doesn't pile up."),
        ],
        "streak_risk": [
            ("🔥 Your {streak}-day streak is in danger!", "One short session before the day ends keeps the fire going."),
            ("Code blue! 🚨", "Your {streak}-day streak needs resuscitation. One review is enough."),
            ("Streak vitals are dropping 📉", "{streak} days in a row. Don't let it flatline tonight."),
            ("The flame is flickering 🕯️", "Your {streak}-day streak has a few hours left. Blow on it a little."),
            ("Kome is panicking ☄️💦", "We've done {streak} days together. Don't stop now!"),
            ("{streak} days. Stopping here?", "A single card saves your streak 🔥"),
        ],
        "paused": [
            ("These reminders don't seem to be working 😢", "Kome will stop sending them for now. You know where to find me."),
        ],
        "milestone": [
            ("🔥 {streak}-day streak!", "You're officially more consistent than the on-call rota."),
            ("🔥 {streak}-day streak!", "Kome is proud. Very proud. ☄️✨"),
            ("🔥 {streak}-day streak!", "That's not luck any more, that's a habit."),
            ("🔥 {streak}-day streak!", "If consistency were a drug, you'd be at a therapeutic dose 💊"),
            ("🔥 {streak}-day streak!", "Your hippocampus says thank you 🧠"),
        ],
        "celebrate": [
            ("🔥 {streak} days!", "Streak extended. The fire's getting bigger!"),
            ("🔥 {streak} days!", "Another day on the board. Kome is dancing ☄️💃"),
            ("🔥 {streak} days!", "Consistency looks good on you."),
        ],
        "celebrate_first": [
            ("🔥 Day one!", "A new streak starts here. Every specialist started somewhere."),
        ],
        "goal_met": [
            ("Daily goal done ✅", "Rest up, doc. We'll pick it up tomorrow."),
            ("Goal reached 🎯", "Kome is proud. Anything more is a bonus."),
        ],
        "friend_request": [("{name} wants to be friends 👋", "Accept and you'll see each other's progress.")],
        "friend_accepted": [("{name} accepted your request 🤝", "You're friends now. Who gets to the next topic first?")],
        "test": [("Hello from Kome ☄️", "Notifications are on for this device. See you at the next reminder!")],
        "card_report": [("{name} reported a card 🩺", "In {course}: {reason}. Have a look in Cards to fix.")],
    },
}

MILESTONES = {3, 7, 14, 21, 30, 50, 75, 100, 150, 200, 250, 300, 365}


def pick(lang: str, kind: str, seed: int, **fmt) -> tuple[str, str]:
    options = COPY.get(lang, COPY["id"]).get(kind) or COPY["id"][kind]
    title, body = options[seed % len(options)]

    class _Safe(dict):
        def __missing__(self, k):
            return ""
    return title.format_map(_Safe(fmt)), body.format_map(_Safe(fmt))
