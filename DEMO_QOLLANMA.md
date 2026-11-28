# Test rejimi — qo‘llanma

Teachers Pro — ko‘p maktabli (SaaS) til o‘rganish platformasi. Bu qo‘llanma uni kompyuterda demo rejimida ishga tushirishni ko‘rsatadi.
Hech narsa deploy qilinmaydi: hammasi faqat
kompyuteringizda ishlaydi, to‘lovlar — simulyatsiya.

## 1. Bir marta o‘rnatish

Kerak: Python uchun `uv` va Node.js 22 (asl loyihadagidek).

```bash
cd TeachersPro
make setup
```

## 2. Ishga tushirish

```bash
make demo
```

Keyin brauzerda oching: **http://localhost:5173/demo**. To‘xtatish: `Ctrl+C`.
Har safar `make demo` demo ma’lumotlarni yangidan yaratadi.

Docker, PostgreSQL va Telegram bot kerak emas (SQLite ishlatiladi).

## 3. Kim bo‘lib kirish

`/demo` sahifasida tanlaysiz:

| Kim | Nima ko‘rasiz |
| --- | --- |
| Platforma egasi (999) | To‘lovlar konsoli: chekni tasdiqlash, “vaqtni oldinga surish”, yangi maktab yaratish |
| Hangeul ustozi (2000) | Koreys maktabi admin paneli: Til va bo‘limlar, Extra Practice, Marafonlar, Resurslar, To‘lovlar |
| Türkçe ustozi (3000) | Sinov muddati 2 kunda tugaydi — setup to‘lovi, test karta bilan to‘lash |
| Dilnoza (2001) | Koreys o‘quvchisi: “Yana” → 한국어 — butun ilova koreyschaga o‘tadi |
| Anna (4001) | Obunasi to‘xtatilgan maktab: “Ilova vaqtincha to‘xtatilgan” oynasi |

Test kartalar: `8600 0000 0000 0001` — muvaffaqiyatli, `8600 0000 0000 0002` — mablag‘ yetarli emas.

## 4. Sinab ko‘rish uchun ssenariylar

1. **Yangi o‘qituvchi**: egasi → To‘lovlar konsoli → “Yangi maktab” (masalan, id `arabic`,
   ustoz ID `5000`). Keyin `/demo` → “Boshqa ID bilan kirish” → `5000` → Admin panel.
   Yangi ustoz birinchi kirganda **sozlash ustasi** ochiladi (nom, tillar, bo‘limlar, shablonlar).
   O‘quvchi sifatida: istalgan yangi ID (masalan, `5001`) + maktab `arabic` → Mini App;
   demo rejimda u avtomatik tasdiqlangan bo‘ladi.
2. **Bloklash**: egasi → Test soati → “+30 kun” ikki marta → Hangeul “To‘xtatilgan” bo‘ladi,
   Dilnoza ilovani ocholmaydi. “Bugunga qaytarish” — hammasi qaytadi.
3. **AI**: Hangeul’ning AI to‘lovi tasdiq kutyapti → egasi “Tasdiqlash” bosadi → AI faol.
4. **Bo‘lim o‘chirish**: Hangeul ustozi → Til va bo‘limlar → “Marafon” ni o‘chiradi →
   o‘quvchi bosh sahifasida marafon yo‘qoladi.

Texnik tafsilotlar: `docs/saas.md`.

## Yangi: bo'lim quruvchi, fayldan import, /start

Ishga tushirish o'sha-o'sha: `make demo` → http://localhost:5173/demo (8000-port faqat API, u yerda sahifa yo'q).

- **http://localhost:5173/start** — ommaviy sahifa: xususiy ustozlar / o'quv markazlari / universitetlar. Kategoriyani bossangiz imkoniyatlari ikonkalar bilan chiqadi. Pastdagi forma maktabni o'zi ochadi (demoda Telegram ID yozasiz, masalan 7777) va to'g'ridan-to'g'ri admin paneldagi sozlash ustasiga olib o'tadi.
- **Admin → Bo'lim quruvchi** — istalgan tilda: so'z yo'li (kunlar), unit o'yinlari (Enterprise 3 kabi), shakllar jadvali (Irregular verbs kabi, ustun nomlarini o'zingiz berasiz), tashqi mashq (H5P/Wordwall/Quizlet). Excel/CSV yuklaysiz yoki Excel'dan nusxa olib qo'yasiz.
- **Admin → Extra Practice → "Faylni tashlang"** — grammatika savollari Excel/CSV'da (har qator bitta savol: unit, mavzu, savol, A/B/C yoki options, javob, izoh). Tizim Unit → mavzu bo'yicha to'plamlarga ajratadi, har unitga aralash test qo'shadi, saqlashdan oldin ko'rsatadi. Ustun nomlari o'zbek/ingliz/rus/koreys/turk tilida tanib olinadi; tanilmasa (GROQ_API_KEY bo'lsa) AI faqat ustunlarni aniqlab beradi.
- **Marafon turlari:** kunlik vazifalar, ketma-ket kunlar, ball poygasi, bo'limni tugatish.
- **Battle** — o'qituvchining istalgan so'z bo'limidan o'ynash mumkin.
- **Lug'at bug'i tuzatildi:** Enterprise 3 / Beginner 1000 endi faqat asosiy maktabda; boshqa maktablar so'zlarni Bo'lim quruvchida yaratadi va kursga biriktiradi.

Sinab ko'rish: Hangeul ustozi (2000) → Bo'lim quruvchi; Dilnoza (2001) → Mashq → "Mavzuli so'z o'yinlari"; Türkçe ustozi (3000) → Extra Practice → fayl yuklash.

## Yangi: admin paneldagi "Bo'limlar" va Reading

- **Admin → Bo'limlar** — o'quvchi ilovasidagi 8 ta bo'lim xuddi shu ikonkalar bilan: Kurslarim, Extra Practice, Daily Task, Marafonlar, O'yinlar, Natijalar, Reyting, Resurslar. Bo'limni bosasiz va to'ldirasiz. Tepada "Bo'limlar › Extra Practice › Reading" yo'li ko'rinadi.
- **Extra Practice** ichida 6 ta ko'nikma: Vocabulary, Grammar, Reading, Listening, Speaking, Writing (Listening va Writing hozircha "Tez orada").
- **Reading:** "Kitoblar (PDF)" → PDF tanlang, nom, muallif, daraja → Yuklash. Kitob darhol o'quvchining Mashq → O'qish → Library bo'limida chiqadi: streak, kunlik maqsad, Calendar, My words, Notes, Journal, Badges, so'zni bosib tarjima, ovozli o'qish — hammasi Laylo'dagidek.
- Kitob istalgan tilda bo'lishi mumkin: turk maktabida so'zni bossangiz turkcha so'z sifatida tarjima qilinadi va turkcha ovozda o'qiladi.

Sinab ko'rish: Türkçe ustozi (3000) → Bo'limlar → Extra Practice → Reading (demo kitob "Küçük Kedi Pamuk" bor, o'zingiz ham PDF yuklang); Emre (3001) → Mashq → O'qish.

## Yangi: Vocabulary (lug'at turlari)

- **Admin → Bo'limlar → Extra Practice → Vocabulary** — lug'at turlari ro'yxati (Beginner 1000 / Enterprise 3 kabi). "Yangi lug'at turi": nom, "Unitlar bo'yicha o'yinlar" yoki "Kunlik so'z yo'li", ikonka, rang.
- Turning ichida faqat **CSV yuklanadi**. Pastida format yozilgan: `unit, word, translation, definition, example`. Tarjima yoki ta'rifdan kamida bittasi bo'lishi kerak. Misol gapda so'zning o'zi bo'lsa, "Fill the Gap" o'yini avtomatik tuziladi. Yuklangandan keyin unitlar va so'zlar soni ko'rinadi.
- O'quvchi: Mashq → Lug'at → tur → unitlar (Davom etish, Aralash, Xatolar) → unit ichida **Yo'nalish** (maktab tiliga qarab, masalan `TR → UZ / UZ → TR`) va 4 ta o'yin: Flashcards + Test, Fill the Gap, Juftlash, Spelling Sprint (60 soniya).

Sinab ko'rish: Türkçe ustozi (3000) → Bo'limlar → Extra Practice → Vocabulary; Emre (3001) → Mashq → Lug'at → Kelimeler.
