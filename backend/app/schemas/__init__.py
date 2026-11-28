"""Pydantic models describing the public API contract."""

from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class Schema(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# --- Auth & profile ----------------------------------------------------------


class TelegramAuthIn(BaseModel):
    init_data: str = Field(min_length=1)
    teacher: str | None = Field(default=None, max_length=32)  # school slug from `?t=`


class DevAuthIn(BaseModel):
    telegram_id: int
    first_name: str = "Developer"
    approved: bool = True  # dev/test logins skip the teacher's approval unless asked
    teacher: str | None = Field(default=None, max_length=32)


class UserOut(Schema):
    id: int
    telegram_id: int
    first_name: str
    last_name: str | None
    username: str | None
    photo_url: str | None
    language: str
    role: str
    access: str = "approved"
    real_name: str = ""
    group_name: str = ""
    retry_in_seconds: int | None = None


class AccessRequestIn(BaseModel):
    name: str = Field(min_length=3, max_length=64)
    group: str = Field(min_length=1, max_length=20)


class UserUpdate(BaseModel):
    # Checked against the school's interface languages in the route.
    language: str = Field(min_length=2, max_length=2)


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


# --- Courses -----------------------------------------------------------------


class EnrollmentOut(BaseModel):
    status: str
    starts_at: datetime
    expires_at: datetime | None
    month_current: int | None
    month_total: int | None


class CourseCard(BaseModel):
    id: int
    slug: str
    title: str
    subtitle: str | None
    level: str | None
    cover_url: str | None
    access: str
    access_state: str
    total_lessons: int
    completed_lessons: int
    percent: int
    next_lesson_id: int | None
    enrollment: EnrollmentOut | None


class UnitOut(BaseModel):
    id: int
    number: int
    title: str
    total_lessons: int
    completed_lessons: int
    percent: int
    locked: bool


class CourseDetail(CourseCard):
    description: str | None
    units: list[UnitOut]


class LessonItem(BaseModel):
    id: int
    number: int
    title: str
    duration_seconds: int
    has_video: bool
    completed: bool
    locked: bool


class ActivityItem(BaseModel):
    id: int
    kind: str
    title: str
    completed: bool
    score: int | None


class UnitDetail(BaseModel):
    id: int
    number: int
    title: str
    course_slug: str
    course_title: str
    lessons: list[LessonItem]
    materials: list[ActivityItem]


class LessonRef(BaseModel):
    id: int
    number: int
    title: str


class LessonProgressOut(BaseModel):
    position_seconds: int
    watched_seconds: int
    completed: bool


class LessonDetail(BaseModel):
    id: int
    number: int
    title: str
    description: str | None
    duration_seconds: int
    course_slug: str
    course_title: str
    unit: LessonRef
    playback: dict[str, Any] | None
    progress: LessonProgressOut
    activities: list[ActivityItem]
    prev_lesson_id: int | None
    next_lesson_id: int | None


class ActivityDetail(BaseModel):
    id: int
    lesson_id: int
    kind: str
    title: str
    payload: dict[str, Any]
    completed: bool
    score: int | None


# --- Progress ----------------------------------------------------------------


class WatchProgressIn(BaseModel):
    position_seconds: int = Field(ge=0)
    watched_seconds: int = Field(ge=0)


class SubmitAnswersIn(BaseModel):
    answers: dict[str, int]


class QuestionResultOut(BaseModel):
    id: str
    correct: bool
    answer: int
    explanation: str | None


class SubmitResultOut(BaseModel):
    score: int
    correct: int
    total: int
    results: list[QuestionResultOut]


class FileLinkOut(BaseModel):
    url: str


class ProgressOverview(BaseModel):
    courses: list[CourseCard]
    lessons_completed: int
    activities_completed: int
    skills: dict[str, int | None]


class EnrollmentRequestOut(BaseModel):
    id: int
    status: str
    created_at: datetime


# --- Daily speaking task ----------------------------------------------------------


class SpeakingDay(BaseModel):
    date: date
    done: bool
    is_today: bool
    is_future: bool


class SpeakingResult(BaseModel):
    score: float
    level: str | None
    summary: str
    created_at: datetime


class SpeakingToday(BaseModel):
    date: date
    level: str
    levels: list[str]
    title: str
    prompt: str
    questions: list[str]
    attempts_used: int
    attempts_max: int
    best_score: float | None
    streak: int
    max_seconds: int
    week: list[SpeakingDay]
    latest: SpeakingResult | None
    ai_enabled: bool


class SpeakingLevelIn(BaseModel):
    level: Literal["A2", "B1", "B2", "C1"]


# --- Vocabulary games -------------------------------------------------------------


class VocabWordOut(BaseModel):
    id: int
    unit: int
    english: str
    uzbek: str
    pos: str
    definition: str
    example: str
    topic: str = ""
    gap: str = ""
    gap_wrong: list[str] = []


class VocabDeckOut(BaseModel):
    deck: str
    title: str
    words: list[VocabWordOut]


class VocabProgressOut(BaseModel):
    # word id -> [seen, correct, wrong, streak]
    words: dict[int, list[int]]


class VocabAnswer(BaseModel):
    word_id: int
    correct: bool


class VocabAnswersIn(BaseModel):
    answers: list[VocabAnswer] = Field(max_length=200)


# --- Beginner 1000 word path -----------------------------------------------------


class PathDayOut(BaseModel):
    day: int
    correct: int
    total: int


class PathTopicOut(BaseModel):
    name: str
    total: int
    learned: int


class PathStateOut(BaseModel):
    deck: str
    title: str
    total_days: int
    words_per_day: int
    total_words: int
    learned: int
    current_day: int
    can_start_new: bool
    finished: bool
    streak: int
    premium: bool
    completed: list[PathDayOut]
    topics: list[PathTopicOut]


class PathSessionOut(BaseModel):
    day: int
    is_new: bool
    word_ids: list[int]
    review_ids: list[int]
    premium: bool


class PathCompleteIn(BaseModel):
    correct: int = Field(ge=0, le=500)
    total: int = Field(ge=0, le=500)


# --- Critical thinking games -----------------------------------------------------


class CriticalQuestionOut(BaseModel):
    n: int
    component: str
    instruction: str
    question: str
    options: list[str]


class CriticalBestOut(BaseModel):
    score: int
    correct: int
    stars: int
    attempts: int


class CriticalGameOut(BaseModel):
    id: int
    title: str
    emoji: str
    units: str
    text: str
    unlocked: bool
    best: CriticalBestOut | None
    questions: list[CriticalQuestionOut]


class CriticalListOut(BaseModel):
    games: list[CriticalGameOut]
    total_stars: int
    max_stars: int
    total_score: int
    solved: int
    badge: bool
    seconds_per_question: int


class CriticalCheckIn(BaseModel):
    n: int
    choice: int | None = Field(default=None, ge=0, le=3)


class CriticalCheckOut(BaseModel):
    correct: bool
    answer: int
    explanation: str


class CriticalAnswerIn(BaseModel):
    n: int
    choice: int | None = Field(default=None, ge=0, le=3)
    ms: int = Field(default=0, ge=0, le=600_000)


class CriticalFinishIn(BaseModel):
    answers: list[CriticalAnswerIn] = Field(max_length=20)


class CriticalFinishOut(BaseModel):
    score: int
    correct: int
    total: int
    stars: int
    components: dict[str, list[int]]  # component -> [correct, total]
    best: CriticalBestOut
    is_best: bool
    next_unlocked: bool
    badge: bool


class LeaderRowOut(BaseModel):
    rank: int
    name: str
    score: int
    stars: int
    me: bool


class LeaderboardOut(BaseModel):
    rows: list[LeaderRowOut]
    me: LeaderRowOut | None
