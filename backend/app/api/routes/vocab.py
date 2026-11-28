from fastapi import APIRouter, HTTPException, Response, status

from app.api.deps import CurrentUser, SessionDep
from app.schemas import VocabAnswersIn, VocabDeckOut, VocabProgressOut, VocabWordOut
from app.services import vocab

router = APIRouter(prefix="/vocab", tags=["vocabulary"])


@router.get("/{deck}", response_model=VocabDeckOut)
async def get_deck(deck: str, response: Response, user: CurrentUser, session: SessionDep):
    """The whole word list. Games are played in the Mini App, so it loads once."""
    words = await vocab.deck_words(session, deck, user.teacher_id)
    if not words:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown vocabulary list")
    response.headers["Cache-Control"] = "private, max-age=3600"
    return VocabDeckOut(
        deck=deck,
        title=vocab.DECK_TITLES.get(deck, deck),
        words=[
            VocabWordOut(
                id=w.id,
                unit=w.unit,
                english=w.english,
                uzbek=w.uzbek,
                pos=w.pos,
                definition=w.definition,
                example=w.example,
                topic=w.topic,
                gap=w.gap,
                gap_wrong=[x for x in w.gap_wrong.split("|") if x],
            )
            for w in words
        ],
    )


@router.get("/{deck}/progress", response_model=VocabProgressOut)
async def get_progress(deck: str, user: CurrentUser, session: SessionDep):
    rows = await vocab.user_progress(session, user, deck)
    return VocabProgressOut(words={p.word_id: [p.seen, p.correct, p.wrong, p.streak] for p in rows})


@router.post("/answers", status_code=status.HTTP_204_NO_CONTENT)
async def post_answers(body: VocabAnswersIn, user: CurrentUser, session: SessionDep):
    await vocab.record_answers(session, user, [(a.word_id, a.correct) for a in body.answers])
