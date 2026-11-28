"""Collections (teacher-built sections), marathon kinds, Battle from a collection,
and self-serve signup on the public page."""

from httpx import AsyncClient

from tests.test_saas import OTHER_TEACHER, TEACHER, as_admin, as_student, make_school

API = "/api/v1"
KOREAN = (
    "day,term,translation,transcription\n"
    "1,안녕하세요,salom,annyeonghaseyo\n1,감사합니다,rahmat,gamsahamnida\n"
    "1,네,ha,ne\n1,아니요,yo'q,aniyo\n"
    "2,학교,maktab,hakgyo\n2,학생,o'quvchi,haksaeng\n"
    "2,선생님,o'qituvchi,seonsaengnim\n2,책,kitob,chaek\n"
    "2,물,suv,mul\n2,밥,ovqat,bap\n"
)


async def make_collection(client: AsyncClient, school: int, **extra) -> dict:
    body = {"kind": "word_path", "title": "Koreys 1000", "icon": "🇰🇷", "placement": "practice"}
    body.update(extra)
    res = await client.post(f"{API}/admin/schools/{school}/collections", json=body)
    assert res.status_code == 201, res.text
    return res.json()


async def upload(client: AsyncClient, school: int, cid: int, text: str, name: str = "w.csv"):
    return await client.post(
        f"{API}/admin/schools/{school}/collections/{cid}/upload",
        files={"file": (name, text.encode(), "text/csv")},
    )


async def test_teacher_builds_a_word_path_and_students_play_it(client):
    school = await make_school(client)
    await as_admin(client, TEACHER)
    col = await make_collection(client, school)
    bad = await upload(client, school, col["id"], "day,term\n1,x\n")
    assert bad.status_code == 422 and "translation" in bad.text
    res = await upload(client, school, col["id"], KOREAN)
    assert res.status_code == 200 and res.json()["items"] == 10 and res.json()["groups"] == 2

    await as_student(client, 8100, "hangeul")
    tiles = (await client.get(f"{API}/collections?placement=practice")).json()
    assert [t["title"] for t in tiles] == ["Koreys 1000"] and tiles[0]["total"] == 10
    assert (await client.get(f"{API}/collections?placement=games")).json() == []
    view = (await client.get(f"{API}/collections/{col['id']}")).json()
    assert [g["locked"] for g in view["groups"]] == [False, True]
    # Day 2 stays shut until day 1 is learned.
    shut = await client.post(
        f"{API}/collections/{col['id']}/round", json={"game": "quiz", "groups": [2]}
    )
    assert shut.status_code == 409

    quiz = (
        await client.post(
            f"{API}/collections/{col['id']}/round", json={"game": "quiz", "groups": [1]}
        )
    ).json()
    assert len(quiz["questions"]) == 4
    q = quiz["questions"][0]
    assert "answer" not in q and "translation" not in q and len(q["options"]) == 4
    wrong = await client.post(
        f"{API}/collections/{col['id']}/answer",
        json={"item_id": q["item_id"], "game": "quiz", "value": "nope"},
    )
    assert wrong.json()["correct"] is False
    # Answer everything in day 1 right (typing accepts the term, any case).
    words = (await client.get(f"{API}/collections/{col['id']}/items?group=1")).json()
    for w in words:
        ok = await client.post(
            f"{API}/collections/{col['id']}/answer",
            json={"item_id": w["id"], "game": "typing", "value": f"  {w['term']} "},
        )
        assert ok.json()["correct"] is True
    assert ok.json()["group_done"] is True
    view = (await client.get(f"{API}/collections/{col['id']}")).json()
    assert view["groups"][0]["done"] and not view["groups"][1]["locked"]
    assert (await client.get(f"{API}/leaderboard")).json()["me"]["points"] == 10


async def test_forms_table_with_teacher_named_columns(client):
    school = await make_school(client, slug="turkce", target="tr")
    await as_admin(client, TEACHER)
    col = await make_collection(
        client,
        school,
        kind="forms",
        title="Fiil çekimi",
        form_names=["Mastar", "Geçmiş", "Gelecek"],
        games=["quiz", "typing"],
    )
    text = (
        "form1,form2,form3,translation\ngitmek,gitti,gidecek,bormoq\ngelmek,geldi,gelecek,kelmoq\n"
    )
    assert (await upload(client, school, col["id"], text)).status_code == 200

    await as_student(client, 8110, "turkce")
    rnd = (
        await client.post(f"{API}/collections/{col['id']}/round", json={"game": "typing"})
    ).json()
    q = next(x for x in rnd["questions"] if x["prompt"] == "gitmek")
    assert q["ask"] in ("Geçmiş", "Gelecek")
    right = "gitti" if q["form"] == 1 else "gidecek"
    res = await client.post(
        f"{API}/collections/{col['id']}/answer",
        json={"item_id": q["item_id"], "game": "typing", "value": right, "form": q["form"]},
    )
    assert res.json()["correct"] is True
    off = await client.post(f"{API}/collections/{col['id']}/round", json={"game": "flashcards"})
    assert off.status_code == 422  # the teacher turned flashcards off


async def test_course_only_collections_and_other_schools(client):
    school = await make_school(client)
    await as_admin(client, TEACHER)
    course = await client.post(
        f"{API}/admin/schools/{school}/templates/course",
        json={"template": "beginner", "title": "Koreys A1"},
    )
    assert course.status_code == 201, course.text
    course_id = course.json()["id"]
    col = await make_collection(client, school, placement="course", course_id=course_id)
    await upload(client, school, col["id"], KOREAN)
    await as_student(client, 8120, "hangeul")
    assert (await client.get(f"{API}/collections?placement=practice")).json() == []
    # A draft or private course keeps its materials closed; the teacher sees them.
    await as_admin(client, TEACHER)
    other = await make_school(client, slug="other", teacher=OTHER_TEACHER)
    await as_admin(client, OTHER_TEACHER)
    res = await client.get(f"{API}/admin/schools/{school}/collections")
    assert res.status_code == 404
    assert other


async def test_streak_and_collection_marathons(client):
    school = await make_school(client)
    await as_admin(client, TEACHER)
    col = await make_collection(client, school)
    await upload(client, school, col["id"], KOREAN)
    bad = await client.post(
        f"{API}/admin/schools/{school}/marathons",
        json={"title": "x", "kind": "collection", "rules": {"days": 10, "collection_id": 999}},
    )
    assert bad.status_code == 422
    streak = await client.post(
        f"{API}/admin/schools/{school}/marathons",
        json={"title": "7 kun ketma-ket", "kind": "streak", "rules": {"days": 7}},
    )
    assert streak.status_code == 201, streak.text
    race = await client.post(
        f"{API}/admin/schools/{school}/marathons",
        json={
            "title": "10 kunda 10 so'z",
            "kind": "collection",
            "rules": {"days": 10, "collection_id": col["id"]},
        },
    )
    assert race.status_code == 201 and race.json()["days"] == []

    await as_student(client, 8130, "hangeul")
    for m in (streak.json(), race.json()):
        await client.post(f"{API}/marathons/{m['id']}/join")
    words = (await client.get(f"{API}/collections/{col['id']}/items?group=1")).json()
    await client.post(
        f"{API}/collections/{col['id']}/answer",
        json={"item_id": words[0]["id"], "game": "typing", "value": words[0]["term"]},
    )
    s = (await client.get(f"{API}/marathons/{streak.json()['id']}")).json()
    assert s["kind"] == "streak" and s["goal"] == 7 and s["mine"] == 1
    r = (await client.get(f"{API}/marathons/{race.json()['id']}")).json()
    assert r["goal"] == 10 and r["mine"] == 1 and r["standings"][0]["me"]


async def test_battle_can_use_a_collection(client, session_factory):
    from app.services import battle

    school = await make_school(client)
    await as_admin(client, TEACHER)
    col = await make_collection(client, school, placement="games")
    await upload(client, school, col["id"], KOREAN)
    words = await battle.load_words(session_factory, school)
    key = f"c{col['id']}"
    assert len(words[key]) == 10 and battle.label_of(key) == "Koreys 1000"
    lobby = battle.Lobby(words=lambda: _const(words), grammar=dict)
    info = await lobby.source_info()
    assert key in info and info[key]["vocab"] and "enterprise" not in info


async def _const(value):
    return value


async def test_self_serve_signup_creates_a_school_on_trial(client):
    start = (await client.get(f"{API}/public/start")).json()
    assert start["dev_signup"] and start["trial_days"] == 14
    body = {
        "audience": "university",
        "name": "Dilnoza Karimova",
        "school_name": "DHU Korean Department",
        "target_language": "ko",
        "ui_languages": ["uz", "ko"],
        "telegram_id": 7500,
        "students": "100-500",
    }
    res = await client.post(f"{API}/public/signup", json=body)
    assert res.status_code == 201, res.text
    client.headers["Authorization"] = f"Bearer {res.json()['access_token']}"
    me = (await client.get(f"{API}/admin/me")).json()
    school = me["schools"][0]
    assert school["name"] == "DHU Korean Department"
    profile = (await client.get(f"{API}/admin/schools/{school['id']}/profile")).json()
    assert profile["target_language"] == "ko" and profile["setup_done"] is False
    assert profile["modules"]["games"] is False  # the university preset
    again = await client.post(f"{API}/public/signup", json=body)
    assert again.status_code == 409
    no_id = await client.post(f"{API}/public/signup", json={**body, "telegram_id": None})
    assert no_id.status_code == 401
    bot = await client.put(
        f"{API}/admin/schools/{school['id']}/bot", json={"token": "not-a-token-at-all-000000"}
    )
    assert bot.status_code == 422
    bot = await client.put(
        f"{API}/admin/schools/{school['id']}/bot",
        json={"token": "123456:" + "A" * 35},
    )
    assert bot.status_code == 200
    await as_admin(client, 999)
    leads = (await client.get(f"{API}/public/leads")).json()
    assert [bool(x["school_id"]) for x in leads] == [False, True]  # newest first
    assert "already have a school" in leads[0]["note"]


GRAMMAR_CSV = (
    "Unit,Mavzu,Savol,A,B,C,Javob,Izoh\n"
    "1,Present Simple,She ___ to school.,go,goes,going,B,he/she/it → -s\n"
    ",,They ___ (like) tea.,,,,like,\n"
    "1,Present Continuous,Look! It ___ .,rains,is raining,rain,is raining,\n"
    "2,Past Simple,I ___ (see) him yesterday.,,,,saw,\n"
    "2,Past Simple,broken row,a,b,,z,\n"
)


async def test_a_grammar_spreadsheet_becomes_units_and_topics(client):
    school = await make_school(client)
    await as_admin(client, TEACHER)
    url = f"{API}/admin/schools/{school}/practice-sets/import"
    file = {"file": ("book.csv", GRAMMAR_CSV.encode(), "text/csv")}
    preview = await client.post(url, files=file, data={"dry_run": "true"})
    assert preview.status_code == 201, preview.text
    p = preview.json()
    assert [g["group"] for g in p["groups"]] == ["Unit 1", "Unit 2"]
    unit1 = [s["title"] for s in p["groups"][0]["sets"]]
    assert unit1 == ["Present Simple", "Present Continuous", "Unit 1 · Mixed"]
    assert p["groups"][0]["sets"][0]["count"] == 2  # the blank unit/topic cell continues
    assert len(p["problems"]) == 1 and "6-qator" in p["problems"][0]
    assert (await client.get(f"{API}/admin/schools/{school}/practice-sets")).json() == []

    made = await client.post(url, files=file)
    assert made.json()["created"] == 4
    await as_student(client, 8140, "hangeul")
    sets = (await client.get(f"{API}/practice/sets")).json()
    first = next(s for s in sets if s["title"] == "Present Simple")
    detail = (await client.get(f"{API}/practice/sets/{first['id']}")).json()
    mcq = next(q for q in detail["questions"] if q["type"] == "mcq")
    result = await client.post(
        f"{API}/practice/sets/{first['id']}/submit",
        json={"answers": {mcq["id"]: "goes"}},
    )
    assert result.json()["results"][0]["score"] == 1  # "B" meant the second option


async def test_word_columns_are_recognised_in_any_language(client, monkeypatch):
    school = await make_school(client)
    await as_admin(client, TEACHER)
    col = await make_collection(client, school, kind="word_units", placement="games")
    text = "Unit,English,Uzbek\n1,apple,olma\n1,book,kitob\n2,cat,mushuk\n"
    res = await upload(client, school, col["id"], text)
    assert res.status_code == 200 and res.json()["groups"] == 2, res.text
    # Headers nobody could guess: the AI only maps them; the rows are read by code.
    from app.services import sheet_import

    async def fake_ai(headers, sample, wanted, settings):
        return {"col_x": "term", "col_y": "translation"}

    monkeypatch.setattr(sheet_import, "ai_map_headers", fake_ai)
    odd = await upload(client, school, col["id"], "Col X,Col Y\n학교,maktab\n")
    assert odd.status_code == 200 and odd.json()["items"] == 1

    async def no_ai(headers, sample, wanted, settings):
        return {}

    monkeypatch.setattr(sheet_import, "ai_map_headers", no_ai)
    bad = await upload(client, school, col["id"], "Col X,Col Y\na,b\n")
    assert bad.status_code == 422 and "taniy olmadim" in bad.text


async def test_reading_lookup_follows_the_school_language(client, monkeypatch):
    """A Turkish school's books: Turkish words, the Turkish voice, kept apart from English."""
    from app.services import speaking_ai

    await make_school(client, slug="turkce", target="tr")
    asked = []

    async def fake_ai(settings, prompt, fast=False):
        asked.append(prompt)
        return {
            "lemma": "gitmek",
            "pos": "verb",
            "definition": "bir yere hareket etmek",
            "uzbek": "bormoq",
            "example": "Okula gitti.",
        }

    monkeypatch.setattr(speaking_ai, "ask_json", fake_ai)
    await as_student(client, 8150, "turkce")
    res = await client.get(f"{API}/extensive/lookup", params={"word": "Gitti,"})
    assert res.status_code == 200, res.text
    found = res.json()
    assert found["word"] == "gitmek" and found["form"] == "gitti" and found["uzbek"] == "bormoq"
    assert "Turkish word" in asked[0]
    again = await client.get(f"{API}/extensive/lookup", params={"word": "gitti"})
    assert again.json()["id"] == found["id"] and len(asked) == 1  # remembered
    saved = await client.post(f"{API}/extensive/words", json={"lookup_id": found["id"]})
    assert saved.json()["word"] == "gitmek"


async def test_a_vocabulary_csv_becomes_unit_games(client):
    """Unit, word, definition, example → units with Flashcards+Quiz, Fill the Gap, Match, Spelling."""
    school = await make_school(client, slug="turkce", target="tr")
    await as_admin(client, TEACHER)
    col = await make_collection(client, school, kind="word_units", title="Kelimeler A1")
    text = (
        "Unit,Word,Definition,Example\n"
        "1,okul,öğrencilerin ders gördüğü yer,Her gün okula gidiyorum.\n"
        ",elma,kırmızı bir meyve,Bir elma yedim.\n"
        ",ev,yaşadığımız yer,\n"
        "2,kitap,okuduğumuz şey,Kitap okuyorum.\n"
    )
    res = await upload(client, school, col["id"], text)
    assert res.status_code == 200 and res.json()["groups"] == 2, res.text
    template = await client.get(f"{API}/admin/schools/{school}/collections/template/word_units")
    assert "okul" in template.text and "definition" in template.text

    await as_student(client, 8160, "turkce")
    view = (await client.get(f"{API}/collections/{col['id']}")).json()
    assert [g["count"] for g in view["groups"]] == [3, 1] and view["groups"][0]["gap"]
    url = f"{API}/collections/{col['id']}/round"
    gap = (await client.post(url, json={"game": "gap", "groups": [1]})).json()["questions"]
    assert len(gap) == 2  # "ev" has no example
    q = next(x for x in gap if x["prompt"].startswith("Her gün _____"))
    word = q["options"][[o.lower() for o in q["options"]].index("okul")]
    ok = await client.post(
        f"{API}/collections/{col['id']}/answer",
        json={"item_id": q["item_id"], "game": "gap", "value": word},
    )
    assert ok.json()["correct"]
    rev = (await client.post(url, json={"game": "quiz", "groups": [1], "direction": "rev"})).json()
    assert rev["game"] == "reverse" and rev["questions"][0]["prompt"] in (
        "öğrencilerin ders gördüğü yer",
        "kırmızı bir meyve",
        "yaşadığımız yer",
    )
    cards = (await client.post(url, json={"game": "flashcards", "groups": [1], "size": 2})).json()
    ids = [c["item_id"] for c in cards["questions"]]
    quiz = (await client.post(url, json={"game": "quiz", "items": ids})).json()
    assert sorted(c["item_id"] for c in quiz["questions"]) == sorted(ids)
