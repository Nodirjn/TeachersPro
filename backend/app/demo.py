"""Demo data for trying the multi-school platform locally (never in production).

    uv run python -m app.cli demo seed      # needs DATABASE_URL; SQLite works

Four schools show every case:
- **laylo**   English, the platform's own school (never billed), full content.
- **hangeul** Korean, paid; AI add-on waiting for the owner to confirm a transfer.
- **turkce**  Turkish, still on the free trial that ends in 2 days (reminders).
- **deutsch** German, overdue past the grace days: suspended (students see "closed").
"""

from __future__ import annotations

import json
from datetime import timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.time import utcnow
from app.models import (
    AccessStatus,
    Collection,
    Course,
    CourseAccess,
    Lesson,
    Marathon,
    MarathonDay,
    MarathonEntry,
    PointsEvent,
    PracticeSet,
    Resource,
    Subscription,
    Teacher,
    Unit,
    User,
    UserRole,
    VideoProvider,
)
from app.services import billing, grammar, sections, teachers

CONTENT = Path(__file__).resolve().parents[2] / "content"
OWNER = 999

PERSONAS: list[dict[str, Any]] = [
    {"role": "owner", "name": "Platforma egasi (siz)", "telegram_id": OWNER, "school": "laylo"},
    {
        "role": "teacher",
        "name": "Ustoz: Hangeul Academy (koreys)",
        "telegram_id": 2000,
        "school": "hangeul",
    },
    {
        "role": "teacher",
        "name": "Ustoz: Türkçe Merkezi (turk)",
        "telegram_id": 3000,
        "school": "turkce",
    },
    {
        "role": "teacher",
        "name": "Ustoz: Deutsch Plus (nemis)",
        "telegram_id": 4000,
        "school": "deutsch",
    },
    {
        "role": "student",
        "name": "O‘quvchi Aziza — Laylo (ingliz)",
        "telegram_id": 1001,
        "school": "laylo",
    },
    {
        "role": "student",
        "name": "O‘quvchi Dilnoza — Hangeul (koreys)",
        "telegram_id": 2001,
        "school": "hangeul",
    },
    {
        "role": "student",
        "name": "O‘quvchi Jasur — Hangeul (koreys)",
        "telegram_id": 2002,
        "school": "hangeul",
    },
    {
        "role": "student",
        "name": "O‘quvchi Emre — Türkçe (turk)",
        "telegram_id": 3001,
        "school": "turkce",
    },
    {
        "role": "student",
        "name": "O‘quvchi Anna — Deutsch (to‘xtatilgan)",
        "telegram_id": 4001,
        "school": "deutsch",
    },
]

STUDENTS = {
    "laylo": [(1001, "Aziza"), (1002, "Bobur"), (1003, "Kamola")],
    "hangeul": [(2001, "Dilnoza"), (2002, "Jasur"), (2003, "Madina")],
    "turkce": [(3001, "Emre"), (3002, "Sevara")],
    "deutsch": [(4001, "Anna")],
}

KOREAN_SETS: list[dict[str, Any]] = [
    {
        "title": "이에요 / 예요 — “bo‘lmoq”",
        "group": "Unit 1",
        "skill": "grammar",
        "level": "A1",
        "description": "Undosh bilan tugagan so‘z + 이에요, unli bilan tugagan so‘z + 예요.",
        "questions": [
            {
                "type": "mcq",
                "question": "저는 학생___.",
                "options": ["이에요", "예요", "이다", "있어요"],
                "answer": "이에요",
                "explanation_uz": "학생 undosh (ㅇ) bilan tugaydi → 이에요.",
            },
            {
                "type": "mcq",
                "question": "이건 사과___.",
                "options": ["예요", "이에요", "가요", "해요"],
                "answer": "예요",
                "explanation_uz": "사과 unli bilan tugaydi → 예요.",
            },
            {
                "type": "mcq",
                "question": "제 이름은 민수___.",
                "options": ["예요", "이에요", "을", "가"],
                "answer": "예요",
                "explanation_uz": "민수 unli bilan tugaydi → 예요.",
            },
            {
                "type": "gap_fill",
                "sentence": "여기는 학교___.",
                "answers": ["예요"],
                "explanation_uz": "학교 unli bilan tugaydi → 예요.",
            },
            {
                "type": "error_correction",
                "sentence": "저는 의사이에요.",
                "error_word": "의사이에요",
                "options": ["의사예요", "의사이예요", "의사에요"],
                "answer": "의사예요",
                "explanation_uz": "의사 unli bilan tugaydi → 예요.",
            },
            {
                "type": "word_order",
                "words": ["저는", "한국", "사람이에요"],
                "answers": ["저는 한국 사람이에요"],
                "explanation_uz": "Ega + ot + 이에요.",
            },
        ],
    },
    {
        "title": "Kelishik qo‘shimchalari: 은/는, 이/가, 을/를",
        "group": "Unit 2",
        "skill": "grammar",
        "level": "A1",
        "description": "Undoshdan keyin: 은, 이, 을. Unlidan keyin: 는, 가, 를.",
        "questions": [
            {
                "type": "mcq",
                "question": "저___ 학생이에요.",
                "options": ["는", "은", "이", "를"],
                "answer": "는",
                "explanation_uz": "저 unli bilan tugaydi → 는.",
            },
            {
                "type": "mcq",
                "question": "책___ 있어요.",
                "options": ["이", "가", "를", "는"],
                "answer": "이",
                "explanation_uz": "책 undosh bilan tugaydi → 이.",
            },
            {
                "type": "mcq",
                "question": "커피___ 마셔요.",
                "options": ["를", "을", "이", "가"],
                "answer": "를",
                "explanation_uz": "To‘ldiruvchi, unlidan keyin → 를.",
            },
            {
                "type": "mcq",
                "question": "밥___ 먹어요.",
                "options": ["을", "를", "가", "는"],
                "answer": "을",
                "explanation_uz": "To‘ldiruvchi, undoshdan keyin → 을.",
            },
            {
                "type": "gap_fill",
                "sentence": "친구___ 와요.",
                "answers": ["가"],
                "explanation_uz": "Ega, unlidan keyin → 가.",
            },
            {
                "type": "word_order",
                "words": ["사과를", "저는", "먹어요"],
                "answers": ["저는 사과를 먹어요"],
                "explanation_uz": "Ega + to‘ldiruvchi + fe’l (fe’l oxirida).",
            },
        ],
    },
    {
        "title": "Salomlashish va raqamlar",
        "group": "Unit 1",
        "skill": "vocabulary",
        "level": "A1",
        "description": "Kundalik iboralar va sino-koreys raqamlari.",
        "questions": [
            {
                "type": "mcq",
                "question": "“Assalomu alaykum” (rasmiy)",
                "options": ["안녕하세요", "감사합니다", "죄송합니다", "안녕히 가세요"],
                "answer": "안녕하세요",
                "explanation_uz": "안녕하세요 — eng ko‘p ishlatiladigan salom.",
            },
            {
                "type": "mcq",
                "question": "“Rahmat”",
                "options": ["감사합니다", "안녕하세요", "괜찮아요", "네"],
                "answer": "감사합니다",
                "explanation_uz": "감사합니다 — rasmiy “rahmat”.",
            },
            {
                "type": "mcq",
                "question": "3 (sino-koreys raqam)",
                "options": ["삼", "셋", "사", "오"],
                "answer": "삼",
                "explanation_uz": "일, 이, 삼 — sino-koreys; 하나, 둘, 셋 — sof koreys.",
            },
            {
                "type": "mcq",
                "question": "“Xayr” (ketayotgan odamga)",
                "options": ["안녕히 가세요", "안녕히 계세요", "안녕하세요", "잘 자요"],
                "answer": "안녕히 가세요",
                "explanation_uz": "Ketayotganga — 가세요, qolayotganga — 계세요.",
            },
            {
                "type": "gap_fill",
                "sentence": "만나서 ___.",
                "answers": ["반갑습니다", "반가워요"],
                "explanation_uz": "만나서 반갑습니다 — “Tanishganimdan xursandman”.",
            },
        ],
    },
]

TURKISH_SET = {
    "title": "Olmak: -(y)ım, -sın, -(y)ız",
    "group": "Ünite 1",
    "skill": "grammar",
    "level": "A1",
    "description": "Shaxs qo‘shimchalari: ben öğrenciyim, sen öğrencisin, biz öğrenciyiz.",
    "questions": [
        {
            "type": "mcq",
            "question": "Ben öğrenci___.",
            "options": ["yim", "sin", "dir", "yiz"],
            "answer": "yim",
            "explanation_uz": "Ben → -(y)im: öğrenciyim.",
        },
        {
            "type": "mcq",
            "question": "Sen nerede___?",
            "options": ["sin", "yim", "dir", "siniz"],
            "answer": "sin",
            "explanation_uz": "Sen → -sin: neredesin.",
        },
        {
            "type": "mcq",
            "question": "Biz Özbek___.",
            "options": ["iz", "im", "sin", "ler"],
            "answer": "iz",
            "explanation_uz": "Biz → -iz: Özbekiz.",
        },
        {
            "type": "gap_fill",
            "sentence": "Merhaba, nasıl___?",
            "answers": ["sın", "sınız"],
            "explanation_uz": "Nasılsın? / Nasılsınız? (hurmat bilan).",
        },
    ],
}


async def _school(
    session: AsyncSession,
    slug: str,
    name: str,
    admin: int,
    target: str,
    ui: list[str],
    title: str,
    tagline: str,
    color: str,
) -> Teacher:
    teacher = await session.scalar(select(Teacher).where(Teacher.slug == slug))
    if teacher is None:
        teacher = await teachers.create_demo_teacher(session, slug, name, [admin])
    teacher.target_language, teacher.ui_languages, teacher.default_language = target, ui, ui[0]
    teacher.app_title, teacher.tagline, teacher.brand_color = title, tagline, color
    teacher.setup_done = True
    await session.commit()
    return teacher


async def _students(
    session: AsyncSession, teacher: Teacher, people: list[tuple[int, str]]
) -> list[User]:
    out = []
    for telegram_id, name in people:
        user = await session.scalar(select(User).where(User.telegram_id == telegram_id))
        if user is None:
            user = User(telegram_id=telegram_id, teacher_id=teacher.id, first_name=name)
            session.add(user)
        user.real_name = name
        user.role = UserRole.STUDENT
        user.access = AccessStatus.APPROVED
        user.language = teacher.default_language
        user.group_name = "A1-1"
        out.append(user)
    await session.commit()
    return out


async def _sets(
    session: AsyncSession, teacher: Teacher, items: list[dict[str, Any]]
) -> list[PracticeSet]:
    out = []
    for i, data in enumerate(items, 1):
        item = PracticeSet(
            teacher_id=teacher.id,
            position=i,
            published=True,
            **{**data, "questions": sections.clean_questions(data["questions"])},
        )
        session.add(item)
        out.append(item)
    await session.commit()
    return out


async def _marathon(
    session: AsyncSession,
    teacher: Teacher,
    title: str,
    prize: str,
    days: list[tuple[str, list[dict]]],
) -> Marathon:
    marathon = Marathon(
        teacher_id=teacher.id, title=title, prize=prize, day_points=10, published=True
    )
    session.add(marathon)
    await session.flush()
    for n, (day_title, tasks) in enumerate(days, 1):
        session.add(MarathonDay(marathon_id=marathon.id, day=n, title=day_title, tasks=tasks))
    await session.commit()
    return marathon


async def _resources(session: AsyncSession, teacher: Teacher, items: list[dict[str, str]]) -> None:
    for i, data in enumerate(items, 1):
        session.add(Resource(teacher_id=teacher.id, position=i, published=True, **data))
    await session.commit()


async def _course(
    session: AsyncSession, teacher: Teacher, title: str, units: list[tuple[str, list[str]]]
) -> None:
    course = Course(
        teacher_id=teacher.id,
        slug=title.lower().replace(" ", "-")[:40],
        title=title,
        description="Demo kurs: ustoz darslarni admin paneldan to‘ldiradi.",
        level="A1",
        access=CourseAccess.PUBLIC,
        sequential=True,
        is_published=True,
        edited_in_panel=True,
        units=[],
    )
    number = 0
    for u_i, (unit_title, lessons) in enumerate(units):
        unit = Unit(number=u_i + 1, title=unit_title, position=u_i, lessons=[])
        for l_i, lesson_title in enumerate(lessons):
            number += 1
            unit.lessons.append(
                Lesson(
                    number=number,
                    title=lesson_title,
                    position=l_i,
                    video_provider=VideoProvider.NONE,
                    duration_seconds=0,
                    is_published=True,
                    is_free_preview=True,
                    activities=[],
                )
            )
        course.units.append(unit)
    session.add(course)
    await session.commit()


async def _pay(session: AsyncSession, teacher: Teacher, product: str, months: int = 1) -> None:
    settings = get_settings()
    invoice = await billing.create_invoice(session, teacher, product, months, settings)
    await billing.pay_with_card(session, invoice, "8600000000000001", settings)


async def _paid_until(session: AsyncSession, teacher: Teacher, product: str, days: float) -> None:
    sub = await session.scalar(
        select(Subscription).where(
            Subscription.teacher_id == teacher.id, Subscription.product == product
        )
    )
    assert sub is not None
    sub.paid_until = utcnow() + timedelta(days=days)
    await session.commit()


async def _progress(
    session: AsyncSession, students: list[User], sets: list[PracticeSet], marathon: Marathon | None
) -> None:
    """Give the first students some results so the leaderboard has rows."""
    for n, user in enumerate(students):
        for practice in sets[: max(1, len(sets) - n)]:
            answers = {}
            for i, q in enumerate(practice.questions):
                wrong = (i + n) % 4 == 3  # a few mistakes, different per student
                if q["type"] == "mcq":
                    answers[q["id"]] = q["options"][1] if wrong else q["answer"]
                elif q["type"] == "error_correction":
                    span = grammar.error_span(q) or (0, 1)
                    answers[q["id"]] = {"word": span[0], "option": q["answer"]}
                else:
                    answers[q["id"]] = "" if wrong else q["answers"][0]
            await sections.grade_set(session, user, practice, answers)
        if marathon is not None:
            entry = MarathonEntry(
                user_id=user.id,
                marathon_id=marathon.id,
                joined_on=sections.local_today() - timedelta(days=3 - min(n, 2)),
                done={},
            )
            session.add(entry)
            await session.commit()
            for day in range(1, 3 - min(n, 2) + 1):
                await sections.complete_day(session, user, marathon, day, sections.local_today())


# --- Collections: sections the teacher builds (any language) ---------------------------------

KO_WORDS = """day,term,translation,transcription
1,안녕하세요,salom,annyeonghaseyo
1,감사합니다,rahmat,gamsahamnida
1,네,ha,ne
1,아니요,yo‘q,aniyo
1,죄송합니다,kechirasiz,joesonghamnida
1,안녕히 가세요,xayr (ketayotganga),annyeonghi gaseyo
1,만나서 반갑습니다,tanishganimdan xursandman,mannaseo bangapseumnida
1,괜찮아요,hechqisi yo‘q,gwaenchanayo
1,잠깐만요,bir daqiqa,jamkkanmanyo
1,실례합니다,uzr (e’tibor so‘rash),sillyehamnida
2,사람,odam,saram
2,친구,do‘st,chingu
2,가족,oila,gajok
2,어머니,ona,eomeoni
2,아버지,ota,abeoji
2,학생,o‘quvchi,haksaeng
2,선생님,o‘qituvchi,seonsaengnim
2,아이,bola,ai
2,이름,ism,ireum
2,나라,davlat,nara
3,학교,maktab,hakgyo
3,집,uy,jip
3,회사,kompaniya,hoesa
3,병원,kasalxona,byeongwon
3,식당,oshxona,sikdang
3,가게,do‘kon,gage
3,은행,bank,eunhaeng
3,역,bekat,yeok
3,공원,bog‘,gongwon
3,도서관,kutubxona,doseogwan
4,물,suv,mul
4,밥,guruch,bap
4,빵,non,ppang
4,고기,go‘sht,gogi
4,사과,olma,sagwa
4,커피,qahva,keopi
4,차,choy,cha
4,우유,sut,uyu
4,김치,kimchi,gimchi
4,과일,meva,gwail
"""

KO_VERBS = """form1,form2,form3,form4,translation
가다,가요,갔어요,갈 거예요,bormoq
오다,와요,왔어요,올 거예요,kelmoq
먹다,먹어요,먹었어요,먹을 거예요,yemoq
마시다,마셔요,마셨어요,마실 거예요,ichmoq
보다,봐요,봤어요,볼 거예요,ko‘rmoq
하다,해요,했어요,할 거예요,qilmoq
공부하다,공부해요,공부했어요,공부할 거예요,dars qilmoq
자다,자요,잤어요,잘 거예요,uxlamoq
읽다,읽어요,읽었어요,읽을 거예요,o‘qimoq
듣다,들어요,들었어요,들을 거예요,tinglamoq
"""

TR_VERBS = """form1,form2,form3,translation
gitmek,gitti,gidecek,bormoq
gelmek,geldi,gelecek,kelmoq
yapmak,yaptı,yapacak,qilmoq
okumak,okudu,okuyacak,o‘qimoq
yazmak,yazdı,yazacak,yozmoq
içmek,içti,içecek,ichmoq
yemek,yedi,yiyecek,yemoq
görmek,gördü,görecek,ko‘rmoq
almak,aldı,alacak,olmoq
vermek,verdi,verecek,bermoq
"""

TR_WORDS = """unit,term,translation,example
1,merhaba,salom,Merhaba! Nasılsın?
1,teşekkürler,rahmat,Yardımın için teşekkürler.
1,evet,ha,"Evet, ben öğrenciyim."
1,hayır,yo‘q,Hayır, kahve istemiyorum.
1,günaydın,xayrli tong,Günaydın anne!
1,iyi akşamlar,xayrli kech,Herkese iyi akşamlar.
1,hoşça kal,xayr,"Hoşça kal, yarın görüşürüz."
1,lütfen,iltimos,Bir çay lütfen.
2,anne,ona,Annem çok güzel yemek yapar.
2,baba,ota,Babam bir doktor.
2,kardeş,aka-uka / opa-singil,Benim bir kardeşim var.
2,arkadaş,do‘st,Arkadaşım okulda.
2,çocuk,bola,Çocuk parkta oynuyor.
2,aile,oila,Ailem büyük.
2,kız,qiz,Küçük kız kitap okuyor.
2,oğul,o‘g‘il,Onların bir oğlu var.
"""


async def _collection(
    session: AsyncSession,
    teacher: Teacher,
    kind: str,
    title: str,
    icon: str,
    color: str,
    placement: str,
    table: str = "",
    subtitle: str = "",
    **config: Any,
) -> Collection:
    from app.services import collections

    last = len(
        list(
            await session.scalars(select(Collection.id).where(Collection.teacher_id == teacher.id))
        )
    )
    col = Collection(
        teacher_id=teacher.id,
        kind=kind,
        title=title,
        subtitle=subtitle,
        icon=icon,
        color=color,
        placement=placement,
        published=True,
        position=last + 1,
        config={"per_day": 10, **config},
    )
    session.add(col)
    await session.commit()
    if table:
        rows = collections.read_table("x.csv", table.encode())
        await collections.replace_items(session, col, collections.items_from_rows(kind, rows))
    return col


async def _learned(session: AsyncSession, user: User, col: Collection, groups: set[int]) -> None:
    from app.services import collections

    for item in await collections.items_of(session, col.id):
        if item.group in groups:
            await collections.answer(session, col, user, item.id, "flashcards", True, None)


async def _active_days(session: AsyncSession, user: User, days: int) -> None:
    for back in range(1, days + 1):
        day = sections.local_today() - timedelta(days=back)
        session.add(
            PointsEvent(
                teacher_id=user.teacher_id,
                user_id=user.id,
                source="active",
                ref=day.isoformat(),
                points=0,
                created_at=utcnow() - timedelta(days=back),
            )
        )
    await session.commit()


async def _book(
    session: AsyncSession, teacher: Teacher, file: str, title: str, author: str, level: str
) -> None:
    """A reading book (PDF) in the school's library, as if the teacher uploaded it."""
    from app.models import ReadingMaterial
    from app.services import reading

    path = CONTENT / "demo" / file
    if not path.exists():
        return
    data = path.read_bytes()
    key, pages = reading.store_pdf(data)
    m = ReadingMaterial(
        teacher_id=teacher.id,
        title=title,
        author=author,
        level=level,
        file_key=key,
        file_size=len(data),
        total_pages=pages,
        active=True,
        created_by=OWNER,
    )
    session.add(m)
    await session.commit()
    reading.make_cover(m)


async def seed(session: AsyncSession) -> list[dict[str, Any]]:
    from app.services.content import read_course_file, upsert_course
    from app.services.vocab import load_deck, read_vocab_csv

    settings = get_settings()
    if settings.is_production:
        raise RuntimeError("demo data is never loaded in production")

    # --- Laylo: the platform's own English school ----------------------------------------
    laylo = await teachers.get_default(session)
    laylo.name, laylo.app_title, laylo.tagline = (
        "Laylo Ustozpro",
        "Laylo Ustozpro",
        "Learn, Practice, Progress!",
    )
    laylo.ui_languages, laylo.default_language, laylo.target_language = ["uz", "en"], "uz", "en"
    laylo.billing_exempt, laylo.setup_done = True, True
    await session.commit()
    for file in sorted((CONTENT / "courses").glob("*.yaml")):
        await upsert_course(session, read_course_file(file), laylo.id)
    for deck in ("enterprise3", "beginner1000"):
        path = CONTENT / "vocab" / f"{deck}.csv"
        if path.exists():
            await load_deck(session, deck, read_vocab_csv(path), laylo.id)
    laylo_students = await _students(session, laylo, STUDENTS["laylo"])
    await _book(session, laylo, "english-umbrella.pdf", "The Lost Umbrella", "Ustozpro", "A2")
    book = json.loads((CONTENT / "grammar" / "enterprise2.json").read_text(encoding="utf-8"))
    laylo_sets = await _sets(session, laylo, sections.sets_from_book(book)[:12])
    laylo_marathon = await _marathon(
        session,
        laylo,
        "21 kunlik English marafon",
        "Top-3 ga sertifikat 🏆",
        [
            (
                f"Day {d}",
                [
                    {"kind": "text", "label": "10 ta yangi so‘z yodlang"},
                    {
                        "kind": "practice",
                        "label": "Grammar mashqi",
                        "set_id": laylo_sets[(d - 1) % len(laylo_sets)].id,
                    },
                    {"kind": "text", "label": "1 daqiqalik ovozli javob yuboring"},
                ],
            )
            for d in range(1, 22)
        ],
    )
    await _resources(
        session,
        laylo,
        [
            {
                "title": "BBC Learning English",
                "kind": "link",
                "url": "https://www.bbc.co.uk/learningenglish",
                "description": "Bepul darslar va podkastlar",
                "tag": "Listening",
            },
            {
                "title": "Cambridge Dictionary",
                "kind": "link",
                "url": "https://dictionary.cambridge.org",
                "description": "Talaffuz bilan lug‘at",
                "tag": "Vocabulary",
            },
            {
                "title": "Imtihon oldidan eslatma",
                "kind": "note",
                "body": "Har kuni 20 daqiqa o‘qing, 10 ta so‘z yozing va bitta ovozli javob yuboring.",
                "tag": "Tips",
            },
        ],
    )
    await _progress(session, laylo_students, laylo_sets[:3], laylo_marathon)

    # --- Hangeul Academy: Korean, paid; AI transfer waiting for the owner ---------------
    hangeul = await _school(
        session,
        "hangeul",
        "Hangeul Academy",
        2000,
        "ko",
        ["uz", "ko", "en"],
        "Hangeul Pro",
        "배우고, 연습하고, 성장해요!",
        "teal",
    )
    await _pay(session, hangeul, "setup")
    await _paid_until(session, hangeul, "platform", 28)
    ai = await billing.create_invoice(session, hangeul, "ai", 1, settings)
    await billing.report_transfer(session, ai, "22.11 kuni Uzcard *4417 dan $20 o‘tkazdim")
    ko_students = await _students(session, hangeul, STUDENTS["hangeul"])
    ko_sets = await _sets(session, hangeul, KOREAN_SETS)
    ko_marathon = await _marathon(
        session,
        hangeul,
        "한글 7일 챌린지 — Hangul 7 kunda",
        "Tugatganlarga sertifikat",
        [
            (
                "ㄱ ㄴ ㄷ ㄹ",
                [
                    {"kind": "text", "label": "4 ta undoshni 10 martadan yozing"},
                    {
                        "kind": "link",
                        "label": "Hangul alifbosi (video)",
                        "url": "https://www.youtube.com/results?search_query=hangul+alphabet",
                    },
                ],
            ),
            ("ㅏ ㅓ ㅗ ㅜ", [{"kind": "text", "label": "Unlilarni o‘qing va yozing"}]),
            (
                "Bo‘g‘inlar",
                [
                    {
                        "kind": "practice",
                        "label": "Salomlashish va raqamlar",
                        "set_id": ko_sets[2].id,
                    }
                ],
            ),
            (
                "이에요 / 예요",
                [{"kind": "practice", "label": "Grammar mashqi", "set_id": ko_sets[0].id}],
            ),
            (
                "Kelishiklar",
                [{"kind": "practice", "label": "은/는, 이/가, 을/를", "set_id": ko_sets[1].id}],
            ),
            (
                "O‘zingizni tanishtiring",
                [{"kind": "text", "label": "3 ta gapda o‘zingiz haqingizda yozing"}],
            ),
            ("Yakun", [{"kind": "text", "label": "1 daqiqalik ovozli tanishtiruv yuboring"}]),
        ],
    )
    await _resources(
        session,
        hangeul,
        [
            {
                "title": "Talk To Me In Korean",
                "kind": "link",
                "url": "https://talktomeinkorean.com",
                "description": "Bepul darslar va podkastlar",
                "tag": "Grammar",
            },
            {
                "title": "Hangul jadvali",
                "kind": "note",
                "body": "Undoshlar: ㄱ ㄴ ㄷ ㄹ ㅁ ㅂ ㅅ ㅇ ㅈ ㅊ ㅋ ㅌ ㅍ ㅎ\nUnlilar: ㅏ ㅑ ㅓ ㅕ ㅗ ㅛ ㅜ ㅠ ㅡ ㅣ",
                "tag": "Hangul",
            },
        ],
    )
    await _course(
        session,
        hangeul,
        "Korean A1",
        [
            ("1-dars: Hangul", ["Undoshlar", "Unlilar", "Bo‘g‘inlar"]),
            ("2-dars: Tanishuv", ["안녕하세요!", "저는 … 이에요", "Mini test"]),
        ],
    )
    await _progress(session, ko_students, ko_sets, ko_marathon)
    ko_path = await _collection(
        session,
        hangeul,
        "word_path",
        "Koreys 1000",
        "🇰🇷",
        "#6366f1",
        "practice",
        KO_WORDS,
        subtitle="Har kuni 10 ta so‘z",
    )
    await _collection(
        session,
        hangeul,
        "forms",
        "Fe’l zamonlari",
        "🔤",
        "#0ea5e9",
        "practice",
        KO_VERBS,
        subtitle="Lug‘at shakli · Hozirgi · O‘tgan · Kelasi",
        form_names=["Lug‘at shakli", "Hozirgi", "O‘tgan", "Kelasi"],
    )
    await _collection(
        session,
        hangeul,
        "word_units",
        "Mavzuli so‘z o‘yinlari",
        "🎮",
        "#f59e0b",
        "games",
        KO_WORDS.replace("day,", "unit,"),
        subtitle="Salomlashish · Odamlar · Joylar · Ovqat",
    )
    await _collection(
        session,
        hangeul,
        "embed",
        "Hangul o‘yini (H5P)",
        "🧩",
        "#10b981",
        "games",
        subtitle="Tashqi interaktiv mashq",
        url="https://h5p.org/h5p/embed/712",
    )
    for n, student in enumerate(ko_students):
        await _learned(session, student, ko_path, set(range(1, 3 - min(n, 2))))
        await _active_days(session, student, 5 - n * 2)
    for title, kind, rules in (
        ("7 kun ketma-ket mashq", "streak", {"days": 7}),
        ("Koreys 1000: 30 kunlik poyga", "collection", {"days": 30, "collection_id": ko_path.id}),
    ):
        m = Marathon(
            teacher_id=hangeul.id,
            title=title,
            kind=kind,
            published=True,
            day_points=10,
            rules={**rules, "start": sections.local_today().isoformat()}
            if kind != "streak"
            else rules,
            prize="Eng faollarga sovg‘a",
            position=10,
        )
        session.add(m)
        await session.flush()
        for student in ko_students:
            session.add(
                MarathonEntry(
                    user_id=student.id,
                    marathon_id=m.id,
                    done={},
                    joined_on=sections.local_today() - timedelta(days=6),
                )
            )
    await session.commit()

    # --- Türkçe Merkezi: free trial ends in 2 days ----------------------------------------
    turkce = await _school(
        session,
        "turkce",
        "Türkçe Merkezi",
        3000,
        "tr",
        ["uz", "tr"],
        "Türkçe Pro",
        "Öğren, uygula, ilerle!",
        "rose",
    )
    await _paid_until(session, turkce, "platform", 2)
    tr_students = await _students(session, turkce, STUDENTS["turkce"])
    await _book(session, turkce, "turkce-pamuk.pdf", "Küçük Kedi Pamuk", "Türkçe Merkezi", "A1")
    tr_sets = await _sets(session, turkce, [TURKISH_SET])
    await _progress(session, tr_students, tr_sets, None)
    await _collection(
        session,
        turkce,
        "forms",
        "Fiil çekimi",
        "🔤",
        "#e11d48",
        "practice",
        TR_VERBS,
        subtitle="Mastar · Geçmiş · Gelecek",
        form_names=["Mastar", "Geçmiş", "Gelecek"],
    )
    await _collection(
        session,
        turkce,
        "word_units",
        "Kelimeler",
        "🇹🇷",
        "#f97316",
        "both",
        TR_WORDS,
        subtitle="Selamlaşma · Aile",
    )
    m = Marathon(
        teacher_id=turkce.id,
        title="14 günlük puan yarışı",
        kind="points",
        published=True,
        rules={"days": 14, "start": sections.local_today().isoformat()},
        prize="1 oy bepul",
        day_points=10,
    )
    session.add(m)
    await session.flush()
    for student in tr_students:
        session.add(
            MarathonEntry(
                user_id=student.id,
                marathon_id=m.id,
                done={},
                joined_on=sections.local_today(),
            )
        )
    await session.commit()

    # --- Deutsch Plus: overdue past the grace days → suspended ---------------------------
    deutsch = await _school(
        session,
        "deutsch",
        "Deutsch Plus",
        4000,
        "de",
        ["uz", "en"],
        "Deutsch Plus",
        "Lernen. Üben. Wachsen.",
        "slate",
    )
    await _pay(session, deutsch, "setup")
    await _paid_until(session, deutsch, "platform", -(settings.billing_grace_days + 5))
    await _students(session, deutsch, STUDENTS["deutsch"])

    return PERSONAS
