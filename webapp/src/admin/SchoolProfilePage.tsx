import { useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Check, Sparkles, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { Button, ErrorState, Skeleton } from '@/components/ui'
import { patch, post, put, upload } from '@/lib/api'
import { PALETTES } from '@/lib/brand'

import { errorText, field } from './form'
import { useAdminT } from './i18n'
import { PageTitle } from './OverviewPage'
import { useProfile, useTemplates, type Profile } from './saasApi'
import { useSchoolId } from './useSchoolId'

type Draft = Pick<
  Profile,
  | 'target_language'
  | 'ui_languages'
  | 'default_language'
  | 'modules'
  | 'leaderboard_period'
  | 'app_title'
  | 'tagline'
  | 'brand_color'
>

const draftOf = (p: Profile): Draft => ({
  target_language: p.target_language,
  ui_languages: p.ui_languages,
  default_language: p.default_language,
  modules: p.modules,
  leaderboard_period: p.leaderboard_period,
  app_title: p.app_title,
  tagline: p.tagline,
  brand_color: p.brand_color,
})

function Toggle({
  on,
  disabled,
  onChange,
}: {
  on: boolean
  disabled?: boolean
  onChange(v: boolean): void
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={clsx(
        'relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50',
        on ? 'bg-brand-500' : 'bg-line',
      )}
      aria-pressed={on}
    >
      <span
        className={clsx(
          'absolute top-1 size-5 rounded-full bg-white shadow transition-all',
          on ? 'left-6' : 'left-1',
        )}
      />
    </button>
  )
}

function LanguagesEditor({
  profile,
  draft,
  set,
}: {
  profile: Profile
  draft: Draft
  set(d: Partial<Draft>): void
}) {
  const { t } = useAdminT()
  const toggleUi = (code: string) => {
    const next = draft.ui_languages.includes(code)
      ? draft.ui_languages.filter((c) => c !== code)
      : [...draft.ui_languages, code]
    if (!next.length) return
    set({
      ui_languages: next,
      default_language: next.includes(draft.default_language) ? draft.default_language : next[0],
    })
  }
  return (
    <div className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm font-bold">
        {t('profile.target')}
        <select
          className={field}
          value={draft.target_language}
          onChange={(e) => set({ target_language: e.target.value })}
        >
          {profile.catalog.target.map((l) => (
            <option key={l.code} value={l.code}>
              {l.name}
            </option>
          ))}
        </select>
        <span className="text-xs font-normal text-ink-soft">{t('profile.targetHint')}</span>
      </label>
      <div className="flex flex-col gap-2 text-sm font-bold">
        {t('profile.ui')}
        <div className="flex flex-wrap gap-2">
          {profile.catalog.ui.map((l) => {
            const on = draft.ui_languages.includes(l.code)
            return (
              <button
                key={l.code}
                type="button"
                onClick={() => toggleUi(l.code)}
                className={clsx(
                  'flex items-center gap-1.5 rounded-full border-2 px-3 py-1.5',
                  on ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-line text-ink-soft',
                )}
              >
                {on && <Check size={14} />} {l.name}
              </button>
            )
          })}
        </div>
        <span className="text-xs font-normal text-ink-soft">{t('profile.uiHint')}</span>
      </div>
      <label className="flex flex-col gap-1 text-sm font-bold">
        {t('profile.default')}
        <select
          className={field}
          value={draft.default_language}
          onChange={(e) => set({ default_language: e.target.value })}
        >
          {draft.ui_languages.map((code) => (
            <option key={code} value={code}>
              {profile.catalog.ui.find((l) => l.code === code)?.name ?? code}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

function SectionsEditor({
  profile,
  draft,
  set,
}: {
  profile: Profile
  draft: Draft
  set(d: Partial<Draft>): void
}) {
  const { t } = useAdminT()
  const homeT = useAdminT().i18n.getFixedT(null, 'translation')
  const label: Record<string, string> = {
    courses: homeT('home.tiles.myCourse'),
    extra_practice: homeT('home.tiles.extraPractice'),
    daily_task: homeT('home.tiles.dailyTask'),
    marathons: homeT('home.tiles.marathons'),
    games: homeT('home.tiles.games'),
    progress: homeT('home.tiles.myProgress'),
    leaderboard: homeT('home.tiles.leaderboard'),
    resources: homeT('home.tiles.resources'),
    reading: homeT('skills.reading'),
  }
  return (
    <div className="flex flex-col divide-y divide-line">
      {Object.keys(profile.module_names).map((key) => {
        const locked = profile.always_on.includes(key)
        return (
          <div key={key} className="flex items-center gap-3 py-2.5">
            <span className="flex-1 font-semibold">
              {label[key] ?? profile.module_names[key]}
              {locked && (
                <span className="ml-2 text-xs text-ink-soft">({t('profile.alwaysOn')})</span>
              )}
            </span>
            <Toggle
              on={draft.modules[key] ?? true}
              disabled={locked}
              onChange={(v) => set({ modules: { ...draft.modules, [key]: v } })}
            />
          </div>
        )
      })}
    </div>
  )
}

function BrandEditor({ draft, set }: { draft: Draft; set(d: Partial<Draft>): void }) {
  const { t } = useAdminT()
  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm font-bold">
        {t('setup.appTitle')}
        <input
          className={field}
          value={draft.app_title}
          maxLength={64}
          onChange={(e) => set({ app_title: e.target.value })}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-bold">
        {t('setup.tagline')}
        <input
          className={field}
          value={draft.tagline}
          maxLength={128}
          onChange={(e) => set({ tagline: e.target.value })}
        />
      </label>
      <div className="flex flex-col gap-1 text-sm font-bold">
        {t('setup.color')}
        <div className="flex flex-wrap gap-2">
          {Object.entries(PALETTES).map(([key, palette]) => (
            <button
              key={key}
              type="button"
              title={palette.label}
              onClick={() => set({ brand_color: key })}
              style={{ background: palette.shades[5] }}
              className={clsx(
                'grid size-9 place-items-center rounded-full text-white',
                draft.brand_color === key && 'ring-4 ring-brand-200',
              )}
            >
              {draft.brand_color === key && <Check size={16} />}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

async function save(schoolId: number, body: Record<string, unknown>) {
  return patch<Profile>(`/admin/schools/${schoolId}/profile`, body)
}

/** Admin panel → Languages & sections. */
export function SchoolProfilePage() {
  const schoolId = useSchoolId()
  const profile = useProfile(schoolId)
  if (profile.error)
    return <ErrorState error={profile.error} onRetry={() => void profile.refetch()} />
  if (!profile.data) return <Skeleton className="h-96" />
  return <ProfileForm key={profile.dataUpdatedAt} profile={profile.data} schoolId={schoolId} />
}

function ProfileForm({ profile, schoolId }: { profile: Profile; schoolId: number }) {
  const { t } = useAdminT()
  const client = useQueryClient()
  const [draft, setDraft] = useState<Draft>(() => draftOf(profile))
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const set = (d: Partial<Draft>) => setDraft({ ...draft, ...d })

  const submit = async () => {
    setMessage(null)
    try {
      await save(schoolId, draft)
      await client.invalidateQueries({ queryKey: ['admin'] })
      setMessage({ ok: true, text: t('common.saved') })
    } catch (error) {
      setMessage({ ok: false, text: errorText(error) })
    }
  }

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <PageTitle title={t('profile.title')} sub={t('profile.sub')} />
      {!profile.is_default && !profile.bot_username && (
        <div className="card border-2 border-amber-300 p-5">
          <p className="mb-2 font-extrabold">🤖 {t('setup.step5')}</p>
          <BotStep schoolId={schoolId} />
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="card p-5">
          <LanguagesEditor profile={profile} draft={draft} set={set} />
        </div>
        <div className="card flex flex-col gap-2 p-5">
          <p className="text-sm font-bold">{t('profile.sections')}</p>
          <p className="text-xs text-ink-soft">{t('profile.sectionsHint')}</p>
          <SectionsEditor profile={profile} draft={draft} set={set} />
          <label className="mt-2 flex flex-col gap-1 text-sm font-bold">
            {t('profile.leaderboard')}
            <select
              className={field}
              value={draft.leaderboard_period}
              onChange={(e) =>
                set({ leaderboard_period: e.target.value as Draft['leaderboard_period'] })
              }
            >
              {(['week', 'month', 'all'] as const).map((p) => (
                <option key={p} value={p}>
                  {t(`profile.${p}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <Button className="w-auto!" onClick={() => void submit()}>
          {t('common.save')}
        </Button>
        {message && (
          <span
            className={clsx(
              'text-sm font-semibold',
              message.ok ? 'text-emerald-600' : 'text-rose-600',
            )}
          >
            {message.text}
          </span>
        )}
      </div>
    </div>
  )
}

/** Shown on a new school's first sign-in: brand → languages → sections → first content. */
/** Connect the school's own bot: BotFather gives a token, we do the rest. */
function BotStep({ schoolId }: { schoolId: number }) {
  const { t } = useAdminT()
  const client = useQueryClient()
  const [token, setToken] = useState('')
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null)
  const connect = async () => {
    try {
      const res = await put<{ bot_username: string }>(`/admin/schools/${schoolId}/bot`, { token })
      setState({ ok: true, text: t('setup.botOk', { name: res.bot_username || '—' }) })
      await client.invalidateQueries({ queryKey: ['admin'] })
    } catch (e) {
      setState({ ok: false, text: errorText(e) })
    }
  }
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p className="font-semibold">{t('setup.botIntro')}</p>
      <ol className="flex list-decimal flex-col gap-1 pl-5 text-ink-soft">
        <li>{t('setup.bot1')}</li>
        <li>{t('setup.bot2')}</li>
        <li>{t('setup.bot3')}</li>
      </ol>
      <input
        className={field}
        placeholder="123456789:AA…"
        value={token}
        onChange={(e) => setToken(e.target.value)}
      />
      <Button className="w-auto! self-start" onClick={() => void connect()}>
        {t('setup.botConnect')}
      </Button>
      {state && (
        <p
          className={clsx(
            'rounded-2xl p-3',
            state.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700',
          )}
        >
          {state.text}
        </p>
      )}
      <p className="text-xs text-ink-soft">{t('setup.botLater')}</p>
    </div>
  )
}

export function SetupWizard() {
  const schoolId = useSchoolId()
  const profile = useProfile(schoolId)
  if (!profile.data) return <Skeleton className="h-96" />
  return <Wizard profile={profile.data} schoolId={schoolId} />
}

function Wizard({ profile, schoolId }: { profile: Profile; schoolId: number }) {
  const { t } = useAdminT()
  const navigate = useNavigate()
  const client = useQueryClient()
  const templates = useTemplates()
  const [step, setStep] = useState(0)
  const [draft, setDraft] = useState<Draft>(() => draftOf(profile))
  const [created, setCreated] = useState<string[]>([])
  const [error, setError] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)

  const set = (d: Partial<Draft>) => setDraft({ ...draft, ...d })
  // A school that signed up on its own connects its Telegram bot as the last step.
  const needsBot = !profile.is_default && !profile.bot_username
  const steps = [
    t('setup.step1'),
    t('setup.step2'),
    t('setup.step3'),
    t('setup.step4'),
    ...(needsBot ? [t('setup.step5')] : []),
  ]
  const last = steps.length - 1

  const run = async (label: string, job: () => Promise<unknown>) => {
    setError('')
    try {
      await job()
      setCreated((c) => [...c, label])
    } catch (e) {
      setError(errorText(e))
    }
  }
  const finish = async () => {
    await save(schoolId, { ...draft, setup_done: true })
    await client.invalidateQueries({ queryKey: ['admin'] })
    navigate(`/admin/s/${schoolId}`)
  }
  const next = async () => {
    setError('')
    try {
      if (step < 3) await save(schoolId, draft)
      setStep(step + 1)
    } catch (e) {
      setError(errorText(e))
    }
  }

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-extrabold">
          <Sparkles className="text-amber-500" /> {t('setup.title')}
        </h1>
        <p className="text-sm text-ink-soft">{t('setup.sub')}</p>
      </div>
      <ol className={clsx('grid gap-2', needsBot ? 'grid-cols-5' : 'grid-cols-4')}>
        {steps.map((label, i) => (
          <li
            key={label}
            className={clsx(
              'rounded-2xl px-3 py-2 text-center text-xs font-bold',
              i === step
                ? 'bg-brand-500 text-white'
                : i < step
                  ? 'bg-brand-100 text-brand-700'
                  : 'bg-line/60 text-ink-soft',
            )}
          >
            {i + 1}. {label}
          </li>
        ))}
      </ol>
      <div className="card p-5">
        {step === 0 && <BrandEditor draft={draft} set={set} />}
        {step === 1 && <LanguagesEditor profile={profile} draft={draft} set={set} />}
        {step === 2 && <SectionsEditor profile={profile} draft={draft} set={set} />}
        {step === 3 && (
          <div className="flex flex-col gap-3">
            <p className="text-sm font-semibold">{t('setup.firstContent')}</p>
            {templates.data?.courses.map((tpl) => (
              <button
                key={tpl.key}
                type="button"
                onClick={() =>
                  void run(tpl.title, () =>
                    post(`/admin/schools/${schoolId}/templates/course`, {
                      template: tpl.key,
                      title: tpl.title.split('—')[0].trim(),
                    }),
                  )
                }
                className="card pressable flex flex-col items-start gap-1 p-4 text-left"
              >
                <span className="text-xs font-bold text-brand-600">{t('setup.courseTpl')}</span>
                <span className="font-extrabold">{tpl.title}</span>
                <span className="text-xs text-ink-soft">{tpl.description}</span>
              </button>
            ))}
            {templates.data?.marathons.map((tpl) => (
              <button
                key={tpl.key}
                type="button"
                onClick={() =>
                  void run(tpl.title, () =>
                    post(`/admin/schools/${schoolId}/templates/marathon`, { template: tpl.key }),
                  )
                }
                className="card pressable flex flex-col items-start gap-1 p-4 text-left"
              >
                <span className="text-xs font-bold text-amber-600">{t('setup.marathonTpl')}</span>
                <span className="font-extrabold">{tpl.title}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              className="card pressable flex items-center gap-2 p-4 text-left font-bold"
            >
              <Upload size={18} /> {t('setup.importTpl')}
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (!file) return
                const form = new FormData()
                form.append('file', file)
                void run(file.name, () =>
                  upload(`/admin/schools/${schoolId}/practice-sets/import`, form),
                )
              }}
            />
            {created.map((c) => (
              <p key={c} className="text-sm font-semibold text-emerald-600">
                {t('setup.created')} {c}
              </p>
            ))}
          </div>
        )}
        {step === 4 && <BotStep schoolId={schoolId} />}
        {error && <p className="mt-3 rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      </div>
      <div className="flex gap-2">
        {step > 0 && (
          <Button variant="soft" className="w-auto!" onClick={() => setStep(step - 1)}>
            {t('setup.back')}
          </Button>
        )}
        <span className="flex-1" />
        <Button variant="soft" className="w-auto!" onClick={() => void finish()}>
          {t('setup.skip')}
        </Button>
        {step < last ? (
          <Button className="w-auto!" onClick={() => void next()}>
            {t('setup.next')}
          </Button>
        ) : (
          <Button className="w-auto!" onClick={() => void finish()}>
            {t('setup.finish')}
          </Button>
        )}
      </div>
    </div>
  )
}
