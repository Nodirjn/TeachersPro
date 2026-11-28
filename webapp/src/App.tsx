import { GraduationCap } from 'lucide-react'
import { lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { Route, Routes } from 'react-router-dom'

import { AuthProvider, type AuthState } from '@/auth/AuthProvider'
import { BattleProvider } from '@/battle/BattleProvider'
import { BrandTheme } from '@/components/BrandTheme'
import { AppShell } from '@/components/layout'
import { Spinner } from '@/components/ui'
import { ActivityPage } from '@/pages/ActivityPage'
import { BattlePage } from '@/pages/BattlePage'
import { ComingSoonPage } from '@/pages/ComingSoonPage'
import { CoursePage } from '@/pages/CoursePage'
import { CoursesPage } from '@/pages/CoursesPage'
import { CriticalHomePage } from '@/pages/CriticalHomePage'
import { CriticalLeaderboardPage } from '@/pages/CriticalLeaderboardPage'
import { CriticalPlayPage } from '@/pages/CriticalPlayPage'
import { DailyTaskPage } from '@/pages/DailyTaskPage'
import { DebateHomePage } from '@/pages/DebateHomePage'
import { DebatePlayPage } from '@/pages/DebatePlayPage'
import {
  AfterBookPage,
  BadgesPage,
  JournalListPage,
  MyNotesPage,
  MyWordsPage,
  ReadingCalendarPage,
  WordQuizPage,
  WordReviewPage,
} from '@/pages/ExtensivePages'
import { GamesPage } from '@/pages/GamesPage'
import {
  VerbsFlashcardsPage,
  VerbsGroupsPage,
  VerbsHomePage,
  VerbsLearnPage,
  VerbsPracticePage,
  VerbsProgressPage,
  VerbsRevisionPage,
} from '@/pages/VerbsPages'
import {
  GrammarHomePage,
  GrammarTestPage,
  GrammarTopicPage,
  GrammarUnitPage,
} from '@/pages/GrammarPages'
import {
  GymActivityPage,
  GymAttemptPage,
  GymHomePage,
  GymPlayPage,
  GymProgressPage,
} from '@/pages/GymPages'
import { TeacherPage, TeacherStudentPage } from '@/pages/TeacherPages'
import { HomePage } from '@/pages/HomePage'
import { LessonPage } from '@/pages/LessonPage'
import { MarathonsPage as BattleStatsPage } from '@/pages/MarathonsPage'
import {
  LeaderboardPage,
  MarathonPage,
  MarathonsPage,
  PracticeSetPage,
  PracticeUnitPage,
  ResourcesPage,
} from '@/pages/SectionPages'
import {
  CollectionGroupPage,
  CollectionLearnPage,
  CollectionPage,
  CollectionPlayPage,
} from '@/pages/CollectionPages'
import { SchoolGate } from '@/components/SchoolGate'
import { MorePage } from '@/pages/MorePage'
import { PracticePage, PracticeSetsPage, PracticeWordsPage } from '@/pages/PracticePage'
import { ProgressPage } from '@/pages/ProgressPage'
import { ReadingListPage, ReadingTaskPage } from '@/pages/ReadingPages'
import { UnitPage } from '@/pages/UnitPage'
import { VocabularyHubPage } from '@/pages/VocabularyHubPage'
import { VocabHomePage } from '@/pages/VocabHomePage'
import { VocabMenuPage } from '@/pages/VocabMenuPage'
import { VocabMixedPage } from '@/pages/VocabMixedPage'
import { VocabPlayPage } from '@/pages/VocabPlayPage'
import { WordDayPage } from '@/pages/WordDayPage'
import { WordPathPage } from '@/pages/WordPathPage'

function AuthFallback({ state }: { state: AuthState }) {
  const { t } = useTranslation()
  return (
    <div className="grid min-h-dvh place-items-center p-8 text-center">
      <div className="flex flex-col items-center gap-4">
        <span className="grid size-16 place-items-center rounded-3xl bg-gradient-to-br from-brand-400 to-brand-700 text-white shadow-card">
          <GraduationCap size={32} />
        </span>
        <p className="text-xl font-extrabold">{t('brand.name')}</p>
        {state.status === 'loading' ? (
          <Spinner />
        ) : (
          <p className="max-w-64 text-ink-soft">
            {state.status === 'error' && state.message.includes('other_teacher')
              ? t('errors.otherTeacher')
              : t('errors.auth')}
          </p>
        )}
      </div>
    </div>
  )
}

// The PDF reader (pdf.js) loads only when a book is opened.
const Reader = lazy(() => import('@/reading/Reader'))

export default function App() {
  return (
    <AuthProvider fallback={(state) => <AuthFallback state={state} />}>
      <BrandTheme />
      <SchoolGate>
        <BattleProvider>
          <Routes>
            <Route
              path="reading/:id/read"
              element={
                <Suspense fallback={<Spinner />}>
                  <Reader />
                </Suspense>
              }
            />
            <Route element={<AppShell />}>
              <Route index element={<HomePage />} />
              <Route path="courses" element={<CoursesPage />} />
              <Route path="course/:slug" element={<CoursePage />} />
              <Route path="units/:id" element={<UnitPage />} />
              <Route path="lessons/:id" element={<LessonPage />} />
              <Route path="activities/:id" element={<ActivityPage />} />
              <Route path="daily-task" element={<DailyTaskPage />} />
              <Route path="games" element={<GamesPage />} />
              <Route path="gym" element={<GymHomePage />} />
              <Route path="gym/progress" element={<GymProgressPage />} />
              <Route path="gym/attempts/:id" element={<GymAttemptPage />} />
              <Route path="gym/:activity" element={<GymActivityPage />} />
              <Route path="gym/:activity/:setId" element={<GymPlayPage />} />
              <Route path="teacher" element={<TeacherPage />} />
              <Route path="teacher/students/:id" element={<TeacherStudentPage />} />
              <Route path="marathons" element={<MarathonsPage />} />
              <Route path="marathons/:id" element={<MarathonPage />} />
              <Route path="battle/stats" element={<BattleStatsPage />} />
              <Route path="resources" element={<ResourcesPage />} />
              <Route path="leaderboard" element={<LeaderboardPage />} />
              <Route path="practice/sets/:id" element={<PracticeSetPage />} />
              <Route path="practice/unit/:group" element={<PracticeUnitPage />} />
              <Route path="battle" element={<BattlePage />} />
              <Route path="debate" element={<DebateHomePage />} />
              <Route path="debate/:id" element={<DebatePlayPage />} />
              <Route path="practice/vocabulary" element={<VocabularyHubPage />} />
              <Route path="grammar" element={<GrammarHomePage />} />
              <Route path="verbs" element={<VerbsHomePage />} />
              <Route path="verbs/learn" element={<VerbsLearnPage />} />
              <Route path="verbs/flashcards" element={<VerbsFlashcardsPage />} />
              <Route path="verbs/practice" element={<VerbsPracticePage />} />
              <Route path="verbs/groups" element={<VerbsGroupsPage />} />
              <Route path="verbs/revision" element={<VerbsRevisionPage />} />
              <Route path="verbs/progress" element={<VerbsProgressPage />} />
              <Route path="grammar/topics/:id" element={<GrammarTopicPage />} />
              <Route path="grammar/units/:n" element={<GrammarUnitPage />} />
              <Route path="grammar/test" element={<GrammarTestPage />} />
              <Route path="games/enterprise3" element={<VocabHomePage />} />
              <Route path="words" element={<WordPathPage />} />
              <Route path="words/day/:day" element={<WordDayPage />} />
              <Route path="critical" element={<CriticalHomePage />} />
              <Route path="critical/leaderboard" element={<CriticalLeaderboardPage />} />
              <Route path="critical/:id" element={<CriticalPlayPage />} />
              <Route path="games/mixed" element={<VocabMixedPage />} />
              <Route path="games/menu" element={<VocabMenuPage />} />
              <Route path="games/play/:game" element={<VocabPlayPage />} />
              <Route path="practice" element={<PracticePage />} />
              <Route path="practice/words" element={<PracticeWordsPage />} />
              <Route path="practice/sets" element={<PracticeSetsPage />} />
              <Route path="c/:id" element={<CollectionPage />} />
              <Route path="c/:id/g/:group" element={<CollectionGroupPage />} />
              <Route path="c/:id/learn" element={<CollectionLearnPage />} />
              <Route path="c/:id/play/:game" element={<CollectionPlayPage />} />
              <Route path="reading" element={<ReadingListPage />} />
              <Route path="reading/calendar" element={<ReadingCalendarPage />} />
              <Route path="reading/words" element={<MyWordsPage />} />
              <Route path="reading/words/review" element={<WordReviewPage />} />
              <Route path="reading/words/quiz" element={<WordQuizPage />} />
              <Route path="reading/notes" element={<MyNotesPage />} />
              <Route path="reading/journal" element={<JournalListPage />} />
              <Route path="reading/badges" element={<BadgesPage />} />
              <Route path="reading/book/:id" element={<AfterBookPage />} />
              <Route path="reading/:id" element={<ReadingTaskPage />} />
              <Route path="progress" element={<ProgressPage />} />
              <Route path="more" element={<MorePage />} />
              <Route path="*" element={<ComingSoonPage />} />
            </Route>
          </Routes>
        </BattleProvider>
      </SchoolGate>
    </AuthProvider>
  )
}
