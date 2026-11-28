/* eslint-disable @typescript-eslint/no-explicit-any */
import clsx from 'clsx'
import { useTranslation } from 'react-i18next'

import type { ActivityKey } from './api'

const QUALITY_TONE: Record<string, string> = {
  strong: 'bg-emerald-50 border-emerald-300',
  medium: 'bg-amber-50 border-amber-300',
  weak: 'bg-rose-50 border-rose-300',
  best: 'bg-emerald-50 border-emerald-300',
  unrelated: 'bg-rose-50 border-rose-300',
}

function Model({ title, text }: { title: string; text: string }) {
  return (
    <div className="rounded-2xl bg-brand-50 p-3">
      <p className="text-xs font-extrabold text-brand-700">{title}</p>
      <p className="mt-1 text-sm leading-relaxed">{text}</p>
    </div>
  )
}

/** What the teacher's answer key says, shown after submitting. */
export function RevealView({ activity, reveal }: { activity: ActivityKey; reveal: any }) {
  const { t } = useTranslation()
  if (!reveal) return null
  const modelTitle = t('gym.model')

  return (
    <div className="card flex flex-col gap-3 p-4">
      <p className="font-extrabold">📘 {t('gym.learnFromIt')}</p>

      {activity === 'why_ladder' && (
        <>
          <Model title={modelTitle} text={reveal.model} />
          <p className="text-xs font-bold text-ink-soft">{t('gym.otherIdeas')}</p>
          <ul className="list-disc pl-5 text-sm">
            {reveal.ideas.map((x: string) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </>
      )}

      {activity === 'argument_builder' && (
        <>
          <p className="text-sm leading-relaxed">{reveal.why}</p>
          {reveal.tasks.map((task: Record<string, string>, i: number) => (
            <ol key={i} className="flex flex-col gap-1 rounded-2xl bg-surface p-3 text-sm">
              {(['point', 'explanation', 'example', 'link'] as const).map((k) => (
                <li key={k}>
                  <b className="text-brand-700">{t(`gym.peel.${k}`)}:</b> {task[k]}
                </li>
              ))}
            </ol>
          ))}
          <Model
            title={modelTitle}
            text={(['point', 'explanation', 'example', 'link'] as const)
              .map((k) => reveal.model[k])
              .join(' ')}
          />
        </>
      )}

      {activity === 'example_hunter' && (
        <>
          {reveal.options.map((o: any, i: number) => (
            <div
              key={i}
              className={clsx(
                'rounded-2xl border-2 p-3 text-sm',
                QUALITY_TONE[o.verdict] ?? 'border-line',
              )}
            >
              <p>
                <b>{t(`gym.hunter.${o.verdict}`)}:</b> {o.text}
              </p>
              <p className="mt-1 text-ink-soft">{o.why}</p>
            </div>
          ))}
          <Model title={modelTitle} text={reveal.model} />
        </>
      )}

      {activity === 'three_reasons' && (
        <>
          <p className="text-xs font-bold text-ink-soft">{t('gym.otherIdeas')}</p>
          <ul className="flex flex-col gap-1 text-sm">
            {reveal.ideas.map((x: any) => (
              <li key={x.idea}>
                <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-bold text-brand-700">
                  {t(`gym.angles.${x.dimension}`)}
                </span>{' '}
                {x.idea}
              </li>
            ))}
          </ul>
          <Model title={modelTitle} text={reveal.model} />
        </>
      )}

      {activity === 'reason_ranking' && (
        <ol className="flex flex-col gap-1.5 text-sm">
          {reveal.reasons.map((r: any, i: number) => (
            <li key={r.id} className="rounded-2xl bg-surface p-3">
              <b>
                {i + 1}. {r.text}
              </b>
              <p className="mt-1 text-ink-soft">{r.why}</p>
            </li>
          ))}
        </ol>
      )}

      {activity === 'missing_link' &&
        reveal.models.map((m: string, i: number) => (
          <Model key={i} title={`${modelTitle} ${i + 1}`} text={m} />
        ))}

      {activity === 'five_perspectives' && (
        <div className="flex flex-col gap-1.5 text-sm">
          {Object.entries(reveal.samples).map(([name, s]: [string, any]) => (
            <div key={name} className="rounded-2xl bg-surface p-3">
              <p className="font-extrabold">{t(`gym.five.${name}`)}</p>
              <p>👍 {s.advantage}</p>
              <p>👎 {s.disadvantage}</p>
            </div>
          ))}
        </div>
      )}

      {activity === 'argument_auction' &&
        reveal.cards.map((c: any) => (
          <div
            key={c.id}
            className={clsx('rounded-2xl border-2 p-3 text-sm', QUALITY_TONE[c.quality])}
          >
            <p>
              <b>{t(`gym.auction.${c.quality}`)}:</b> {c.text}
            </p>
            <p className="mt-1 text-ink-soft">{c.why}</p>
          </div>
        ))}

      {activity === 'weak_argument' && (
        <>
          {reveal.pairs.map((p: any, i: number) => (
            <div key={i} className="rounded-2xl bg-surface p-3 text-sm">
              <p className="font-extrabold">
                {t('gym.weak.pair', { n: i + 1 })}: {t('gym.weak.stronger')}{' '}
                {p.stronger.toUpperCase()}
              </p>
              <p className="mt-1 text-ink-soft">{p.why}</p>
            </div>
          ))}
          <Model title={modelTitle} text={reveal.model} />
        </>
      )}
    </div>
  )
}
