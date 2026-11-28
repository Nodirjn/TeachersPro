import { useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import {
  Banknote,
  LayoutGrid,
  UserPlus,
  CreditCard,
  Languages,
  BarChart3,
  History,
  Settings,
  CheckSquare,
  Megaphone,
  School2,
  Table2,
  GraduationCap,
  Inbox,
  LayoutDashboard,
  LogOut,
  School as SchoolIcon,
  Users,
} from 'lucide-react'
import { Fragment, useEffect, useState } from 'react'
import {
  Navigate,
  NavLink,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom'

import { Spinner } from '@/components/ui'
import { ApiError, setAccessToken } from '@/lib/api'

import { useAdminMe, useInbox, type AdminMe } from './api'
import { BillingConsolePage, BillingPage } from './BillingPages'
import { savedAdminLanguage, setAdminLanguage, useAdminT } from './i18n'
import { useProfile } from './saasApi'
import { SchoolProfilePage, SetupWizard } from './SchoolProfilePage'
import {
  LeaderboardAdminPage,
  MarathonsAdminPage,
  PracticeAdminPage,
  ResourcesAdminPage,
} from './SectionAdminPages'
import { LANGUAGE_NAMES, LANGUAGES, setLanguage } from '@/i18n'
import { LoginPage } from './LoginPage'
import { AnnouncementsPage } from './AnnouncementsPage'
import { AuditPage } from './AuditPage'
import { APP_PAGES } from './appPages'
import { AppsPage, Crumbs, ExtraPracticeAdminPage } from './AppsPage'
import { VocabularyAdminPage, VocabularyTypePage } from './VocabularyAdminPage'
import { CollectionsAdminPage } from './CollectionsAdminPage'
import { LeadsPage } from './LeadsPage'
import { ClassesPage } from './ClassesPage'
import { ContentPage } from './ContentPage'
import { CourseEditorPage } from './CourseEditorPage'
import { GradebookPage } from './GradebookPage'
import { InboxPage } from './InboxPage'
import { OverviewPage } from './OverviewPage'
import { PlatformPage } from './PlatformPage'
import { ReadingAdminPage, ReadingAssignmentPage } from './ReadingAdminPage'
import { RequestsPage } from './RequestsPage'
import { SettingsPage } from './SettingsPage'
import { StudentPage } from './StudentPage'
import { StudentsPage } from './StudentsPage'
import { TeachersPage } from './TeachersPage'
import { useSchoolId } from './useSchoolId'

const TOKEN_KEY = 'ustozpro.admin.token'
const SCHOOL_KEY = 'ustozpro.admin.school'

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function store(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    /* private mode: the session lasts until the tab is closed */
  }
}

/** The web admin panel (https://<domain>/admin), outside Telegram. */
export default function AdminApp() {
  const [token, setToken] = useState<string | null>(() => {
    const saved = stored(TOKEN_KEY)
    setAccessToken(saved)
    return saved
  })
  const client = useQueryClient()

  const signIn = (value: string) => {
    store(TOKEN_KEY, value)
    setAccessToken(value)
    client.clear()
    setToken(value)
  }
  const signOut = () => {
    store(TOKEN_KEY, null)
    setAccessToken(null)
    client.clear()
    setToken(null)
  }

  useEffect(() => {
    document.title = 'Ustozpro · Admin'
    const saved = savedAdminLanguage()
    if (saved) setLanguage(saved)
  }, [])

  if (!token) return <LoginPage onSignedIn={signIn} />
  return <SignedIn onSignOut={signOut} />
}

function SignedIn({ onSignOut }: { onSignOut(): void }) {
  const me = useAdminMe()
  if (me.isPending) return <Spinner />
  if (me.error) {
    const expired = me.error instanceof ApiError && [401, 403].includes(me.error.status)
    if (expired) {
      onSignOut()
      return null
    }
    return (
      <div className="grid min-h-dvh place-items-center p-6 text-center text-ink-soft">
        Server bilan aloqa yo‘q. Sahifani yangilang.
      </div>
    )
  }
  const first =
    me.data.schools.find((s) => String(s.id) === stored(SCHOOL_KEY)) ?? me.data.schools[0]
  return (
    <Routes>
      <Route path="/admin" element={<Navigate to={`/admin/s/${first.id}`} replace />} />
      <Route path="/admin/s/:school" element={<Shell me={me.data} onSignOut={onSignOut} />}>
        <Route index element={<OverviewPage />} />
        <Route path="inbox" element={<InboxPage />} />
        <Route path="students" element={<StudentsPage />} />
        <Route path="classes" element={<ClassesPage />} />
        <Route path="gradebook" element={<GradebookPage />} />
        <Route path="announcements" element={<AnnouncementsPage />} />
        <Route path="students/:id" element={<StudentPage />} />
        <Route path="requests" element={<RequestsPage />} />
        <Route path="reading" element={<ReadingAdminPage />} />
        <Route path="reading/:id" element={<ReadingAssignmentPage />} />
        <Route path="teachers" element={<TeachersPage owner={me.data.owner} />} />
        <Route path="content" element={<ContentPage />} />
        <Route path="courses" element={<ContentPage only="courses" />} />
        <Route path="speaking" element={<ContentPage only="topics" />} />
        <Route path="content/courses/:courseId" element={<CourseEditorPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="history" element={<AuditPage owner={me.data.owner} />} />
        <Route path="platform" element={<PlatformPage owner={me.data.owner} />} />
        <Route path="setup" element={<SetupWizard />} />
        <Route path="profile" element={<SchoolProfilePage />} />
        <Route path="practice" element={<PracticeAdminPage />} />
        <Route path="marathons" element={<MarathonsAdminPage />} />
        <Route path="sections" element={<CollectionsAdminPage />} />
        <Route path="apps" element={<AppsPage />} />
        <Route path="vocabulary" element={<VocabularyAdminPage />} />
        <Route path="vocabulary/:id" element={<VocabularyTypePage />} />
        <Route path="extra" element={<ExtraPracticeAdminPage />} />
        <Route path="leads" element={<LeadsPage owner={me.data.owner} />} />
        <Route path="resources" element={<ResourcesAdminPage />} />
        <Route path="leaderboard" element={<LeaderboardAdminPage />} />
        <Route path="billing" element={<BillingPage />} />
        <Route path="console" element={<BillingConsolePage owner={me.data.owner} />} />
      </Route>
      <Route path="*" element={<Navigate to="/admin" replace />} />
    </Routes>
  )
}

function Shell({ me, onSignOut }: { me: AdminMe; onSignOut(): void }) {
  const { t, i18n } = useAdminT()
  const schoolId = useSchoolId()
  const navigate = useNavigate()
  const location = useLocation()
  const profile = useProfile(schoolId)
  const school = me.schools.find((s) => s.id === schoolId)

  useEffect(() => {
    if (school) store(SCHOOL_KEY, String(school.id))
  }, [school])

  const inbox = useInbox(schoolId)
  const inboxCount = inbox.data
    ? inbox.data.access_pending +
      inbox.data.course_requests +
      inbox.data.gym.length +
      inbox.data.speaking.length
    : 0

  if (!school) return <Navigate to="/admin" replace />
  const base = `/admin/s/${school.id}`
  // A new school's teacher starts with the setup wizard.
  if (
    profile.data &&
    !profile.data.setup_done &&
    !me.owner &&
    !location.pathname.endsWith('/setup')
  )
    return <Navigate to={`${base}/setup`} replace />
  type NavItem = {
    to: string
    label: string
    icon: typeof LayoutDashboard
    end: boolean
    badge: number
    heading?: string
    match?: (path: string) => boolean
  }
  const appPage = (path: string) =>
    path.endsWith('/apps') || (path.split('/')[4] ?? '') in APP_PAGES
  const links: NavItem[] = [
    { to: base, label: t('nav.overview'), icon: LayoutDashboard, end: true, badge: 0 },
    {
      to: `${base}/apps`,
      label: t('nav.apps'),
      icon: LayoutGrid,
      end: false,
      badge: 0,
      match: appPage,
    },
    {
      heading: t('nav.groupSchool'),
      to: `${base}/inbox`,
      label: t('nav.inbox'),
      icon: CheckSquare,
      end: false,
      badge: inboxCount,
    },
    { to: `${base}/students`, label: t('nav.students'), icon: Users, end: false, badge: 0 },
    { to: `${base}/classes`, label: t('nav.classes'), icon: School2, end: false, badge: 0 },
    { to: `${base}/gradebook`, label: t('nav.gradebook'), icon: Table2, end: false, badge: 0 },
    { to: `${base}/requests`, label: t('nav.requests'), icon: Inbox, end: false, badge: 0 },
    {
      to: `${base}/announcements`,
      label: t('nav.announcements'),
      icon: Megaphone,
      end: false,
      badge: 0,
    },
    {
      heading: t('nav.groupBusiness'),
      to: `${base}/profile`,
      label: t('nav.profile'),
      icon: Languages,
      end: false,
      badge: 0,
    },
    { to: `${base}/settings`, label: t('nav.settings'), icon: Settings, end: false, badge: 0 },
    { to: `${base}/billing`, label: t('nav.billing'), icon: CreditCard, end: false, badge: 0 },
    { to: `${base}/history`, label: t('nav.history'), icon: History, end: false, badge: 0 },
    ...(me.owner
      ? [
          {
            heading: t('nav.groupOwner'),
            to: `${base}/console`,
            label: t('nav.console'),
            icon: Banknote,
            end: false,
            badge: 0,
          },
          { to: `${base}/leads`, label: t('nav.leads'), icon: UserPlus, end: false, badge: 0 },
          {
            to: `${base}/teachers`,
            label: t('nav.teachers'),
            icon: SchoolIcon,
            end: false,
            badge: 0,
          },
          {
            to: `${base}/platform`,
            label: t('nav.platform'),
            icon: BarChart3,
            end: false,
            badge: 0,
          },
        ]
      : []),
  ]

  return (
    <div className="mx-auto flex min-h-dvh max-w-7xl flex-col md:flex-row">
      <aside className="flex shrink-0 flex-col gap-4 p-4 md:sticky md:top-0 md:h-dvh md:w-60 md:py-6">
        <div className="flex items-center gap-2.5 px-1">
          <span className="grid size-10 place-items-center rounded-2xl bg-gradient-to-br from-brand-400 to-brand-700 text-white shadow-card">
            <GraduationCap size={22} />
          </span>
          <div className="leading-tight">
            <p className="font-extrabold">Ustozpro</p>
            <p className="text-xs text-ink-soft">Admin panel</p>
          </div>
        </div>
        {me.schools.length > 1 && (
          <select
            value={school.id}
            onChange={(e) => navigate(`/admin/s/${e.target.value}`)}
            className="rounded-2xl border-2 border-line bg-surface px-3 py-2 text-sm font-semibold"
            aria-label="Maktab"
          >
            {me.schools.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.active ? '' : ' (o‘chirilgan)'}
              </option>
            ))}
          </select>
        )}
        {me.schools.length === 1 && (
          <p className="card px-3 py-2 text-sm font-bold">👩‍🏫 {school.name}</p>
        )}
        <nav className="flex gap-1 overflow-x-auto md:min-h-0 md:flex-1 md:flex-col md:overflow-y-auto">
          {links.map(({ to, label, icon: Icon, end, badge, heading, match }) => (
            <Fragment key={to}>
              {heading && (
                <p className="mt-3 hidden px-3 text-[11px] font-extrabold tracking-wide text-ink-soft/70 uppercase md:block">
                  {heading}
                </p>
              )}
              <NavLink
                to={to}
                end={end}
                className={({ isActive }) =>
                  clsx(
                    'flex shrink-0 items-center gap-2.5 rounded-2xl px-3 py-2.5 text-sm font-bold',
                    (match ? match(location.pathname) : isActive)
                      ? 'bg-brand-500 text-white shadow-card'
                      : 'text-ink-soft hover:bg-brand-50',
                  )
                }
              >
                <Icon size={18} />
                <span className="flex-1">{label}</span>
                {badge > 0 && (
                  <span className="rounded-full bg-amber-400 px-1.5 text-[11px] font-extrabold text-white">
                    {badge}
                  </span>
                )}
              </NavLink>
            </Fragment>
          ))}
        </nav>
        <label className="flex flex-col gap-1 px-1 text-xs font-bold text-ink-soft">
          {t('nav.language')}
          <select
            value={i18n.language}
            onChange={(e) => setAdminLanguage(e.target.value as (typeof LANGUAGES)[number])}
            className="rounded-2xl border-2 border-line bg-surface px-3 py-2 text-sm font-semibold text-ink"
          >
            {LANGUAGES.map((code) => (
              <option key={code} value={code}>
                {LANGUAGE_NAMES[code].flag} {LANGUAGE_NAMES[code].name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={onSignOut}
          className="hidden items-center gap-2 rounded-2xl px-3 py-2.5 text-sm font-bold text-ink-soft hover:bg-brand-50 md:flex"
        >
          <LogOut size={18} /> {t('nav.signOut')}
        </button>
      </aside>
      <main className="min-w-0 flex-1 px-4 pb-10 md:py-6 md:pr-6">
        <Crumbs />
        <Outlet />
      </main>
    </div>
  )
}
