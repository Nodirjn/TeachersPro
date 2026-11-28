"""Collections: sections a teacher builds on top of the platform's engines.

An engine is the UI and logic we write once (a day-by-day word path, unit word games,
a forms table like irregular verbs, an outside activity). A collection is one teacher's
content for an engine — any language. The same engines serve every school.

Grading happens on the server; a student's memory of each item is a Leitner box
(right answers move it up, wrong ones back to the start) so mistakes come back sooner.
"""

from __future__ import annotations

import csv
import io
import random
import re
import secrets
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time import utcnow
from app.models import Collection, CollectionItem, ItemProgress, User

MAX_ITEMS = 5000
MAX_FORMS = 6
GAMES = ("flashcards", "quiz", "reverse", "match", "typing", "gap")

# Each engine: what the file must contain and what the student gets.
KINDS: dict[str, dict[str, Any]] = {
    "word_path": {
        "group": "day",
        "columns": [
            "day",
            "term",
            "translation",
            "transcription",
            "example",
            "example_translation",
        ],
        "required": ["term", "translation"],
        "games": ["flashcards", "quiz", "reverse", "match", "typing", "gap"],
    },
    "word_units": {
        "group": "unit",
        "columns": [
            "unit",
            "term",
            "translation",
            "transcription",
            "example",
            "example_translation",
        ],
        "required": ["term", "translation"],
        "games": ["flashcards", "quiz", "reverse", "match", "typing", "gap"],
    },
    "forms": {
        "group": "group",
        "columns": ["group", "form1", "form2", "form3", "translation", "example"],
        "required": ["form1", "form2", "translation"],
        "games": ["flashcards", "quiz", "typing"],
    },
    "embed": {"group": None, "columns": [], "required": [], "games": []},
}
PLACEMENTS = ("practice", "games", "both", "course")
EMBED_HOSTS_HINT = "H5P, Wordwall, Quizlet, Kahoot, YouTube, Google Forms"


class CollectionError(ValueError):
    pass


# --- reading a teacher's file ---------------------------------------------------------------


def _cell(value: object) -> str:
    text = "" if value is None else str(value).strip()
    return text[:-2] if re.fullmatch(r"\d+\.0", text) else text


def read_table(filename: str, data: bytes) -> list[dict[str, str]]:
    """Rows of an .xlsx or .csv file, with lower-case column names."""
    name = filename.lower()
    if name.endswith((".xlsx", ".xlsm")):
        from openpyxl import load_workbook

        try:
            sheet = load_workbook(io.BytesIO(data), read_only=True, data_only=True).worksheets[0]
        except Exception as exc:
            raise CollectionError("Excel faylni o‘qib bo‘lmadi") from exc
        raw = [list(r) for r in sheet.iter_rows(values_only=True)]
    elif name.endswith(".csv"):
        raw = [list(r) for r in csv.reader(io.StringIO(data.decode("utf-8-sig", errors="replace")))]
    else:
        raise CollectionError("Faqat .xlsx yoki .csv fayl")
    raw = [r for r in raw if any(_cell(c) for c in r)]
    if len(raw) < 2:
        raise CollectionError("Faylda sarlavha va kamida bitta qator bo‘lishi kerak")
    header = [_cell(c).lower().replace(" ", "_") for c in raw[0]]
    return [dict(zip(header, (_cell(v) for v in row), strict=False)) for row in raw[1:]]


def items_from_rows(kind: str, rows: list[dict[str, str]], per_day: int = 10) -> list[dict]:
    """Validate rows for an engine and turn them into items ({group, data})."""
    spec = KINDS.get(kind)
    if spec is None or kind == "embed":
        raise CollectionError("this collection has no items")
    if kind != "forms":
        # A definition can stand for the translation (an English-English list, say).
        for row in rows:
            if not row.get("translation") and row.get("definition"):
                row["translation"] = row["definition"]
    have = set().union(*(r.keys() for r in rows)) if rows else set()
    if "translation" not in have and "definition" in have:
        have.add("translation")
    missing = [c for c in spec["required"] if c not in have]
    if missing:
        raise CollectionError(f"Ustunlar yetishmaydi: {', '.join(missing)}")
    if len(rows) > MAX_ITEMS:
        raise CollectionError(f"Bir to‘plamda {MAX_ITEMS} tagacha qator")
    items = []
    # "unit", "day" or "group" — whichever the file has; a blank cell continues the one above.
    group_col = next((c for c in (spec["group"], "unit", "day", "group") if c and c in have), None)
    previous = 0
    for n, row in enumerate(rows):
        line = n + 2
        for col in spec["required"]:
            if not row.get(col):
                raise CollectionError(f"{line}-qator: “{col}” bo‘sh")
        raw_group = re.sub(r"\D", "", row.get(group_col or "", "")) if group_col else ""
        if raw_group or (group_col and previous):
            group = int(raw_group) if raw_group else previous
            if group < 1:
                raise CollectionError(f"{line}-qator: “{group_col}” musbat son bo‘lishi kerak")
            previous = group
        else:
            size = per_day if kind == "word_path" else 20 if kind == "word_units" else 10_000
            group = n // max(1, size) + 1
        if kind == "forms":
            forms = [row[f"form{i}"] for i in range(1, MAX_FORMS + 1) if row.get(f"form{i}")]
            data = {
                "term": forms[0],
                "forms": forms,
                "translation": row["translation"],
                "example": row.get("example", ""),
            }
        else:
            data = {
                k: row.get(k, "")
                for k in (
                    "term",
                    "translation",
                    "definition",
                    "transcription",
                    "example",
                    "example_translation",
                )
            }
        items.append({"group": group, "data": data})
    return items


# Sample rows in the language the school teaches: (word, translation, definition, example).
SAMPLE_WORDS: dict[str, list[tuple[str, str, str, str]]] = {
    "en": [
        ("apple", "olma", "a round red or green fruit", "I eat an apple every day."),
        ("school", "maktab", "a place where children learn", "My school is near my house."),
        (
            "borrow",
            "qarzga olmoq",
            "to take something and give it back later",
            "Can I borrow your pen?",
        ),
    ],
    "ko": [
        ("학교", "maktab", "학생들이 공부하는 곳", "저는 학교에 가요."),
        ("사과", "olma", "빨간 과일", "사과를 먹어요."),
        ("친구", "do‘st", "가깝게 지내는 사람", "친구를 만나요."),
    ],
    "tr": [
        ("okul", "maktab", "öğrencilerin ders gördüğü yer", "Her gün okula gidiyorum."),
        ("elma", "olma", "kırmızı ya da yeşil bir meyve", "Bir elma yedim."),
        ("arkadaş", "do‘st", "sevdiğimiz, yakın kişi", "Arkadaşım çok iyi."),
    ],
    "ru": [
        ("школа", "maktab", "место, где учатся дети", "Я иду в школу."),
        ("яблоко", "olma", "круглый фрукт", "Я ем яблоко."),
        ("друг", "do‘st", "близкий человек", "Мой друг живёт рядом."),
    ],
    "de": [
        ("die Schule", "maktab", "Ort zum Lernen", "Ich gehe in die Schule."),
        ("der Apfel", "olma", "eine runde Frucht", "Der Apfel ist rot."),
        ("der Freund", "do‘st", "eine nahe Person", "Mein Freund heißt Ali."),
    ],
}


def template_csv(kind: str, lang: str = "en") -> str:
    """A sample file for the teacher to fill in, in the language the school teaches."""
    out = io.StringIO()
    writer = csv.writer(out)
    if kind == "forms":
        writer.writerow(KINDS[kind]["columns"])
        writer.writerow(["1", "go", "went", "gone", "bormoq", "I went home."])
        return out.getvalue()
    group = "day" if kind == "word_path" else "unit"
    writer.writerow([group, "word", "translation", "definition", "example"])
    for n, (word, meaning, definition, example) in enumerate(
        SAMPLE_WORDS.get(lang, SAMPLE_WORDS["en"])
    ):
        writer.writerow([1 if n < 2 else 2, word, meaning, definition, example])
    return out.getvalue()


async def replace_items(session: AsyncSession, collection: Collection, items: list[dict]) -> int:
    """Upload = the new full list. Progress on rows that stay the same is kept."""
    old = {
        (i.group, i.data.get("term", ""), i.data.get("translation", "")): i
        for i in await session.scalars(
            select(CollectionItem).where(CollectionItem.collection_id == collection.id)
        )
    }
    keep: set[int] = set()
    for pos, item in enumerate(items):
        key = (item["group"], item["data"].get("term", ""), item["data"].get("translation", ""))
        found = old.get(key)
        if found is not None and found.id not in keep:
            found.data, found.position = item["data"], pos
            keep.add(found.id)
        else:
            session.add(
                CollectionItem(
                    collection_id=collection.id,
                    group=item["group"],
                    position=pos,
                    data=item["data"],
                )
            )
    gone = [i.id for i in old.values() if i.id not in keep]
    if gone:
        await session.execute(delete(CollectionItem).where(CollectionItem.id.in_(gone)))
    await session.commit()
    return len(items)


# --- what students see ----------------------------------------------------------------------


async def items_of(session: AsyncSession, collection_id: int) -> list[CollectionItem]:
    return list(
        await session.scalars(
            select(CollectionItem)
            .where(CollectionItem.collection_id == collection_id)
            .order_by(CollectionItem.group, CollectionItem.position)
        )
    )


async def progress_of(
    session: AsyncSession, user: User, collection_id: int
) -> dict[int, ItemProgress]:
    return {
        p.item_id: p
        for p in await session.scalars(
            select(ItemProgress).where(
                ItemProgress.user_id == user.id, ItemProgress.collection_id == collection_id
            )
        )
    }


def item_out(item: CollectionItem) -> dict[str, Any]:
    return {"id": item.id, "group": item.group, **item.data}


async def overview(session: AsyncSession, collection: Collection, user: User) -> dict[str, Any]:
    """Groups (days or units) with the student's progress; days open one after another."""
    items = await items_of(session, collection.id)
    progress = await progress_of(session, user, collection.id)
    groups: dict[int, list[CollectionItem]] = {}
    for item in items:
        groups.setdefault(item.group, []).append(item)
    out = []
    previous_done = True
    for number in sorted(groups):
        members = groups[number]
        learned = sum(1 for i in members if (p := progress.get(i.id)) and p.box >= 1)
        done = learned == len(members)
        locked = collection.kind == "word_path" and not previous_done
        out.append(
            {
                "group": number,
                "count": len(members),
                "learned": learned,
                "done": done,
                "locked": locked,
                "preview": [i.data.get("term", "") for i in members[:3]],
            }
        )
        previous_done = done
    mistakes = sum(1 for p in progress.values() if p.wrong > p.correct)
    gap_ready = {
        i.group for i in items if blanked(i.data.get("example", ""), i.data.get("term", ""))
    }
    for g in out:
        g["gap"] = g["group"] in gap_ready
    return {
        **collection_out(collection),
        "groups": out,
        "total": len(items),
        "learned": sum(1 for p in progress.values() if p.box >= 1),
        "mistakes": mistakes,
    }


def collection_out(c: Collection) -> dict[str, Any]:
    config = dict(c.config or {})
    return {
        "id": c.id,
        "kind": c.kind,
        "title": c.title,
        "subtitle": c.subtitle,
        "description": c.description,
        "icon": c.icon,
        "color": c.color,
        "skill": c.skill,
        "placement": c.placement,
        "course_id": c.course_id,
        "published": c.published,
        "games": list(
            dict.fromkeys(
                g
                for g in [*config.get("games", KINDS[c.kind]["games"]), "gap"]
                if g in KINDS[c.kind]["games"]
            )
        ),
        "form_names": config.get("form_names", ["V1", "V2", "V3"]) if c.kind == "forms" else [],
        "url": config.get("url", "") if c.kind == "embed" else "",
        "battle": bool(config.get("battle", c.kind in ("word_path", "word_units"))),
    }


# --- rounds and answers ---------------------------------------------------------------------


def _norm(text: str) -> str:
    text = (text or "").strip().lower().replace("’", "'").replace("‘", "'")
    text = re.sub(r"\(.*?\)", "", text)
    return re.sub(r"\s+", " ", text).strip(" .!?")


def _answers(value: str) -> list[str]:
    """“a; b / c” → every acceptable answer."""
    return [_norm(p) for p in re.split(r"[;/,]", value) if _norm(p)] or [_norm(value)]


def blanked(example: str, term: str) -> str | None:
    """The example with the word hidden ("I ____ to school"), or None if it isn't there."""
    word = re.sub(r"\s*\(.*?\)", "", term or "").strip()
    if not example or not word:
        return None
    i = example.lower().find(word.lower())
    if i < 0:
        return None
    return f"{example[:i]}_____{example[i + len(word) :]}"


def _question(
    item: CollectionItem,
    game: str,
    pool: list[CollectionItem],
    rng: random.Random,
    form_names: list[str],
) -> dict[str, Any]:
    d = item.data
    q: dict[str, Any] = {"item_id": item.id, "game": game, "group": item.group}
    if "forms" in d:  # a forms table: ask for one of the other forms
        k = rng.randrange(1, len(d["forms"]))
        q.update(
            prompt=d["forms"][0],
            hint=d.get("translation", ""),
            ask=form_names[k] if k < len(form_names) else f"#{k + 1}",
            form=k,
        )
        if game == "flashcards":
            q.update(back=" · ".join(d["forms"]), example=d.get("example", ""))
        elif game == "quiz":
            others = [
                o.data["forms"][k]
                for o in pool
                if o.id != item.id and len(o.data.get("forms", [])) > k
            ]
            wrong = list(
                dict.fromkeys(
                    x for x in rng.sample(others, len(others)) if _norm(x) != _norm(d["forms"][k])
                )
            )[:3]
            options = [d["forms"][k], *wrong]
            rng.shuffle(options)
            q["options"] = options
        return q
    if game == "gap":
        term = d.get("term", "")
        same = [o for o in pool if o.id != item.id and o.group == item.group]
        others = [
            o.data.get("term", "") for o in (same if len(same) >= 3 else pool) if o.id != item.id
        ]
        wrong = list(
            dict.fromkeys(
                x for x in rng.sample(others, len(others)) if x and _norm(x) != _norm(term)
            )
        )[:3]
        options = [term, *wrong]
        rng.shuffle(options)
        q.update(
            prompt=blanked(d.get("example", ""), term) or "",
            hint=d.get("translation", ""),
            options=options,
        )
        return q
    front, back = d.get("term", ""), d.get("translation", "")
    if game == "reverse":
        front, back = back, front
    q.update(prompt=front, transcription=d.get("transcription", "") if game != "reverse" else "")
    if game == "flashcards":
        q.update(
            back=back,
            example=d.get("example", ""),
            example_translation=d.get("example_translation", ""),
        )
    elif game in ("quiz", "reverse"):
        key = "translation" if game == "quiz" else "term"
        others = [o.data.get(key, "") for o in pool if o.id != item.id]
        wrong = list(
            dict.fromkeys(
                x for x in rng.sample(others, len(others)) if x and _norm(x) != _norm(back)
            )
        )[:3]
        options = [back, *wrong]
        rng.shuffle(options)
        q["options"] = options
    elif game == "typing":
        q.update(prompt=d.get("translation", ""), letters=len(d.get("term", "")))
    return q


async def round_for(
    session: AsyncSession,
    collection: Collection,
    user: User,
    game: str,
    groups: list[int] | None,
    mistakes: bool,
    size: int,
    direction: str = "fwd",
    only: list[int] | None = None,
) -> dict[str, Any]:
    """A round of one game. direction "rev" asks from the meaning to the word
    (UZ → TR instead of TR → UZ); `only` limits it to these items (Flashcards, then Quiz)."""
    info = collection_out(collection)
    if game not in info["games"]:
        raise CollectionError("this game is off for this collection")
    reverse = direction == "rev"
    if game == "quiz" and reverse:
        game = "reverse"
    items = await items_of(session, collection.id)
    if not items:
        raise CollectionError("the collection is empty")
    pool = items
    if groups:
        pool = [i for i in items if i.group in set(groups)]
    if mistakes:
        progress = await progress_of(session, user, collection.id)
        pool = [i for i in items if (p := progress.get(i.id)) and p.wrong > p.correct]
    if only:
        pool = [i for i in pool if i.id in set(only)]
    if game == "gap":  # only words whose example sentence contains them
        pool = [i for i in pool if blanked(i.data.get("example", ""), i.data.get("term", ""))]
    if not pool:
        raise CollectionError("nothing to practise here")
    rng = random.Random(secrets.randbits(32))
    if game == "match":
        chosen = rng.sample(pool, min(len(pool), 6))
        a, b = ("translation", "term") if reverse else ("term", "translation")
        left = [{"item_id": i.id, "text": i.data.get(a, "")} for i in chosen]
        right = [{"item_id": i.id, "text": i.data.get(b, "")} for i in chosen]
        rng.shuffle(right)
        return {"game": game, "pairs": {"left": left, "right": right}, "questions": []}
    # Items the student knows least come first, then the rest at random.
    progress = await progress_of(session, user, collection.id)
    ordered = sorted(
        pool, key=lambda i: (progress[i.id].box if i.id in progress else 0, rng.random())
    )
    chosen = ordered[: max(1, min(size, 50))]
    rng.shuffle(chosen)
    names = info["form_names"]
    questions = [_question(i, game, items, rng, names) for i in chosen]
    if game == "flashcards" and reverse:  # the meaning on the front, the word on the back
        for q in questions:
            if "forms" not in next(i for i in chosen if i.id == q["item_id"]).data:
                q["prompt"], q["back"] = q["back"], q["prompt"]
                q["transcription"] = ""
                q["reversed"] = True
    return {"game": game, "questions": questions}


async def answer(
    session: AsyncSession,
    collection: Collection,
    user: User,
    item_id: int,
    game: str,
    value: Any,
    form: int | None,
) -> dict[str, Any]:
    item = await session.get(CollectionItem, item_id)
    if item is None or item.collection_id != collection.id:
        raise CollectionError("unknown item")
    d = item.data
    if "forms" in d:
        k = form if form is not None and 0 < form < len(d["forms"]) else 1
        solution = d["forms"][k]
    elif game in ("reverse", "typing", "gap"):
        solution = d.get("term", "")
    else:
        solution = d.get("translation", "")
    if game in ("flashcards", "match"):
        correct = bool(value)  # self-graded card / pair matched on the device
    else:
        correct = _norm(str(value or "")) in _answers(solution)
    row = await session.scalar(
        select(ItemProgress).where(ItemProgress.user_id == user.id, ItemProgress.item_id == item.id)
    )
    if row is None:
        row = ItemProgress(
            user_id=user.id, item_id=item.id, collection_id=collection.id, correct=0, wrong=0, box=0
        )
        session.add(row)
    if correct:
        row.correct += 1
        row.box = min(5, row.box + 1)
    else:
        row.wrong += 1
        row.box = 0
    row.last_at = utcnow()
    await session.flush()
    # A finished day or unit gives leaderboard points once.
    from app.services import sections

    members = [i.id for i in await items_of(session, collection.id) if i.group == item.group]
    learned = await session.scalar(
        select(func.count(ItemProgress.id)).where(
            ItemProgress.user_id == user.id,
            ItemProgress.item_id.in_(members),
            ItemProgress.box >= 1,
        )
    )
    group_done = learned == len(members)
    await sections.mark_active(session, user)
    if group_done:
        await sections.award(session, user, "collection", f"c{collection.id}:g{item.group}", 10)
    await session.commit()
    return {"correct": correct, "solution": solution, "group_done": group_done}


async def student_collections(
    session: AsyncSession,
    teacher_id: int,
    user: User,
    placement: str | None,
    course_id: int | None = None,
) -> list[dict[str, Any]]:
    query = select(Collection).where(
        Collection.teacher_id == teacher_id, Collection.published.is_(True)
    )
    if placement:
        query = query.where(Collection.placement.in_((placement, "both")))
    if course_id is not None:
        query = query.where(Collection.course_id == course_id)
    rows = list(await session.scalars(query.order_by(Collection.position, Collection.id)))
    counts = dict(
        (
            await session.execute(
                select(CollectionItem.collection_id, func.count(CollectionItem.id))
                .where(CollectionItem.collection_id.in_([c.id for c in rows]))
                .group_by(CollectionItem.collection_id)
            )
        ).all()
    )
    groups = dict(
        (
            await session.execute(
                select(
                    CollectionItem.collection_id, func.count(func.distinct(CollectionItem.group))
                )
                .where(CollectionItem.collection_id.in_([c.id for c in rows]))
                .group_by(CollectionItem.collection_id)
            )
        ).all()
    )
    learned = dict(
        (
            await session.execute(
                select(ItemProgress.collection_id, func.count(ItemProgress.id))
                .where(ItemProgress.user_id == user.id, ItemProgress.box >= 1)
                .group_by(ItemProgress.collection_id)
            )
        ).all()
    )
    return [
        {
            **collection_out(c),
            "total": counts.get(c.id, 0),
            "learned": learned.get(c.id, 0),
            "groups": groups.get(c.id, 0),
            "per_day": (c.config or {}).get("per_day", 10),
        }
        for c in rows
        if c.kind == "embed" or counts.get(c.id, 0) > 0
    ]


# --- templates for the admin panel's gallery ------------------------------------------------

TEMPLATES: list[dict[str, Any]] = [
    {
        "kind": "word_path",
        "icon": "🗓️",
        "title": "So‘z yo‘li (kunlar bo‘yicha)",
        "example": "Beginner 1000: Day 1, Day 2…",
        "text": "Har kuni yangi so‘zlar. Kun tugasa keyingisi ochiladi. Flashcards, test, juftlash, yozish.",
    },
    {
        "kind": "word_units",
        "icon": "🎮",
        "title": "So‘z o‘yinlari (unitlar)",
        "example": "Enterprise 3: Unit 1…22",
        "text": "Darslik unitlari bo‘yicha so‘zlar, barcha unitlar ochiq, aralash rejim va xatolar to‘plami.",
    },
    {
        "kind": "forms",
        "icon": "🔤",
        "title": "Shakllar jadvali",
        "example": "Irregular Verbs: V1 · V2 · V3",
        "text": "Har bir so‘zning bir nechta shakli: fe’l zamonlari, kelishiklar, ko‘plik. Ustunlar nomini o‘zingiz berasiz.",
    },
    {
        "kind": "embed",
        "icon": "🧩",
        "title": "Tashqi faoliyat",
        "example": EMBED_HOSTS_HINT,
        "text": "Boshqa saytda yasalgan interaktiv mashqni ilova ichida ochish (havola orqali).",
    },
]
ICONS = [
    "📘",
    "📗",
    "📙",
    "🗓️",
    "🎮",
    "🔤",
    "🧩",
    "🎧",
    "🗣️",
    "✍️",
    "📖",
    "🧠",
    "⭐",
    "🔥",
    "🏆",
    "🇰🇷",
    "🇹🇷",
    "🇬🇧",
    "🇷🇺",
    "🇩🇪",
    "🇸🇦",
    "🇨🇳",
    "🇯🇵",
    "🇮🇳",
    "🇲🇾",
]
