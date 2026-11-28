import clsx from 'clsx'
import { Swords, Users, WifiOff } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useBattle } from '@/battle/context'
import {
  sourceName,
  type BattleState,
  type EndMessage,
  type Mode,
  type Source,
} from '@/battle/useBattle'
import { PageHeader } from '@/components/layout'
import { Button, Skeleton } from '@/components/ui'
import { confirmAction, haptic } from '@/lib/telegram'

const MODES: { mode: Mode; emoji: string }[] = [
  { mode: 'mixed', emoji: '⚡' },
  { mode: 'vocab', emoji: '📚' },
  { mode: 'grammar', emoji: '✍️' },
]
const BUILTIN: Record<string, string> = { a1: '🔤', enterprise: '📘' }

function load<T extends string>(key: string, allowed: readonly T[] | null, fallback: T): T {
  try {
    const value = localStorage.getItem(key) as T | null
    return value && (allowed === null || allowed.includes(value)) ? value : fallback
  } catch {
    return fallback
  }
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* storage unavailable */
  }
}

/** Ticks while `active`, so countdowns re-render. */
function useNow(active: boolean, every = 200) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const id = window.setInterval(() => setNow(Date.now()), every)
    return () => window.clearInterval(id)
  }, [active, every])
  return now
}

const COLORS = ['#7c4dff', '#ec4899', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444']
function Avatar({ name, bot, tick }: { name: string; bot?: boolean; tick?: boolean }) {
  const color = COLORS[[...name].reduce((s, c) => s + c.charCodeAt(0), 0) % COLORS.length]
  return (
    <span
      className="relative grid size-11 shrink-0 place-items-center rounded-full text-lg font-extrabold text-white"
      style={{ background: bot ? '#64748b' : color }}
    >
      {bot ? '🤖' : (name[0] ?? '?').toUpperCase()}
      {tick && (
        <span className="absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full bg-emerald-500 text-[11px] text-white ring-2 ring-white">
          ✓
        </span>
      )}
    </span>
  )
}

export function BattlePage() {
  const { t } = useTranslation()
  const b = useBattle()
  const [picked, setSource] = useState<Source>(() => load('battle_source', null, 'a1'))
  const name = (key: string) => sourceName(t, b.sources, key)
  const available = Object.keys(b.sources ?? { a1: 1 })
  const source = available.includes(picked) ? picked : (available[0] ?? 'a1')
  const [mode, setMode] = useState<Mode>(() =>
    load('battle_mode', ['mixed', 'vocab', 'grammar'] as const, 'mixed'),
  )
  const vocabOk = b.sources?.[source]?.vocab ?? true
  const effectiveMode: Mode = vocabOk ? mode : 'grammar'

  const find = () => {
    haptic('light')
    b.find(effectiveMode, source)
  }

  // Leaving the Battle page stops a search (and leaving mid-battle counts as leaving).
  // Only on unmount: the actions object changes every render, so read it from a ref.
  const latest = useRef(b)
  useEffect(() => {
    latest.current = b
  })
  useEffect(
    () => () => {
      const { view, cancel, leave } = latest.current
      if (view.name === 'searching') cancel()
      if (view.name === 'battle') leave()
    },
    [],
  )

  if (b.view.name === 'connecting') {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="⚔️ Battle" />
        <Skeleton className="h-72" />
      </div>
    )
  }

  if (b.view.name === 'offline') {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="⚔️ Battle" />
        <div className="card flex flex-col items-center gap-3 p-8 text-center">
          <WifiOff className="text-ink-soft" size={32} />
          <p className="font-bold">{t('battle.offline')}</p>
          <Button className="w-auto" onClick={b.reconnect}>
            {t('errors.retry')}
          </Button>
        </div>
      </div>
    )
  }

  if (b.view.name === 'battle' && b.battle) {
    return <BattleScreen state={b.battle} onAnswer={b.answer} onLeave={b.leave} />
  }

  if (b.view.name === 'end') {
    return (
      <EndScreen
        end={b.view.end}
        afk={b.config.afk}
        onAgain={find}
        onLobby={() => b.setView({ name: 'lobby' })}
      />
    )
  }

  if (b.view.name === 'searching') {
    return (
      <Searching
        view={b.view}
        online={b.online}
        label={sourceName(t, b.sources, b.view.source)}
        onCancel={b.cancel}
        onRobot={b.playRobot}
        onWait={b.keepWaiting}
      />
    )
  }

  // Lobby
  const matching = b.waiting
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="⚔️ Battle" />
      <div className="card relative overflow-hidden bg-gradient-to-br from-orange-500 to-rose-600 p-5 text-white">
        <span className="absolute -right-3 -bottom-5 text-8xl opacity-20">⚔️</span>
        <p className="text-xl font-extrabold">{t('battle.title')}</p>
        <p className="mt-1 max-w-[85%] text-sm opacity-90">
          {t('battle.subtitle', { questions: b.config.questions, time: b.config.time })}
        </p>
        <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-sm font-bold">
          <span className="size-2 rounded-full bg-emerald-300" />
          {t('battle.online', { count: b.online })}
        </p>
      </div>

      {b.invite && (
        <div className="card flex items-center gap-3 border-2 border-orange-300 p-4">
          <Avatar name={b.invite.name} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-extrabold">{t('battle.invite', { name: b.invite.name })}</p>
            <p className="text-xs text-ink-soft">
              {name(b.invite.source)} · {t(`battle.modes.${b.invite.mode}`)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => b.join(b.invite!.id)}
            className="pressable shrink-0 rounded-full bg-gradient-to-r from-brand-500 to-brand-600 px-4 py-2.5 text-sm font-bold text-white"
          >
            {t('battle.join')}
          </button>
        </div>
      )}

      <div className="card flex flex-col gap-3 p-4">
        <p className="text-sm font-extrabold">{t('battle.from')}</p>
        <div className="grid grid-cols-2 gap-2">
          {available.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setSource(s)
                save('battle_source', s)
              }}
              className={clsx(
                'pressable flex flex-col items-start gap-0.5 rounded-2xl border-2 p-3 text-left',
                source === s ? 'border-brand-500 bg-brand-50' : 'border-line bg-surface',
              )}
            >
              <span className="text-lg font-extrabold">
                {BUILTIN[s] ?? '🗂️'} {name(s)}
              </span>
              <span className="text-[11px] text-ink-soft">
                {s in BUILTIN
                  ? t(`battle.sourceText.${s}`)
                  : t('battle.wordsCount', { count: b.sources?.[s]?.words ?? 0 })}
              </span>
            </button>
          ))}
        </div>
        <p className="mt-1 text-sm font-extrabold">{t('battle.type')}</p>
        <div className="grid grid-cols-3 gap-2">
          {MODES.map(({ mode: m, emoji }) => {
            const disabled = !vocabOk && m !== 'grammar'
            return (
              <button
                key={m}
                type="button"
                disabled={disabled}
                onClick={() => {
                  setMode(m)
                  save('battle_mode', m)
                }}
                className={clsx(
                  'flex flex-col items-center gap-0.5 rounded-2xl border-2 py-2.5 text-sm font-extrabold',
                  disabled && 'opacity-40',
                  !disabled && 'pressable',
                  effectiveMode === m ? 'border-brand-500 bg-brand-50' : 'border-line bg-surface',
                )}
              >
                <span className="text-xl">{emoji}</span>
                {t(`battle.modes.${m}`)}
              </button>
            )
          })}
        </div>
      </div>

      <Button onClick={find} className="py-4 text-lg">
        <Swords size={22} /> {t('battle.find')}
      </Button>

      {matching.length > 0 && (
        <div className="card flex flex-col gap-2 p-4">
          <p className="flex items-center gap-2 text-sm font-extrabold">
            <Users size={16} /> {t('battle.waiting')}
          </p>
          {matching.map((w) => (
            <div key={w.id} className="flex items-center gap-3 py-1">
              <Avatar name={w.name} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-bold">{w.name}</p>
                <p className="text-xs text-ink-soft">
                  {name(w.source)} · {t(`battle.modes.${w.mode}`)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => b.join(w.id)}
                className="pressable shrink-0 rounded-full bg-brand-100 px-4 py-2 text-sm font-bold text-brand-700"
              >
                {t('battle.join')}
              </button>
            </div>
          ))}
        </div>
      )}
      <p className="px-2 text-center text-xs text-ink-soft">{t('battle.rules')}</p>
    </div>
  )
}

function Searching({
  view,
  online,
  label,
  onCancel,
  onRobot,
  onWait,
}: {
  view: {
    mode: Mode
    source: Source
    endsAt: number
    seconds: number
    alone: boolean
    noOpponent: boolean
  }
  online: number
  label: string
  onCancel(): void
  onRobot(): void
  onWait(): void
}) {
  const { t } = useTranslation()
  const now = useNow(!view.noOpponent)
  const left = Math.max(0, Math.ceil((view.endsAt - now) / 1000))
  const progress = view.seconds ? left / view.seconds : 0
  const others = Math.max(0, online - 1)

  if (view.noOpponent) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="⚔️ Battle" />
        <div className="card flex flex-col items-center gap-3 p-7 text-center">
          <span className="text-6xl">🤖</span>
          <p className="text-lg font-extrabold">{t('battle.noOpponent')}</p>
          <p className="text-sm text-ink-soft">{t('battle.robotQuestion')}</p>
          <div className="mt-2 flex w-full flex-col gap-2">
            <Button onClick={onRobot}>🤖 {t('battle.playRobot')}</Button>
            <Button variant="soft" onClick={onWait}>
              ⏳ {t('battle.keepWaiting')}
            </Button>
            <button
              type="button"
              onClick={onCancel}
              className="mt-1 text-sm font-semibold text-ink-soft underline"
            >
              {t('battle.cancel')}
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="⚔️ Battle" />
      <div className="card flex flex-col items-center gap-4 p-8 text-center">
        <span className="relative grid size-28 place-items-center">
          <svg width="112" height="112" className="absolute -rotate-90">
            <circle cx="56" cy="56" r="50" stroke="#fde3d4" strokeWidth="6" fill="none" />
            <circle
              cx="56"
              cy="56"
              r="50"
              stroke="#f97316"
              strokeWidth="6"
              fill="none"
              strokeLinecap="round"
              strokeDasharray={314.2}
              strokeDashoffset={314.2 * (1 - progress)}
            />
          </svg>
          <span className="grid size-20 place-items-center rounded-full bg-gradient-to-br from-orange-400 to-rose-500 text-4xl">
            ⚔️
          </span>
        </span>
        <p className="text-3xl font-extrabold tabular-nums">
          {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
        </p>
        <p className="text-lg font-extrabold">{t('battle.searching')}</p>
        <p className="text-sm text-ink-soft">
          {label} · {t(`battle.modes.${view.mode}`)}
        </p>
        <p className="rounded-full bg-brand-50 px-4 py-2 text-sm font-bold text-brand-700">
          {others > 0 ? t('battle.notified', { count: others }) : t('battle.nobody')}
        </p>
        <Button variant="soft" className="w-auto px-6" onClick={onCancel}>
          {t('battle.cancel')}
        </Button>
      </div>
    </div>
  )
}

function BattleScreen({
  state,
  onAnswer,
  onLeave,
}: {
  state: BattleState
  onAnswer(choice: number): void
  onLeave(): void
}) {
  const { t } = useTranslation()
  const now = useNow(true, 100)
  const q = state.question
  const r = state.reveal

  const leave = async () => {
    if (await confirmAction(t('battle.leaveConfirm'))) onLeave()
  }

  if (!q) {
    const left = Math.max(1, Math.ceil((state.countdownUntil - now) / 1000))
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title={`⚔️ ${state.sourceLabel}`} back={false} />
        <div className="card flex flex-col items-center gap-4 p-8 text-center">
          <div className="flex items-center gap-4">
            <Avatar name={state.you} />
            <span className="text-2xl font-extrabold text-orange-500">VS</span>
            <Avatar name={state.opponent.name} bot={state.opponent.bot} />
          </div>
          <p className="font-extrabold">
            {t('battle.vs', {
              name: state.opponent.bot ? `🤖 ${t('battle.robot')}` : state.opponent.name,
            })}
          </p>
          <p className="text-7xl font-extrabold text-brand-600 tabular-nums">{left}</p>
        </div>
      </div>
    )
  }

  const elapsed = (now - state.questionStarted) / 1000
  const left = r ? 0 : Math.max(0, Math.ceil(q.time - elapsed))
  const progress = r ? 0 : Math.max(0, 1 - elapsed / q.time)
  const prompt = t(`battle.prompts.${q.prompt}`)

  let status = ''
  if (r)
    status =
      r.you.choice === null
        ? t('battle.timeUp')
        : r.you.ok
          ? `✅ ${t('vocab.correct')}`
          : `❌ ${t('vocab.wrong')}`
  else if (state.myChoice !== null)
    status = state.oppAnswered ? t('battle.both') : t('battle.waitingOpp')
  else if (state.oppAnswered) status = t('battle.hurry')

  const oppName = state.opponent.bot ? t('battle.robot') : state.opponent.name

  return (
    <div className="flex flex-col gap-3">
      <div className="card flex items-center justify-between gap-2 p-3">
        <div className="flex min-w-0 items-center gap-2">
          <Avatar name={state.you} tick={state.myChoice !== null && !r} />
          <div>
            <p className="text-xs font-bold text-ink-soft">{t('battle.you')}</p>
            <p className="text-xl font-extrabold text-brand-600 tabular-nums">{state.myScore}</p>
          </div>
        </div>
        <div className="relative grid size-14 shrink-0 place-items-center">
          <svg width="56" height="56" className="-rotate-90">
            <circle cx="28" cy="28" r="24" stroke="#ece6fb" strokeWidth="5" fill="none" />
            <circle
              cx="28"
              cy="28"
              r="24"
              stroke={left <= 5 ? '#f43f5e' : '#7c4dff'}
              strokeWidth="5"
              fill="none"
              strokeLinecap="round"
              strokeDasharray={150.8}
              strokeDashoffset={150.8 * (1 - progress)}
            />
          </svg>
          <span className="absolute text-lg font-extrabold tabular-nums">{left}</span>
        </div>
        <div className="flex min-w-0 items-center justify-end gap-2 text-right">
          <div className="min-w-0">
            <p className="truncate text-xs font-bold text-ink-soft">{oppName}</p>
            <p className="text-xl font-extrabold text-rose-500 tabular-nums">{state.oppScore}</p>
          </div>
          <Avatar
            name={state.opponent.name}
            bot={state.opponent.bot}
            tick={state.oppAnswered && !r}
          />
        </div>
      </div>

      <div className="flex items-center justify-between px-1 text-xs font-bold text-ink-soft">
        <span>{t('battle.question', { n: q.n, total: q.total })}</span>
        <span
          className={clsx(
            'rounded-full px-2.5 py-0.5',
            q.kind === 'vocab' ? 'bg-sky-100 text-sky-700' : 'bg-amber-100 text-amber-700',
          )}
        >
          {q.kind === 'vocab' ? '📚 Vocab' : '✍️ Grammar'}
        </span>
      </div>

      <div className="card flex min-h-32 flex-col items-center justify-center gap-2 p-5 text-center">
        <p className="text-xs font-bold text-ink-soft">{prompt}</p>
        <p className="text-2xl leading-snug font-extrabold break-words">{q.text}</p>
      </div>

      <div className="grid grid-cols-1 gap-2.5">
        {q.options.map((option, i) => {
          const picked = state.myChoice === i
          const oppHere = r && r.opponent.choice === i
          return (
            <button
              key={i}
              type="button"
              disabled={state.myChoice !== null || Boolean(r)}
              onClick={() => {
                haptic('light')
                onAnswer(i)
              }}
              className={clsx(
                'flex min-h-14 items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left font-semibold transition-colors',
                !r && !picked && 'pressable border-line bg-surface',
                !r && picked && 'border-brand-500 bg-brand-50',
                r && i === r.answer && 'border-emerald-400 bg-emerald-50 text-emerald-900',
                r &&
                  i !== r.answer &&
                  i === r.you.choice &&
                  'border-rose-300 bg-rose-50 text-rose-900',
                r && i !== r.answer && i !== r.you.choice && 'border-line bg-surface opacity-50',
              )}
            >
              <span className="w-5 font-extrabold text-ink-soft">{'ABCD'[i]}</span>
              <span className="flex-1">{option}</span>
              {oppHere && (
                <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-extrabold text-rose-600">
                  {state.opponent.bot ? '🤖' : (state.opponent.name[0] ?? '?').toUpperCase()}
                </span>
              )}
            </button>
          )
        })}
      </div>

      <p className="min-h-6 text-center font-bold">{status}</p>
      <button
        type="button"
        onClick={() => void leave()}
        className="mx-auto text-sm font-semibold text-ink-soft underline"
      >
        {t('battle.leave')}
      </button>
    </div>
  )
}

function EndScreen({
  end,
  afk,
  onAgain,
  onLobby,
}: {
  end: EndMessage
  afk: number
  onAgain(): void
  onLobby(): void
}) {
  const { t } = useTranslation()
  useEffect(() => {
    haptic(end.result === 'win' ? 'success' : end.result === 'lose' ? 'error' : 'light')
  }, [end])
  const head =
    end.result === 'win'
      ? { emoji: '🏆', text: t('battle.win'), color: 'text-emerald-600' }
      : end.result === 'lose'
        ? { emoji: '😔', text: t('battle.lose'), color: 'text-rose-600' }
        : { emoji: '🤝', text: t('battle.draw'), color: 'text-brand-600' }
  const why = t(`battle.reasons.${end.reason}.${end.result}`, { afk, defaultValue: '' })
  const missed = end.review.filter((x) => !x.ok)
  const oppName = end.opponent.bot ? `🤖 ${t('battle.robot')}` : end.opponent.name

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="⚔️ Battle" back={false} />
      <div className="card flex flex-col items-center gap-1 p-6 text-center">
        <span className="text-6xl">{head.emoji}</span>
        <p className={clsx('text-3xl font-extrabold', head.color)}>{head.text}</p>
        {why && <p className="text-sm text-ink-soft">{why}</p>}
        <div className="mt-4 grid w-full grid-cols-2 gap-2">
          {[
            {
              name: t('battle.you'),
              s: end.you,
              win: end.result === 'win',
              color: 'text-brand-600',
            },
            { name: oppName, s: end.opponent, win: end.result === 'lose', color: 'text-rose-500' },
          ].map((p) => (
            <div
              key={p.name}
              className={clsx(
                'rounded-2xl border-2 p-3',
                p.win ? 'border-amber-300 bg-amber-50' : 'border-line',
              )}
            >
              <p className="truncate text-xs font-bold text-ink-soft">{p.name}</p>
              <p className={clsx('text-2xl font-extrabold', p.color)}>{p.s.score}</p>
              <p className="text-[11px] text-ink-soft">
                {t('battle.correctTime', { correct: p.s.correct, time: p.s.time })}
              </p>
            </div>
          ))}
        </div>
      </div>
      <Button onClick={onAgain}>⚔️ {t('battle.again')}</Button>
      <Button variant="soft" onClick={onLobby}>
        {t('battle.lobby')}
      </Button>
      {missed.length > 0 && (
        <div className="card flex flex-col gap-2 p-5">
          <p className="font-extrabold">📖 {t('battle.review')}</p>
          <ul className="flex flex-col divide-y divide-line">
            {missed.map((x, i) => (
              <li key={i} className="py-2 text-sm">
                <p className="font-semibold">{x.text}</p>
                <p className="text-ink-soft">
                  ✅ <b className="text-emerald-700">{x.answer}</b>
                  {x.yours ? ` · ${t('battle.yours')}: ${x.yours}` : ` · ${t('battle.noAnswer')}`}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
