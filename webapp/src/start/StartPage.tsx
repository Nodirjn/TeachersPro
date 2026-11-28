import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowRight, Check, GraduationCap } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { isLanguage, LANGUAGE_NAMES, LANGUAGES, setLanguage, type Language } from '@/i18n'
import { api, ApiError, post } from '@/lib/api'

import { START_TEXT, type Audience } from './content'

interface StartInfo {
  bot_username: string
  audiences: Record<Audience, { students: string[] }>
  prices: { setup: number; platform: number; ai: number }
  trial_days: number
  catalog: { ui: { code: string; name: string }[]; target: { code: string; name: string }[] }
  dev_signup: boolean
}

interface TelegramUser {
  id: number
  first_name?: string
  last_name?: string
  username?: string
  photo_url?: string
  auth_date: number
  hash: string
}

declare global {
  interface Window {
    __ustozproSignup?: (user: TelegramUser) => void
  }
}

const AUDIENCES: Audience[] = ['tutor', 'center', 'university']
const TONE: Record<Audience, string> = {
  tutor: 'from-violet-500 to-brand-600',
  center: 'from-amber-500 to-orange-500',
  university: 'from-sky-500 to-blue-600',
}
const field =
  'w-full rounded-2xl border-2 border-line bg-surface px-4 py-3 outline-none focus:border-brand-400'

/** Public page (/start): who it is for, what each audience gets, prices and self-serve signup. */
export default function StartPage() {
  const { i18n } = useTranslation()
  const lang: Language = isLanguage(i18n.language) ? i18n.language : 'uz'
  const T = START_TEXT[lang]
  const info = useQuery({
    queryKey: ['public', 'start'],
    queryFn: () => api<StartInfo>('/public/start'),
  })
  const [audience, setAudience] = useState<Audience>('tutor')
  const details = useRef<HTMLDivElement>(null)
  const form = useRef<HTMLDivElement>(null)

  const pick = (a: Audience) => {
    setAudience(a)
    details.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const toForm = () => form.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const prices = info.data?.prices

  return (
    <div className="min-h-dvh bg-bg text-ink">
      <header className="sticky top-0 z-20 border-b border-line/60 bg-bg/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <span className="grid size-9 place-items-center rounded-2xl bg-gradient-to-br from-brand-400 to-brand-700 text-white">
            <GraduationCap size={20} />
          </span>
          <span className="text-lg font-extrabold">Ustozpro</span>
          <span className="flex-1" />
          <select
            aria-label="Language"
            value={lang}
            onChange={(e) => setLanguage(e.target.value as Language)}
            className="rounded-full border border-line bg-surface px-3 py-1.5 text-sm font-semibold"
          >
            {LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {LANGUAGE_NAMES[l].flag} {LANGUAGE_NAMES[l].name}
              </option>
            ))}
          </select>
          <a href="/admin" className="hidden text-sm font-bold text-ink-soft sm:block">
            {T.nav.login}
          </a>
          <button
            type="button"
            onClick={toForm}
            className="pressable rounded-full bg-brand-600 px-4 py-2 text-sm font-bold text-white"
          >
            {T.nav.start}
          </button>
        </div>
      </header>

      {/* Hero */}
      <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-12 md:grid-cols-[1.2fr_1fr] md:py-20">
        <div className="flex flex-col gap-5">
          <span className="self-start rounded-full bg-brand-100 px-3 py-1 text-xs font-bold text-brand-700">
            {T.hero.badge}
          </span>
          <h1 className="text-4xl leading-tight font-extrabold md:text-5xl">{T.hero.title}</h1>
          <p className="text-lg text-ink-soft">{T.hero.text}</p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={toForm}
              className="pressable flex items-center gap-2 rounded-full bg-gradient-to-r from-brand-500 to-brand-700 px-6 py-3.5 font-extrabold text-white shadow-card"
            >
              {T.hero.cta} <ArrowRight size={18} />
            </button>
            <button
              type="button"
              onClick={() => pick(audience)}
              className="pressable rounded-full bg-surface px-6 py-3.5 font-bold shadow-card"
            >
              {T.hero.demo}
            </button>
          </div>
          <p className="text-sm text-ink-soft">✓ {T.hero.trial}</p>
        </div>
        <PhoneMock />
      </section>

      {/* Who is it for */}
      <section className="mx-auto max-w-6xl px-4 py-10">
        <h2 className="text-center text-3xl font-extrabold">{T.who.title}</h2>
        <p className="mt-2 text-center text-ink-soft">{T.who.sub}</p>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {AUDIENCES.map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => pick(a)}
              className={clsx(
                'pressable relative flex flex-col items-start gap-2 overflow-hidden rounded-3xl bg-gradient-to-br p-6 text-left text-white shadow-card',
                TONE[a],
                audience === a && 'ring-4 ring-brand-300',
              )}
            >
              <span className="absolute -right-3 -bottom-6 text-8xl opacity-25">
                {T.audiences[a].icon}
              </span>
              <span className="text-4xl">{T.audiences[a].icon}</span>
              <span className="text-xl font-extrabold">{T.audiences[a].title}</span>
              <span className="max-w-[85%] text-sm opacity-90">{T.audiences[a].text}</span>
              <span className="mt-2 rounded-full bg-white/20 px-3 py-1 text-xs font-bold">
                {T.who.pick} →
              </span>
            </button>
          ))}
        </div>

        <div ref={details} className="scroll-mt-24 pt-8">
          <div className="card p-6 md:p-8">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-4xl">{T.audiences[audience].icon}</span>
              <h3 className="text-2xl font-extrabold">{T.audiences[audience].title}</h3>
              <div className="ml-auto flex gap-1 rounded-full bg-line/50 p-1">
                {AUDIENCES.map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => setAudience(a)}
                    className={clsx(
                      'rounded-full px-3 py-1.5 text-sm font-bold',
                      audience === a ? 'bg-surface shadow' : 'text-ink-soft',
                    )}
                  >
                    {T.audiences[a].icon}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {T.audiences[audience].features.map((f) => (
                <div key={f.title} className="flex gap-3 rounded-2xl bg-bg p-4">
                  <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-surface text-2xl shadow-card">
                    {f.icon}
                  </span>
                  <div className="min-w-0">
                    <p className="font-extrabold">
                      {f.title}
                      {f.soon && (
                        <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-700 uppercase">
                          {T.soon}
                        </span>
                      )}
                    </p>
                    <p className="text-sm text-ink-soft">{f.text}</p>
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={toForm}
              className="pressable mt-6 flex items-center gap-2 rounded-full bg-brand-600 px-5 py-3 font-bold text-white"
            >
              {T.hero.cta} <ArrowRight size={18} />
            </button>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="mx-auto max-w-6xl px-4 py-10">
        <h2 className="text-center text-3xl font-extrabold">{T.how.title}</h2>
        <div className="mt-8 grid gap-4 md:grid-cols-4">
          {T.how.steps.map((s, i) => (
            <div key={s.title} className="card flex flex-col gap-2 p-5">
              <span className="flex items-center gap-2">
                <span className="grid size-8 place-items-center rounded-full bg-brand-600 text-sm font-extrabold text-white">
                  {i + 1}
                </span>
                <span className="text-2xl">{s.icon}</span>
              </span>
              <p className="font-extrabold">{s.title}</p>
              <p className="text-sm text-ink-soft">{s.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Languages */}
      <section className="mx-auto max-w-6xl px-4 py-10 text-center">
        <h2 className="text-3xl font-extrabold">{T.langs.title}</h2>
        <p className="mt-2 text-ink-soft">{T.langs.text}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {info.data?.catalog.target.map((l) => (
            <span
              key={l.code}
              className="rounded-full bg-surface px-4 py-2 text-sm font-bold shadow-card"
            >
              {l.name}
            </span>
          ))}
        </div>
      </section>

      {/* Pricing */}
      <section className="mx-auto max-w-6xl px-4 py-10">
        <h2 className="text-center text-3xl font-extrabold">{T.price.title}</h2>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {[
            {
              title: T.price.setup,
              text: T.price.setupText,
              amount: prices?.setup,
              unit: T.price.once,
              hot: false,
            },
            {
              title: T.price.platform,
              text: T.price.platformText,
              amount: prices?.platform,
              unit: T.price.month,
              hot: true,
            },
            {
              title: T.price.ai,
              text: T.price.aiText,
              amount: prices?.ai,
              unit: T.price.month,
              hot: false,
            },
          ].map((p) => (
            <div
              key={p.title}
              className={clsx('card flex flex-col gap-2 p-6', p.hot && 'ring-4 ring-brand-300')}
            >
              <p className="font-extrabold">{p.title}</p>
              <p className="text-4xl font-extrabold">
                ${p.amount ?? '…'}
                <span className="text-base font-semibold text-ink-soft"> {p.unit}</span>
              </p>
              <p className="text-sm text-ink-soft">{p.text}</p>
            </div>
          ))}
        </div>
        <p className="mt-4 text-center text-sm text-ink-soft">{T.price.note}</p>
      </section>

      {/* Signup */}
      <section ref={form} className="mx-auto max-w-2xl scroll-mt-20 px-4 py-12">
        {info.data && (
          <SignupForm
            key={lang}
            info={info.data}
            audience={audience}
            onAudience={setAudience}
            lang={lang}
          />
        )}
      </section>
      <footer className="py-8 text-center text-xs text-ink-soft">© Ustozpro</footer>
    </div>
  )
}

function PhoneMock() {
  const tiles = [
    ['📚', 'Courses', 'from-brand-500 to-brand-700'],
    ['🎮', 'Games', 'from-amber-400 to-orange-500'],
    ['🏃', 'Marathon', 'from-emerald-400 to-teal-600'],
    ['⚔️', 'Battle', 'from-rose-400 to-fuchsia-600'],
    ['🔤', 'Forms', 'from-sky-400 to-blue-600'],
    ['🏆', 'Top', 'from-violet-400 to-purple-600'],
  ]
  return (
    <div className="mx-auto w-64 rounded-[2.5rem] border-[10px] border-ink/85 bg-bg p-3 shadow-2xl">
      <div className="mb-3 rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 p-4 text-white">
        <p className="text-xs opacity-80">안녕하세요 👋</p>
        <p className="font-extrabold">Hangeul Academy</p>
        <div className="mt-2 h-2 rounded-full bg-white/30">
          <div className="h-2 w-2/3 rounded-full bg-white" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {tiles.map(([icon, name, tone]) => (
          <div
            key={name}
            className={clsx(
              'flex flex-col gap-1 rounded-2xl bg-gradient-to-br p-3 text-white',
              tone,
            )}
          >
            <span className="text-2xl">{icon}</span>
            <span className="text-xs font-bold">{name}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function SignupForm({
  info,
  audience,
  onAudience,
  lang,
}: {
  info: StartInfo
  audience: Audience
  onAudience(a: Audience): void
  lang: Language
}) {
  const T = START_TEXT[lang]
  const [form, setForm] = useState({
    name: '',
    school_name: '',
    contact: '',
    students: '',
    target_language: 'en',
    ui_languages: [lang === 'en' ? 'en' : lang, ...(lang === 'uz' ? ['ru'] : ['uz'])],
    telegram_id: '',
  })
  const [tg, setTg] = useState<TelegramUser | null>(null)
  const [state, setState] = useState<{ busy: boolean; error: string; done: boolean }>({
    busy: false,
    error: '',
    done: false,
  })
  const widget = useRef<HTMLDivElement>(null)

  // Production: the Telegram Login Widget proves who is signing up.
  useEffect(() => {
    if (info.dev_signup || !info.bot_username || !widget.current) return
    window.__ustozproSignup = (user) => setTg(user)
    const script = document.createElement('script')
    script.src = 'https://telegram.org/js/telegram-widget.js?22'
    script.async = true
    script.dataset.telegramLogin = info.bot_username
    script.dataset.size = 'large'
    script.dataset.radius = '16'
    script.dataset.onauth = '__ustozproSignup(user)'
    script.dataset.requestAccess = 'write'
    widget.current.replaceChildren(script)
  }, [info.dev_signup, info.bot_username])

  const toggleUi = (code: string) =>
    setForm({
      ...form,
      ui_languages: form.ui_languages.includes(code)
        ? form.ui_languages.filter((c) => c !== code)
        : [...form.ui_languages, code],
    })

  const submit = async () => {
    setState({ busy: true, error: '', done: false })
    try {
      const res = await post<{ access_token: string; school_id: number }>('/public/signup', {
        audience,
        name: form.name,
        school_name: form.school_name,
        contact: form.contact,
        students: form.students,
        target_language: form.target_language,
        ui_languages: form.ui_languages,
        telegram: tg,
        telegram_id: info.dev_signup && form.telegram_id ? Number(form.telegram_id) : null,
      })
      setState({ busy: false, error: '', done: true })
      try {
        localStorage.setItem('ustozpro.admin.token', res.access_token)
        localStorage.setItem('ustozpro.admin.school', String(res.school_id))
      } catch {
        /* private mode: the admin panel asks to sign in */
      }
      window.location.href = `/admin/s/${res.school_id}/setup`
    } catch (e) {
      const detail = e instanceof ApiError ? e.detail : ''
      const key =
        e instanceof ApiError && e.status === 409
          ? 'already'
          : detail in T.form.errors
            ? detail
            : 'generic'
      setState({ busy: false, error: T.form.errors[key], done: false })
    }
  }

  const ready =
    form.name.trim().length > 1 &&
    form.school_name.trim().length > 1 &&
    form.ui_languages.length > 0 &&
    (tg !== null || (info.dev_signup && Number(form.telegram_id) > 0))

  return (
    <div className="card flex flex-col gap-4 p-6 md:p-8">
      <div>
        <h2 className="text-2xl font-extrabold">{T.form.title}</h2>
        <p className="text-sm text-ink-soft">{T.form.sub}</p>
      </div>
      <p className="text-sm font-bold">{T.form.audience}</p>
      <div className="grid grid-cols-3 gap-2">
        {AUDIENCES.map((a) => (
          <button
            key={a}
            type="button"
            onClick={() => onAudience(a)}
            className={clsx(
              'flex flex-col items-center gap-1 rounded-2xl border-2 p-3 text-center text-xs font-bold',
              audience === a ? 'border-brand-500 bg-brand-50' : 'border-line',
            )}
          >
            <span className="text-2xl">{T.audiences[a].icon}</span>
            {T.audiences[a].title}
          </button>
        ))}
      </div>
      <input
        className={field}
        placeholder={T.form.name}
        value={form.name}
        onChange={(e) => setForm({ ...form, name: e.target.value })}
      />
      <input
        className={field}
        placeholder={T.form.school}
        value={form.school_name}
        onChange={(e) => setForm({ ...form, school_name: e.target.value })}
      />
      <div className="grid gap-3 md:grid-cols-2">
        <input
          className={field}
          placeholder={T.form.contact}
          value={form.contact}
          onChange={(e) => setForm({ ...form, contact: e.target.value })}
        />
        <select
          className={field}
          value={form.students}
          onChange={(e) => setForm({ ...form, students: e.target.value })}
        >
          <option value="">{T.form.students}</option>
          {info.audiences[audience].students.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>
      <label className="flex flex-col gap-1 text-sm font-bold">
        {T.form.target}
        <select
          className={field}
          value={form.target_language}
          onChange={(e) => setForm({ ...form, target_language: e.target.value })}
        >
          {info.catalog.target.map((l) => (
            <option key={l.code} value={l.code}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-col gap-2 text-sm font-bold">
        {T.form.ui}
        <div className="flex flex-wrap gap-2">
          {info.catalog.ui.map((l) => (
            <button
              key={l.code}
              type="button"
              onClick={() => toggleUi(l.code)}
              className={clsx(
                'flex items-center gap-1 rounded-full border-2 px-3 py-1.5 text-sm',
                form.ui_languages.includes(l.code)
                  ? 'border-brand-500 bg-brand-50 text-brand-700'
                  : 'border-line',
              )}
            >
              {form.ui_languages.includes(l.code) && <Check size={14} />}
              {l.name}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-2 rounded-2xl bg-bg p-4 text-sm">
        <p className="font-bold">{T.form.telegram}</p>
        {info.dev_signup ? (
          <input
            className={field}
            inputMode="numeric"
            placeholder={T.form.devId}
            value={form.telegram_id}
            onChange={(e) => setForm({ ...form, telegram_id: e.target.value.replace(/\D/g, '') })}
          />
        ) : tg ? (
          <p className="font-semibold text-emerald-700">
            ✓ {tg.first_name} {tg.username ? `@${tg.username}` : ''}
          </p>
        ) : (
          <div ref={widget} className="min-h-12" />
        )}
      </div>
      {state.error && (
        <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">{state.error}</p>
      )}
      {state.done && (
        <p className="rounded-2xl bg-emerald-50 p-3 text-sm text-emerald-700">{T.form.done}</p>
      )}
      <button
        type="button"
        disabled={!ready || state.busy}
        onClick={() => void submit()}
        className="pressable flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-brand-500 to-brand-700 py-4 font-extrabold text-white shadow-card disabled:opacity-50"
      >
        {T.form.submit} <ArrowRight size={18} />
      </button>
    </div>
  )
}
