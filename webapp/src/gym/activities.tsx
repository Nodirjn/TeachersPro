/* eslint-disable @typescript-eslint/no-explicit-any */
import clsx from 'clsx'
import { Minus, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui'

import type { Level } from './api'
import { useCountdown } from './helpers'
import { Choice, Hint, Pills, Reorder, Step, TextBox, TimerPill } from './ui'

export interface ActivityProps {
  set: any
  level: Level
  initial?: any
  busy: boolean
  onSubmit(answers: Record<string, unknown>): void
}

const STARTERS = {
  explanation: [
    'This happens because',
    'The main reason is that',
    'This means that',
    'As a result',
  ],
  example: ['For example,', 'For instance,', 'When I', 'In my school,'],
  link: ['Therefore,', 'This is why', 'For this reason,'],
  justify: ['I chose this because', 'This is the strongest because', 'The most important point is'],
}

/** Sentence starters at beginner level, a few at intermediate, none in Challenge mode. */
function starters(level: Level, kind: keyof typeof STARTERS) {
  if (level === 'advanced') return undefined
  return level === 'beginner' ? STARTERS[kind] : STARTERS[kind].slice(0, 2)
}

function SubmitBar({
  busy,
  disabled,
  onClick,
}: {
  busy: boolean
  disabled?: boolean
  onClick(): void
}) {
  const { t } = useTranslation()
  return (
    <Button onClick={onClick} disabled={busy || disabled} className="mt-1">
      {busy ? t('gym.checking') : t('gym.submit')}
    </Button>
  )
}

const filled = (s: unknown) => typeof s === 'string' && s.trim().length > 0

// --- 1. The Why Ladder -------------------------------------------------------------------

const OPINIONS = ['strongly_agree', 'agree', 'disagree', 'strongly_disagree'] as const
const OPINION_TEXT: Record<(typeof OPINIONS)[number], string> = {
  strongly_agree: 'I strongly agree that',
  agree: 'I agree that',
  disagree: 'I disagree that',
  strongly_disagree: 'I strongly disagree that',
}

export function WhyLadder({ set, level, initial, busy, onSubmit }: ActivityProps) {
  const { t } = useTranslation()
  const [a, setA] = useState<any>(() => ({
    opinion: null,
    reason: '',
    explanation: '',
    example_category: null,
    example: '',
    final: '',
    reflection: {},
    ...initial,
  }))
  const [step, setStep] = useState(initial ? 5 : 0)
  const set_ = (k: string, v: unknown) => setA((x: any) => ({ ...x, [k]: v }))

  const combined = useMemo(() => {
    if (!a.opinion) return ''
    const statement = String(set.statement).replace(/\.$/, '')
    const lower = statement.charAt(0).toLowerCase() + statement.slice(1)
    const sentence = (s: string) => {
      const x = s.trim()
      if (!x) return ''
      return (x.charAt(0).toUpperCase() + x.slice(1)).replace(/([^.!?])$/, '$1.')
    }
    return [
      `${OPINION_TEXT[a.opinion as keyof typeof OPINION_TEXT]} ${lower}.`,
      sentence(`The main reason is that ${a.reason.trim().replace(/^because\s+/i, '')}`),
      sentence(a.explanation),
      sentence(a.example),
    ]
      .filter(Boolean)
      .join(' ')
  }, [a.opinion, a.reason, a.explanation, a.example, set.statement])

  const goTo = (n: number) => {
    if (n === 4 && !filled(a.final)) set_('final', combined)
    setStep(n)
  }

  const steps = [
    { title: t('gym.why.opinion'), ok: Boolean(a.opinion) },
    { title: t('gym.why.reason'), ok: filled(a.reason) },
    { title: t('gym.why.explanation'), ok: filled(a.explanation) },
    { title: t('gym.why.example'), ok: filled(a.example) },
    { title: t('gym.why.final'), ok: filled(a.final) },
    { title: t('gym.why.reflection'), ok: true },
  ]

  return (
    <div className="flex flex-col gap-3">
      <div className="card bg-gradient-to-br from-brand-50 to-white p-4 text-center">
        <p className="text-[11px] font-extrabold tracking-wide text-brand-600 uppercase">
          {t('gym.statement')}
        </p>
        <p className="mt-1 text-lg leading-snug font-extrabold">“{set.statement}”</p>
      </div>
      <div className="flex gap-1">
        {steps.map((s, i) => (
          <button
            key={i}
            type="button"
            aria-label={s.title}
            onClick={() => (i <= step || steps.slice(0, i).every((x) => x.ok)) && goTo(i)}
            className={clsx(
              'h-2 flex-1 rounded-full',
              i < step ? 'bg-brand-500' : i === step ? 'bg-brand-300' : 'bg-brand-100',
            )}
          />
        ))}
      </div>

      {step === 0 && (
        <Step n={1} title={t('gym.why.opinionQ')} hint={t('gym.why.opinionHint')}>
          <div className="grid grid-cols-2 gap-2">
            {OPINIONS.map((o) => (
              <Choice key={o} selected={a.opinion === o} onClick={() => set_('opinion', o)}>
                {t(`gym.opinions.${o}`)}
              </Choice>
            ))}
          </div>
        </Step>
      )}
      {step === 1 && (
        <Step n={2} title={t('gym.why.reasonQ')} hint={t('gym.notesOk')}>
          <TextBox
            value={a.reason}
            onChange={(v) => set_('reason', v)}
            rows={2}
            placeholder={t('gym.why.reasonPh')}
          />
        </Step>
      )}
      {step === 2 && (
        <Step n={3} title={t('gym.why.explanationQ')} hint={t('gym.why.explanationHint')}>
          <p className="rounded-2xl bg-brand-50 px-3 py-2 text-sm">
            <b>{t('gym.why.yourReason')}:</b> {a.reason}
          </p>
          <TextBox
            value={a.explanation}
            onChange={(v) => set_('explanation', v)}
            starters={starters(level, 'explanation')}
          />
        </Step>
      )}
      {step === 3 && (
        <Step n={4} title={t('gym.why.exampleQ')} hint={t('gym.why.exampleHint')}>
          <Pills
            options={set.categories as string[]}
            value={a.example_category}
            onChange={(v) => set_('example_category', v)}
            label={(v) => t(`gym.categories.${v}`)}
          />
          <TextBox
            value={a.example}
            onChange={(v) => set_('example', v)}
            starters={starters(level, 'example')}
          />
        </Step>
      )}
      {step === 4 && (
        <Step n={5} title={t('gym.why.finalQ')} hint={t('gym.why.finalHint')}>
          <TextBox value={a.final} onChange={(v) => set_('final', v)} rows={7} />
          <button
            type="button"
            onClick={() => set_('final', combined)}
            className="self-start text-xs font-bold text-brand-600 underline"
          >
            {t('gym.why.rebuild')}
          </button>
        </Step>
      )}
      {step === 5 && (
        <Step n={6} title={t('gym.why.reflectionQ')} hint={t('gym.why.reflectionHint')}>
          {(['relevant', 'develops', 'supports'] as const).map((k) => (
            <div
              key={k}
              className="flex items-center justify-between gap-3 rounded-2xl bg-surface p-2"
            >
              <span className="text-sm font-semibold">{t(`gym.why.reflect.${k}`)}</span>
              <Pills
                options={['yes', 'not_sure'] as const}
                value={a.reflection?.[k]}
                onChange={(v) => set_('reflection', { ...a.reflection, [k]: v })}
                label={(v) => t(`gym.why.${v}`)}
              />
            </div>
          ))}
          {Object.values(a.reflection ?? {}).includes('not_sure') && (
            <Hint>{t('gym.why.goBack')}</Hint>
          )}
        </Step>
      )}

      <div className="grid grid-cols-[1fr_2fr] gap-2">
        <Button variant="soft" disabled={step === 0} onClick={() => goTo(step - 1)}>
          {t('gym.back')}
        </Button>
        {step < 5 ? (
          <Button disabled={!steps[step].ok} onClick={() => goTo(step + 1)}>
            {t('gym.next')}
          </Button>
        ) : (
          <SubmitBar busy={busy} onClick={() => onSubmit(a)} />
        )}
      </div>
    </div>
  )
}

// --- 2. Argument Builder (PEEL) -----------------------------------------------------------

const PEEL = ['point', 'explanation', 'example', 'link'] as const

function TapOrder({
  sentences,
  order,
  onChange,
  showLabels,
}: {
  sentences: { key: string; text: string }[]
  order: string[]
  onChange(o: string[]): void
  showLabels: boolean
}) {
  const { t } = useTranslation()
  const byKey = Object.fromEntries(sentences.map((s) => [s.key, s.text]))
  const left = sentences.filter((s) => !order.includes(s.key))
  return (
    <div className="flex flex-col gap-2">
      <ol className="flex flex-col gap-1.5">
        {PEEL.map((slot, i) => (
          <li
            key={slot}
            className={clsx(
              'flex min-h-12 items-start gap-2 rounded-2xl border-2 border-dashed px-3 py-2 text-sm',
              order[i] ? 'border-brand-300 bg-brand-50' : 'border-line',
            )}
          >
            <span className="mt-0.5 w-20 shrink-0 text-[11px] font-extrabold text-brand-600 uppercase">
              {i + 1}. {showLabels ? t(`gym.peel.${slot}`) : ''}
            </span>
            {order[i] ? (
              <button
                type="button"
                onClick={() => onChange(order.filter((_, k) => k !== i))}
                className="flex-1 text-left leading-snug"
              >
                {byKey[order[i]]} <span className="text-ink-soft">✕</span>
              </button>
            ) : (
              <span className="text-ink-soft">{t('gym.peel.tapBelow')}</span>
            )}
          </li>
        ))}
      </ol>
      {left.map((s) => (
        <button
          key={s.key}
          type="button"
          onClick={() => onChange([...order, s.key])}
          className="pressable rounded-2xl border-2 border-line bg-surface px-3 py-2.5 text-left text-sm leading-snug"
        >
          {s.text}
        </button>
      ))}
    </div>
  )
}

export function ArgumentBuilder({ set, level, initial, busy, onSubmit }: ActivityProps) {
  const { t } = useTranslation()
  const tasks = set.tasks as { statement: string; sentences: { key: string; text: string }[] }[]
  const [orders, setOrders] = useState<string[][]>(() => initial?.orders ?? tasks.map(() => []))
  const [own, setOwn] = useState<Record<string, string>>(() => ({
    point: '',
    explanation: '',
    example: '',
    link: '',
    ...initial?.own,
  }))
  const ordered = orders.every((o) => o.length === 4)
  return (
    <div className="flex flex-col gap-3">
      {level !== 'advanced' && <Hint>{t('gym.peel.intro')}</Hint>}
      {tasks.map((task, i) => (
        <Step key={i} n={i + 1} title={`“${task.statement}”`} hint={t('gym.peel.orderHint')}>
          <TapOrder
            sentences={task.sentences}
            order={orders[i] ?? []}
            onChange={(o) => setOrders((all) => all.map((x, k) => (k === i ? o : x)))}
            showLabels={level !== 'advanced'}
          />
        </Step>
      ))}
      <Step
        n={tasks.length + 1}
        title={`${t('gym.peel.own')}: “${set.own.statement}”`}
        hint={t('gym.notesOk')}
      >
        {PEEL.map((k) => (
          <TextBox
            key={k}
            label={t(`gym.peel.${k}`)}
            value={own[k]}
            onChange={(v) => setOwn((x) => ({ ...x, [k]: v }))}
            rows={2}
            starters={
              k === 'explanation'
                ? starters(level, 'explanation')
                : k === 'example'
                  ? starters(level, 'example')
                  : k === 'link'
                    ? starters(level, 'link')
                    : undefined
            }
          />
        ))}
      </Step>
      <SubmitBar busy={busy} disabled={!ordered} onClick={() => onSubmit({ orders, own })} />
    </div>
  )
}

// --- 3. Example Hunter ---------------------------------------------------------------------

export function ExampleHunter({ set, level, initial, busy, onSubmit }: ActivityProps) {
  const { t } = useTranslation()
  const options = set.options as string[]
  const [a, setA] = useState<any>(() => ({
    best: null,
    why: '',
    marks: {},
    category: null,
    own: '',
    ...initial,
  }))
  const set_ = (k: string, v: unknown) => setA((x: any) => ({ ...x, [k]: v }))
  const others = options.map((_, i) => i).filter((i) => i !== a.best)
  const marked = a.best !== null && others.every((i) => a.marks?.[i])
  return (
    <div className="flex flex-col gap-3">
      <div className="card bg-gradient-to-br from-brand-50 to-white p-4 text-center">
        <p className="text-[11px] font-extrabold text-brand-600 uppercase">{t('gym.statement')}</p>
        <p className="mt-1 text-lg leading-snug font-extrabold">“{set.statement}”</p>
      </div>
      <Step n={1} title={t('gym.hunter.best')}>
        {options.map((o, i) => (
          <Choice key={i} selected={a.best === i} onClick={() => set_('best', i)}>
            {o}
          </Choice>
        ))}
      </Step>
      <Step
        n={2}
        title={t('gym.hunter.why')}
        hint={level === 'beginner' ? t('gym.hunter.whyHint') : undefined}
      >
        <TextBox
          value={a.why}
          onChange={(v) => set_('why', v)}
          starters={starters(level, 'explanation')}
          rows={2}
        />
      </Step>
      {a.best !== null && (
        <Step n={3} title={t('gym.hunter.others')} hint={t('gym.hunter.othersHint')}>
          {others.map((i) => (
            <div key={i} className="flex flex-col gap-1.5 rounded-2xl bg-surface p-2">
              <p className="text-sm">{options[i]}</p>
              <Pills
                options={['weak', 'unrelated'] as const}
                value={a.marks?.[i]}
                onChange={(v) => set_('marks', { ...a.marks, [i]: v })}
                label={(v) => t(`gym.hunter.${v}`)}
              />
            </div>
          ))}
        </Step>
      )}
      <Step n={4} title={t('gym.hunter.own')} hint={t('gym.hunter.ownHint')}>
        <Pills
          options={set.categories as string[]}
          value={a.category}
          onChange={(v) => set_('category', v)}
          label={(v) => t(`gym.categories.${v}`)}
        />
        <TextBox
          value={a.own}
          onChange={(v) => set_('own', v)}
          starters={starters(level, 'example')}
        />
      </Step>
      <SubmitBar busy={busy} disabled={!marked} onClick={() => onSubmit(a)} />
    </div>
  )
}

// --- 4. Think of Three Reasons ----------------------------------------------------------------

export function ThreeReasons({ set, level, initial, busy, onSubmit }: ActivityProps) {
  const { t } = useTranslation()
  const [reasons, setReasons] = useState<string[]>(() => initial?.reasons ?? ['', '', ''])
  const [phase, setPhase] = useState<'ideas' | 'develop'>(initial ? 'develop' : 'ideas')
  const [strongest, setStrongest] = useState<number | null>(initial?.strongest ?? null)
  const [develop, setDevelop] = useState<string>(initial?.develop ?? '')
  const seconds = Number(set.seconds) || 0
  const left = useCountdown(seconds, phase === 'ideas' && seconds > 0 && !initial)
  // When the timer runs out the ideas are locked and the student moves on.
  const timeUp = seconds > 0 && left === 0 && !initial
  const showIdeas = phase === 'ideas' && !timeUp
  const count = reasons.filter(filled).length

  return (
    <div className="flex flex-col gap-3">
      <div className="card bg-gradient-to-br from-brand-50 to-white p-4 text-center">
        <p className="text-[11px] font-extrabold text-brand-600 uppercase">{t('gym.statement')}</p>
        <p className="mt-1 text-lg leading-snug font-extrabold">“{set.statement}”</p>
      </div>
      {showIdeas ? (
        <Step
          n={1}
          title={t('gym.three.title')}
          hint={
            seconds ? t('gym.three.timed', { min: Math.round(seconds / 60) }) : t('gym.notesOk')
          }
        >
          {seconds > 0 && <TimerPill left={left} />}
          {level !== 'advanced' && (
            <Hint>
              {t('gym.three.angles')}:{' '}
              {(set.dimensions as string[]).map((d) => t(`gym.angles.${d}`)).join(' · ')}
            </Hint>
          )}
          {reasons.map((r, i) => (
            <TextBox
              key={i}
              label={`${t('gym.three.reason')} ${i + 1}`}
              value={r}
              onChange={(v) => setReasons((x) => x.map((y, k) => (k === i ? v : y)))}
              rows={2}
            />
          ))}
          <Button disabled={count < 3} onClick={() => setPhase('develop')}>
            {t('gym.next')}
          </Button>
        </Step>
      ) : (
        <>
          {timeUp && <Hint>{t('gym.three.timeUp')}</Hint>}
          <Step n={2} title={t('gym.three.strongest')}>
            {reasons.map((r, i) =>
              filled(r) ? (
                <Choice key={i} selected={strongest === i} onClick={() => setStrongest(i)}>
                  {i + 1}. {r}
                </Choice>
              ) : null,
            )}
          </Step>
          <Step n={3} title={t('gym.three.develop')} hint={t('gym.three.developHint')}>
            <TextBox
              value={develop}
              onChange={setDevelop}
              rows={5}
              starters={starters(level, 'explanation')}
            />
          </Step>
          <div className="grid grid-cols-[1fr_2fr] gap-2">
            <Button variant="soft" disabled={timeUp} onClick={() => setPhase('ideas')}>
              {t('gym.back')}
            </Button>
            <SubmitBar
              busy={busy}
              disabled={strongest === null}
              onClick={() => onSubmit({ reasons, strongest, develop })}
            />
          </div>
        </>
      )}
    </div>
  )
}

// --- 5. Reason Ranking ----------------------------------------------------------------------

export function ReasonRanking({ set, level, initial, busy, onSubmit }: ActivityProps) {
  const { t } = useTranslation()
  const reasons = set.reasons as { id: number; text: string }[]
  const [order, setOrder] = useState(() => {
    if (initial?.order) {
      const byId = new Map(reasons.map((r) => [r.id, r]))
      return (initial.order as number[]).map((id) => byId.get(id)!).filter(Boolean)
    }
    return reasons
  })
  const [justification, setJustification] = useState<string>(initial?.justification ?? '')
  return (
    <div className="flex flex-col gap-3">
      <div className="card bg-gradient-to-br from-brand-50 to-white p-4 text-center">
        <p className="text-[11px] font-extrabold text-brand-600 uppercase">{t('gym.statement')}</p>
        <p className="mt-1 text-lg leading-snug font-extrabold">“{set.statement}”</p>
      </div>
      <Step n={1} title={t('gym.rank.title')} hint={t('gym.rank.hint')}>
        <p className="text-xs font-bold text-emerald-700">▲ {t('gym.rank.strongest')}</p>
        <Reorder items={order} onChange={setOrder} keyOf={(r) => r.id} render={(r) => r.text} />
        <p className="text-xs font-bold text-rose-600">▼ {t('gym.rank.weakest')}</p>
        {level === 'beginner' && <Hint>{t('gym.rank.criteria')}</Hint>}
      </Step>
      <Step n={2} title={t('gym.rank.why')}>
        <p className="rounded-2xl bg-brand-50 px-3 py-2 text-sm">1. {order[0]?.text}</p>
        <TextBox
          value={justification}
          onChange={setJustification}
          starters={starters(level, 'justify')}
        />
      </Step>
      <SubmitBar
        busy={busy}
        onClick={() => onSubmit({ order: order.map((r) => r.id), justification })}
      />
    </div>
  )
}

// --- 6. Find the Missing Link -------------------------------------------------------------------

export function MissingLink({ set, level, initial, busy, onSubmit }: ActivityProps) {
  const { t } = useTranslation()
  const items = set.items as {
    claim: string
    reason: string
    question: string
    options: string[] | null
  }[]
  const mode = set.mode as 'choose' | 'choose_explain' | 'write'
  const [answers, setAnswers] = useState<{ choice?: number; text?: string }[]>(
    () => initial?.items ?? items.map(() => ({})),
  )
  const update = (i: number, patch: object) =>
    setAnswers((all) => all.map((x, k) => (k === i ? { ...x, ...patch } : x)))
  const ready = answers.every((a) => (mode === 'write' ? filled(a.text) : a.choice !== undefined))
  return (
    <div className="flex flex-col gap-3">
      {items.map((it, i) => (
        <Step key={i} n={i + 1} title={it.question}>
          <div className="flex flex-col gap-1 rounded-2xl bg-brand-50 p-3 text-sm">
            <p>
              <b className="text-brand-700">{t('gym.link.claim')}:</b> {it.claim}
            </p>
            <p className="text-center text-brand-400">⬆ ❓ ⬆</p>
            <p>
              <b className="text-brand-700">{t('gym.link.reason')}:</b> {it.reason}
            </p>
          </div>
          {it.options?.map((o, k) => (
            <Choice
              key={k}
              selected={answers[i]?.choice === k}
              onClick={() => update(i, { choice: k })}
            >
              {o}
            </Choice>
          ))}
          {mode !== 'choose' && (
            <TextBox
              label={mode === 'choose_explain' ? t('gym.link.ownWords') : undefined}
              value={answers[i]?.text ?? ''}
              onChange={(v) => update(i, { text: v })}
              rows={2}
              starters={level === 'advanced' ? undefined : starters(level, 'explanation')}
            />
          )}
        </Step>
      ))}
      <SubmitBar busy={busy} disabled={!ready} onClick={() => onSubmit({ items: answers })} />
    </div>
  )
}

// --- 7. One Topic, Five Perspectives ---------------------------------------------------------

export function FivePerspectives({ set, level, initial, busy, onSubmit }: ActivityProps) {
  const { t } = useTranslation()
  const names = set.perspectives as string[]
  const [p, setP] = useState<Record<string, Record<string, string>>>(
    () =>
      initial?.perspectives ??
      Object.fromEntries(
        names.map((n) => [n, { advantage: '', disadvantage: '', explanation: '' }]),
      ),
  )
  const [important, setImportant] = useState<string | null>(initial?.important ?? null)
  const [justification, setJustification] = useState<string>(initial?.justification ?? '')
  const update = (n: string, k: string, v: string) =>
    setP((x) => ({ ...x, [n]: { ...x[n], [k]: v } }))
  const complete = names.filter((n) => filled(p[n]?.advantage) && filled(p[n]?.disadvantage)).length
  return (
    <div className="flex flex-col gap-3">
      <div className="card bg-gradient-to-br from-brand-50 to-white p-4 text-center">
        <p className="text-[11px] font-extrabold text-brand-600 uppercase">{t('gym.statement')}</p>
        <p className="mt-1 text-lg leading-snug font-extrabold">“{set.statement}”</p>
        <p className="mt-2 text-xs font-bold text-ink-soft">
          {t('gym.five.done', { done: complete, total: names.length })}
        </p>
      </div>
      {names.map((n, i) => (
        <Step
          key={n}
          n={i + 1}
          title={t(`gym.five.${n}`)}
          hint={i === 0 ? t('gym.notesOk') : undefined}
        >
          <TextBox
            label={`👍 ${t('gym.five.advantage')}`}
            value={p[n]?.advantage ?? ''}
            onChange={(v) => update(n, 'advantage', v)}
            rows={2}
          />
          <TextBox
            label={`👎 ${t('gym.five.disadvantage')}`}
            value={p[n]?.disadvantage ?? ''}
            onChange={(v) => update(n, 'disadvantage', v)}
            rows={2}
          />
          {level !== 'beginner' && (
            <TextBox
              label={t('gym.five.explain')}
              value={p[n]?.explanation ?? ''}
              onChange={(v) => update(n, 'explanation', v)}
              rows={2}
            />
          )}
        </Step>
      ))}
      <Step n={6} title={t('gym.five.important')}>
        <Pills
          options={names}
          value={important}
          onChange={setImportant}
          label={(v) => t(`gym.five.${v}`)}
        />
        <TextBox
          value={justification}
          onChange={setJustification}
          starters={starters(level, 'justify')}
        />
      </Step>
      <SubmitBar
        busy={busy}
        disabled={complete < names.length || !important}
        onClick={() => onSubmit({ perspectives: p, important, justification })}
      />
    </div>
  )
}

// --- 8. Argument Auction -------------------------------------------------------------------------

export function ArgumentAuction({ set, level, initial, busy, onSubmit }: ActivityProps) {
  const { t } = useTranslation()
  const cards = set.cards as { id: number; text: string }[]
  const total = Number(set.coins) || 100
  const [bids, setBids] = useState<Record<number, number>>(() => initial?.bids ?? {})
  const [reflection, setReflection] = useState<string>(initial?.reflection ?? '')
  const spent = Object.values(bids).reduce((s, v) => s + (Number(v) || 0), 0)
  const balance = total - spent
  const step = 10
  const bid = (id: number, delta: number) =>
    setBids((b) => {
      const now = b[id] ?? 0
      const next = Math.max(0, Math.min(now + delta, now + balance))
      return { ...b, [id]: next }
    })
  const portfolio = cards.filter((c) => (bids[c.id] ?? 0) > 0)
  return (
    <div className="flex flex-col gap-3">
      <div className="card sticky top-2 z-10 flex items-center justify-between gap-3 bg-gradient-to-r from-amber-400 to-orange-500 p-4 text-white">
        <div className="min-w-0">
          <p className="text-[11px] font-extrabold uppercase opacity-90">{t('gym.statement')}</p>
          <p className="truncate text-sm font-extrabold">“{set.statement}”</p>
        </div>
        <span className="shrink-0 rounded-full bg-white/25 px-3 py-1.5 text-lg font-extrabold tabular-nums">
          🪙 {balance}
        </span>
      </div>
      <Hint>{level === 'beginner' ? t('gym.auction.hintBeginner') : t('gym.auction.hint')}</Hint>
      {cards.map((c) => (
        <div key={c.id} className="card flex flex-col gap-2 p-4">
          <p className="text-sm leading-snug">{c.text}</p>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              aria-label="Less"
              onClick={() => bid(c.id, -step)}
              disabled={!bids[c.id]}
              className="pressable grid size-9 place-items-center rounded-full bg-brand-50 text-brand-700 disabled:opacity-30"
            >
              <Minus size={18} />
            </button>
            <span className="w-16 text-center font-extrabold tabular-nums">
              🪙 {bids[c.id] ?? 0}
            </span>
            <button
              type="button"
              aria-label="More"
              onClick={() => bid(c.id, step)}
              disabled={balance < step}
              className="pressable grid size-9 place-items-center rounded-full bg-brand-500 text-white disabled:opacity-30"
            >
              <Plus size={18} />
            </button>
          </div>
        </div>
      ))}
      <Step title={t('gym.auction.portfolio', { count: portfolio.length })}>
        {portfolio.length === 0 ? (
          <p className="text-sm text-ink-soft">{t('gym.auction.empty')}</p>
        ) : (
          <ul className="flex flex-col gap-1.5 text-sm">
            {portfolio.map((c) => (
              <li
                key={c.id}
                className="flex justify-between gap-3 rounded-xl bg-amber-50 px-3 py-2"
              >
                <span className="min-w-0">{c.text}</span>
                <b className="shrink-0">🪙 {bids[c.id]}</b>
              </li>
            ))}
          </ul>
        )}
        <TextBox
          label={t('gym.auction.why')}
          value={reflection}
          onChange={setReflection}
          starters={starters(level, 'justify')}
        />
      </Step>
      <SubmitBar
        busy={busy}
        disabled={spent === 0}
        onClick={() => onSubmit({ bids, reflection })}
      />
    </div>
  )
}

// --- 9. Spot the Weak Argument ----------------------------------------------------------------

export function WeakArgument({ set, level, initial, busy, onSubmit }: ActivityProps) {
  const { t } = useTranslation()
  const pairs = set.pairs as {
    a: string
    b: string
    weaknesses: { key: string; label: string }[]
  }[]
  const [answers, setAnswers] = useState<
    { stronger?: 'a' | 'b'; weakness?: string; explain?: string }[]
  >(() => initial?.pairs ?? pairs.map(() => ({})))
  const [rewrite, setRewrite] = useState<string>(initial?.rewrite ?? '')
  const update = (i: number, patch: object) =>
    setAnswers((all) => all.map((x, k) => (k === i ? { ...x, ...patch } : x)))
  const ready = answers.every((a) => a.stronger && a.weakness)
  return (
    <div className="flex flex-col gap-3">
      {pairs.map((p, i) => (
        <Step key={i} n={i + 1} title={t('gym.weak.which')}>
          {(['a', 'b'] as const).map((side) => (
            <Choice
              key={side}
              selected={answers[i]?.stronger === side}
              onClick={() => update(i, { stronger: side })}
            >
              <span className="mr-1 font-extrabold text-brand-600">{side.toUpperCase()}.</span>{' '}
              {p[side]}
            </Choice>
          ))}
          {answers[i]?.stronger && (
            <>
              <p className="text-xs font-bold text-ink-soft">{t('gym.weak.whatsWrong')}</p>
              <div className="flex flex-col gap-1.5">
                {p.weaknesses.map((w) => (
                  <Choice
                    key={w.key}
                    selected={answers[i]?.weakness === w.key}
                    onClick={() => update(i, { weakness: w.key })}
                  >
                    <span className="text-xs">{w.label}</span>
                  </Choice>
                ))}
              </div>
              {level !== 'beginner' && (
                <TextBox
                  label={t('gym.weak.explain')}
                  value={answers[i]?.explain ?? ''}
                  onChange={(v) => update(i, { explain: v })}
                  rows={2}
                />
              )}
            </>
          )}
        </Step>
      ))}
      <Step n={pairs.length + 1} title={t('gym.weak.rewrite')} hint={t('gym.weak.rewriteHint')}>
        <p className="rounded-2xl bg-rose-50 px-3 py-2 text-sm">❌ {set.rewrite.weak}</p>
        <TextBox
          value={rewrite}
          onChange={setRewrite}
          starters={level === 'beginner' ? ['… can be harmful because', 'Some …, but'] : undefined}
        />
      </Step>
      <SubmitBar
        busy={busy}
        disabled={!ready}
        onClick={() => onSubmit({ pairs: answers, rewrite })}
      />
    </div>
  )
}
