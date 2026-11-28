"""Bot copy in Uzbek and English. Keep user-facing strings here, not in handlers."""

TEXTS: dict[str, dict[str, str]] = {
    "welcome": {
        "uz": (
            "Assalomu alaykum, <b>{name}</b>! 👋\n\n"
            "<b>Laylo Ustozpro</b> — ingliz tilini video darslar, mashqlar va "
            "worksheet'lar orqali o'rganish platformasi.\n\n"
            "Boshlash uchun pastdagi tugmani bosing."
        ),
        "en": (
            "Hello, <b>{name}</b>! 👋\n\n"
            "<b>Laylo Ustozpro</b> is a platform for learning English through video lessons, "
            "practice activities and worksheets.\n\n"
            "Tap the button below to get started."
        ),
    },
    "open_app": {"uz": "📚 Darslarni ochish", "en": "📚 Open lessons"},
    "app_not_configured": {
        "uz": "Mini App hali sozlanmagan. Keyinroq urinib ko'ring.",
        "en": "The Mini App is not configured yet. Please try again later.",
    },
    "approved": {
        "uz": "🎉 Tabriklaymiz! <b>{course}</b> kursiga kirish ochildi.\n{expiry}",
        "en": "🎉 Congratulations! You now have access to <b>{course}</b>.\n{expiry}",
    },
    "expiry_until": {"uz": "Muddat: {date} gacha.", "en": "Access until {date}."},
    "expiry_unlimited": {"uz": "Muddat: cheklanmagan.", "en": "Access: unlimited."},
    "rejected": {
        "uz": "Afsuski, <b>{course}</b> kursiga so'rovingiz tasdiqlanmadi.",
        "en": "Unfortunately, your request for <b>{course}</b> was not approved.",
    },
    "revoked": {
        "uz": "<b>{course}</b> kursiga kirish yopildi.",
        "en": "Your access to <b>{course}</b> has been closed.",
    },
    # --- App access (teacher approval) ---
    "access_intro": {
        "uz": (
            "Assalomu alaykum! 👋\n\n<b>Laylo Ustozpro</b> ilovasidan faqat ustoz tasdiqlagan "
            "o'quvchilar foydalana oladi. Ikki savolga javob bering — so'rovingiz ustozga yuboriladi."
        ),
        "en": (
            "Hello! 👋\n\nOnly students approved by the teacher can use <b>Laylo Ustozpro</b>. "
            "Answer two questions and your request will be sent to the teacher."
        ),
    },
    "access_ask_name": {
        "uz": "1️⃣ Ism va familiyangizni yozing (masalan: <i>Aziza Karimova</i>):",
        "en": "1️⃣ Type your first name and surname (e.g. <i>Aziza Karimova</i>):",
    },
    "access_bad_name": {
        "uz": "Iltimos, ism va familiyangizni to'liq yozing (3-64 belgi).",
        "en": "Please type your full name (3-64 characters).",
    },
    "access_ask_group": {
        "uz": "2️⃣ Sinfingizni yozing yoki tanlang (masalan: <i>10-A</i>):",
        "en": "2️⃣ Type or choose your class (e.g. <i>10-A</i>):",
    },
    "access_bad_group": {
        "uz": "Sinfingizni qisqa yozing (masalan: 10-A), 20 belgigacha.",
        "en": "Type your class briefly (e.g. 10-A), up to 20 characters.",
    },
    "access_sent": {
        "uz": "⏳ <b>So'rovingiz ustozga yuborildi.</b>\n\nQabul qilingach, shu yerga xabar keladi.",
        "en": "⏳ <b>Your request has been sent to the teacher.</b>\n\nYou'll get a message here once it's approved.",
    },
    "access_pending": {
        "uz": "⏳ So'rovingiz hali ko'rib chiqilmoqda. Ustoz qabul qilgach, xabar olasiz.",
        "en": "⏳ Your request is still being reviewed. You'll get a message once it's approved.",
    },
    "access_wait": {
        "uz": "So'rovingiz rad etilgan. Qayta so'rovni {minutes} daqiqadan keyin yuborishingiz mumkin.",
        "en": "Your request was declined. You can send a new one in {minutes} min.",
    },
    "access_needed": {
        "uz": "Bu funksiyadan foydalanish uchun ustoz tasdiqlashi kerak. /start bosing.",
        "en": "You need the teacher's approval to use this. Press /start.",
    },
    "class_joined": {
        "uz": "🏫 Siz <b>{name}</b> sinfiga qo'shildingiz.",
        "en": "🏫 You joined the class <b>{name}</b>.",
    },
    "access_pick_class": {
        "uz": "Iltimos, sinfingizni pastdagi tugmalardan tanlang 👇",
        "en": "Please choose your class with the buttons below 👇",
    },
    "other_teacher": {
        "uz": "Siz boshqa ustozning o'quvchisisiz. O'z ustozingiz botidan foydalaning 🙂",
        "en": "You are already a student of another teacher. Please use your teacher's bot 🙂",
    },
    # --- Daily speaking task ---
    "speaking_task": {
        "uz": (
            "🎤 <b>Bugungi gapirish vazifasi</b> · {level}\n\n"
            "<b>{title}</b>\n{prompt}\n{questions}\n"
            "Javobingizni shu chatga <b>ovozli xabar</b> qilib yuboring ({minutes} daqiqagacha). "
            "AI bir necha soniyada baholab beradi."
        ),
        "en": (
            "🎤 <b>Today's speaking task</b> · {level}\n\n<b>{title}</b>\n{prompt}\n{questions}\n"
            "Send your answer to this chat as a <b>voice message</b> (up to {minutes} min). "
            "AI will give you feedback in a few seconds."
        ),
    },
    "school_closed": {
        "uz": "Bu maktabning obunasi tugagan. Ustozingiz to‘lovni yangilagach, hammasi qayta ochiladi.",
        "en": "This school's subscription has ended. It reopens as soon as your teacher renews it.",
        "ru": "Подписка школы закончилась. Всё откроется, как только преподаватель её продлит.",
        "ko": "이 학원의 구독이 만료되었습니다. 선생님이 갱신하면 다시 열립니다.",
        "tr": "Bu okulun aboneliği sona erdi. Öğretmeniniz yenilediğinde her şey yeniden açılır.",
    },
    "speaking_ai_off": {
        "uz": "✅ Javobingiz saqlandi. AI tekshiruvi hozir o‘chirilgan — ustozingiz o‘zi ko‘rib chiqadi.",
        "en": "✅ Your answer is saved. AI checking is off right now — your teacher will review it.",
        "ru": "✅ Ответ сохранён. Проверка ИИ сейчас выключена — преподаватель проверит сам.",
        "ko": "✅ 답변이 저장되었습니다. AI 평가는 현재 꺼져 있어 선생님이 직접 확인합니다.",
        "tr": "✅ Cevabınız kaydedildi. Yapay zekâ kontrolü şu an kapalı — öğretmeniniz inceleyecek.",
    },
    "billing_due": {
        "uz": "💳 {school}: «{product}» obunasi {days} kundan keyin tugaydi. Admin panel → To‘lovlar.",
        "en": "💳 {school}: the “{product}” subscription ends in {days} day(s). Admin panel → Billing.",
    },
    "billing_overdue": {
        "uz": "⚠️ {school}: «{product}» obunasi muddati o‘tdi. {grace} kun ichida to‘lanmasa, to‘xtatiladi. Admin panel → To‘lovlar.",
        "en": "⚠️ {school}: the “{product}” subscription is overdue. It will be paused unless paid within {grace} day(s). Admin panel → Billing.",
    },
    "speaking_checking": {"uz": "⏳ Javobingiz tekshirilmoqda…", "en": "⏳ Checking your answer…"},
    "speaking_too_long": {
        "uz": "Ovozli xabar juda uzun. Iltimos, {minutes} daqiqagacha bo'lgan javob yuboring.",
        "en": "The voice message is too long. Please keep it under {minutes} min.",
    },
    "speaking_limit": {
        "uz": "Bugun uchun {count} ta urinish tugadi. Ertaga yangi mavzu bo'ladi! 💪",
        "en": "You have used all {count} attempts for today. A new topic comes tomorrow! 💪",
    },
    "speaking_failed": {
        "uz": "😔 AI hozir javob bera olmadi. Bu urinish hisoblanmadi, "
        "birozdan keyin qayta yuboring.",
        "en": "😔 The AI couldn't respond right now. This attempt doesn't count, please try again "
        "in a little while.",
    },
    "speaking_result": {"uz": "🎤 <b>{title}</b> — natija", "en": "🎤 <b>{title}</b>: result"},
    "speaking_score": {"uz": "Ball", "en": "Score"},
    "speaking_strengths": {"uz": "✅ Yaxshi tomonlari", "en": "✅ Strengths"},
    "speaking_corrections": {"uz": "✏️ Tuzatishlar", "en": "✏️ Corrections"},
    "speaking_pronunciation": {"uz": "🗣 Talaffuz", "en": "🗣 Pronunciation"},
    "speaking_improved": {"uz": "💡 Yaxshilangan variant", "en": "💡 Improved answer"},
    "speaking_heard": {"uz": "📝 Siz aytdingiz", "en": "📝 You said"},
    "speaking_attempts_left": {
        "uz": "Bugun yana {left} ta urinish qoldi.",
        "en": "{left} more attempt(s) left today.",
    },
}


def t(key: str, lang: str | None = "uz", **kwargs: object) -> str:
    variants = TEXTS[key]
    text = variants.get(lang or "uz") or variants["uz"]
    return text.format(**kwargs) if kwargs else text
