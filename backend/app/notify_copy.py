"""What Kome (the comet ☄️) says in reminders, streak alerts and celebrations: space-themed, with a medical wink.

Each kind has several (title, body) pairs; one is picked per user per day so the wording rotates.
Placeholders: {name} {streak} {due} {topic}. Edit freely: keep the placeholders that a kind uses.
"""

COPY = {
    "id": {
        "reminder_due": [
            ("☄️ {due} kartu di orbit", "Mereka mengitarimu sejak pagi. Tarik masuk sebelum melenceng jauh."),
            ("Houston, ada {due} kartu 🛰️", "Misi ulangan siap diluncurkan. Tinggal tekan tombolnya."),
            ("Sinyal dari Kome 📡", "{due} kartu memancarkan sinyal minta diulang. Sudah terdeteksi radar."),
            ("Hitung mundur dimulai 🚀", "3… 2… 1… {due} kartu siap lepas landas bersamamu."),
            ("Hujan meteor malam ini 🌠", "Isinya {due} kartu jatuh tempo. Tangkap satu per satu."),
            ("Kartu-kartumu kangen 🥺", "{due} kartu menunggu di stasiun luar angkasa. Jangan di-ghosting ya."),
            ("Visite antariksa 🩺", "{due} pasien, eh, kartu, menunggu di bangsal gravitasi nol."),
            ("Resep dari orbit 💊", "{due} kartu, diminum sekarang. Diantar langsung oleh komet."),
        ],
        "reminder_new": [
            ("Planet baru terdeteksi 🪐", "{topic} belum pernah kamu jelajahi. Mendarat 7 kartu dulu?"),
            ("Koordinat baru dari Kome ☄️", "Tujuan hari ini: {topic}. Bahan bakar cukup untuk satu sesi."),
            ("Galaksi ilmu belum dipetakan 🔭", "{topic} masih gelap di peta bintangmu. Nyalakan yuk."),
            ("Misi eksplorasi 🚀", "Satu langkah kecil di {topic}, satu lompatan besar untuk koas."),
            ("Anamnesis dari luar angkasa 📋", "Keluhan utama: belum belajar hari ini. Rencana: luncurkan {topic}."),
            ("Pssst… 🤫", "{topic} nggak akan mengorbit sendiri ke otakmu."),
        ],
        "reminder_generic": [
            ("Kome lewat di langitmu ☄️", "Lagi melintas, sekalian mampir. Satu sesi singkat?"),
            ("Bintang belajar sedang terang ✨", "Waktu yang pas untuk sedikit ilmu sebelum gelap."),
            ("Panggilan dari stasiun CoMed 📡", "Belum ada aktivitas hari ini. Semua sistem siap kalau kamu siap."),
            ("Gravitasi kasur kuat sekali 🛏️", "Lawan sebentar, 5 menit saja, lalu kembali mendarat."),
        ],
        "streak_risk": [
            ("🔥 Streak {streak} hari keluar orbit!", "Satu sesi singkat sebelum tengah malam, dan dia kembali ke jalurnya."),
            ("Bahan bakar menipis ⛽", "Roket streak {streak} hari butuh isi ulang malam ini. Satu ulangan cukup."),
            ("Code blue di kokpit! 🚨", "Streak {streak} hari butuh resusitasi segera. Kome sudah siapkan defibrilatornya."),
            ("Ekor komet mulai redup ☄️", "{streak} hari menyala terus. Jangan biarkan padam malam ini."),
            ("Kome panik di orbit 💦", "Kita sudah {streak} hari terbang bareng. Jangan lepas sabuknya sekarang!"),
            ("Saturasi streak turun 📉", "{streak} hari berturut-turut. Satu kartu saja sudah cukup oksigennya."),
        ],
        "paused": [
            ("Sinyal kita sepertinya terputus 📡", "Kome berhenti mengirim pengingat dulu ya. Kalau rindu, kamu tahu koordinatnya."),
        ],
        "milestone": [
            ("🔥 {streak} hari berturut-turut!", "Kamu resmi lebih konsisten dari orbit bulan."),
            ("🔥 {streak} hari berturut-turut!", "Kome bangga sampai ekornya makin panjang ☄️✨"),
            ("🔥 {streak} hari berturut-turut!", "Ini bukan kebetulan lagi, ini gravitasi kebiasaan."),
            ("🔥 {streak} hari berturut-turut!", "Kalau konsistensi itu obat, kamu sudah di dosis terapi 💊"),
            ("🔥 {streak} hari berturut-turut!", "Hipokampusmu mengirim salam dari galaksi sebelah 🧠"),
        ],
        "celebrate": [
            ("🔥 {streak} hari!", "Streak bertambah. Ekor kometmu makin terang!"),
            ("🔥 {streak} hari!", "Satu hari lagi tercatat di log misi. Kome menari ☄️💃"),
            ("🔥 {streak} hari!", "Konsisten itu keren. Kamu keren, sampai ke luar angkasa."),
        ],
        "celebrate_first": [
            ("🚀 Peluncuran pertama!", "Streak baru lepas landas. Semua astronot, eh, spesialis, juga mulai dari sini."),
        ],
        "goal_met": [
            ("Misi hari ini selesai ✅", "Pendaratan mulus, dok. Istirahat dulu, besok kita terbang lagi."),
            ("Target tercapai 🎯", "Kome bangga. Sisanya bonus bintang ⭐"),
        ],
        "friend_request": [("{name} ingin berteman 👋", "Terima, lalu kalian bisa saling pantau progres dari orbit masing-masing.")],
        "friend_accepted": [("{name} menerima permintaanmu 🤝", "Sekarang kalian satu awak. Siapa duluan sampai subtopik berikutnya?")],
        "together_started": [("{name} mengajak belajar bareng 🔥", "{title}. Soalnya sama untuk semua, selesaikan supaya streak chat kalian jalan.")],
        "together_done": [("Semua sudah selesai 🔥", "{title} beres bareng-bareng. Streak chat kalian bertambah."),],
        "test": [("Halo dari Kome ☄️", "Sinyal diterima! Notifikasi sudah aktif di perangkat ini.")],
        "card_report": [("{name} melaporkan kartu 🩺", "Di {course}: {reason}. Cek di Perlu diperbaiki.")],
        "question_report": [("{name} melaporkan soal kuis 🩺", "Di {course}: {reason}. Cek di Perlu diperbaiki.")],
    },
    "en": {
        "reminder_due": [
            ("☄️ {due} cards in orbit", "They've been circling you all day. Pull them in before they drift off."),
            ("Houston, we have {due} cards 🛰️", "Review mission ready for launch. Just press the button."),
            ("Signal from Kome 📡", "{due} cards are beaming a review request. Radar has picked them up."),
            ("Countdown started 🚀", "3… 2… 1… {due} cards are ready to lift off with you."),
            ("Meteor shower tonight 🌠", "It's {due} due cards. Catch them one by one."),
            ("Your cards miss you 🥺", "{due} cards are waiting at the space station. Don't ghost them."),
            ("Zero-gravity rounds 🩺", "{due} patients, sorry, cards, are floating on the review ward."),
            ("A prescription from orbit 💊", "{due} cards, to be taken now. Delivered by comet."),
        ],
        "reminder_new": [
            ("New planet detected 🪐", "You haven't explored {topic} yet. Land 7 cards first?"),
            ("New coordinates from Kome ☄️", "Today's destination: {topic}. There's fuel for one session."),
            ("Uncharted galaxy 🔭", "{topic} is still dark on your star map. Let's light it up."),
            ("Exploration mission 🚀", "One small step in {topic}, one giant leap for your rotation."),
            ("History taken from space 📋", "Chief complaint: hasn't studied today. Plan: launch {topic}."),
            ("Pssst… 🤫", "{topic} won't orbit into your brain by itself."),
        ],
        "reminder_generic": [
            ("Kome is crossing your sky ☄️", "Just passing by, thought I'd stop. One short session?"),
            ("The study stars are bright ✨", "Good time for a little learning before it gets dark."),
            ("Call from CoMed station 📡", "No activity today yet. All systems go when you are."),
            ("Bed gravity is strong today 🛏️", "Fight it for 5 minutes, then land again."),
        ],
        "streak_risk": [
            ("🔥 Your {streak}-day streak is leaving orbit!", "One short session before midnight puts it back on course."),
            ("Fuel running low ⛽", "Your {streak}-day streak rocket needs a refill tonight. One review is enough."),
            ("Code blue in the cockpit! 🚨", "Your {streak}-day streak needs resuscitation. Kome has the defibrillator ready."),
            ("The comet tail is fading ☄️", "{streak} days burning bright. Don't let it go out tonight."),
            ("Kome is panicking in orbit 💦", "We've flown {streak} days together. Don't unbuckle now!"),
            ("Streak saturation is dropping 📉", "{streak} days in a row. A single card is enough oxygen."),
        ],
        "paused": [
            ("Looks like we lost signal 📡", "Kome will stop sending reminders for now. You know the coordinates."),
        ],
        "milestone": [
            ("🔥 {streak}-day streak!", "You're officially more consistent than the moon's orbit."),
            ("🔥 {streak}-day streak!", "Kome is so proud the tail just got longer ☄️✨"),
            ("🔥 {streak}-day streak!", "That's not luck any more, that's habit gravity."),
            ("🔥 {streak}-day streak!", "If consistency were a drug, you'd be at a therapeutic dose 💊"),
            ("🔥 {streak}-day streak!", "Your hippocampus sends greetings from the next galaxy 🧠"),
        ],
        "celebrate": [
            ("🔥 {streak} days!", "Streak extended. Your comet tail is getting brighter!"),
            ("🔥 {streak} days!", "Another day in the mission log. Kome is dancing ☄️💃"),
            ("🔥 {streak} days!", "Consistency looks good on you. Out-of-this-world good."),
        ],
        "celebrate_first": [
            ("🚀 First launch!", "A new streak lifts off. Every astronaut, sorry, specialist, started here."),
        ],
        "goal_met": [
            ("Today's mission complete ✅", "Smooth landing, doc. Rest up, we fly again tomorrow."),
            ("Goal reached 🎯", "Kome is proud. Anything more is bonus stars ⭐"),
        ],
        "friend_request": [("{name} wants to be friends 👋", "Accept and you can watch each other's progress from your own orbits.")],
        "friend_accepted": [("{name} accepted your request 🤝", "You're on the same crew now. Who reaches the next subtopic first?")],
        "together_started": [("{name} wants to study together 🔥", "{title}. Same items for everyone; finish it to keep your chat streak going.")],
        "together_done": [("Everyone finished 🔥", "{title} is done, together. Your chat streak grows."),],
        "test": [("Hello from Kome ☄️", "Signal received! Notifications are on for this device.")],
        "card_report": [("{name} reported a card 🩺", "In {course}: {reason}. Have a look in To fix.")],
        "question_report": [("{name} reported a quiz question 🩺", "In {course}: {reason}. Have a look in To fix.")],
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
