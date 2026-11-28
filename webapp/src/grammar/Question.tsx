import clsx from 'clsx'
import { Check, X } from 'lucide-react'
import { Fragment, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { GAP_JOIN, type Answer, type CheckResult, type Item } from './api'

const input =
  'rounded-xl border-2 border-line bg-surface px-2.5 py-1.5 font-semibold outline-none focus:border-brand-400 disabled:opacity-100'

function tone(result: CheckResult | null, ok: boolean | undefined) {
  if (!result || ok === undefined) return ''
  return ok ? 'border-emerald-400 bg-emerald-50' : 'border-rose-300 bg-rose-50'
}

function GapInput({
  value,
  onChange,
  disabled,
  ok,
  placeholder,
  width,
}: {
  value: string
  onChange(v: string): void
  disabled: boolean
  ok?: boolean
  placeholder?: string
  width?: string
}) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      placeholder={placeholder}
      autoCapitalize="off"
      autoCorrect="off"
      spellCheck={false}
      className={clsx(
        input,
        'mx-0.5 inline-block py-0.5 align-baseline',
        width ?? 'w-32',
        ok !== undefined &&
          (ok ? 'border-emerald-400 bg-emerald-50' : 'border-rose-300 bg-rose-50'),
      )}
    />
  )
}

/** A text or dialogue with numbered gaps: "I {1} (sit) in a café…". */
function TextWithGaps({
  text,
  value,
  onChange,
  disabled,
  result,
}: {
  text: string
  value: Record<string, string>
  onChange(v: Record<string, string>): void
  disabled: boolean
  result: CheckResult | null
}) {
  const parts = text.split(/\{(\d+)\}/)
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 0 ? (
          <Fragment key={i}>{part}</Fragment>
        ) : (
          <GapInput
            key={i}
            value={value[part] ?? ''}
            onChange={(v) => onChange({ ...value, [part]: v })}
            disabled={disabled}
            placeholder={part}
            width="w-28"
            ok={result?.gaps?.[part]}
          />
        ),
      )}
    </>
  )
}

function WordOrder({
  words,
  onChange,
  disabled,
}: {
  words: string[]
  onChange(v: string): void
  disabled: boolean
}) {
  const [picked, setPicked] = useState<number[]>([])
  const update = (next: number[]) => {
    setPicked(next)
    onChange(next.map((i) => words[i]).join(' '))
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-h-12 flex-wrap gap-1.5 rounded-2xl border-2 border-dashed border-brand-200 p-2">
        {picked.map((i, k) => (
          <button
            key={`${i}-${k}`}
            type="button"
            disabled={disabled}
            onClick={() => update(picked.filter((_, j) => j !== k))}
            className="rounded-xl bg-brand-500 px-3 py-1.5 font-semibold text-white"
          >
            {words[i]}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {words.map((w, i) =>
          picked.includes(i) ? null : (
            <button
              key={i}
              type="button"
              disabled={disabled}
              onClick={() => update([...picked, i])}
              className="rounded-xl border-2 border-line bg-surface px-3 py-1.5 font-semibold"
            >
              {w}
            </button>
          ),
        )}
      </div>
    </div>
  )
}

function Solution({ item, result }: { item: Item; result: CheckResult }) {
  const { t } = useTranslation()
  const s = result.solution
  let text: string | null = null
  if (typeof s === 'string') text = s
  else if (item.type === 'error_correction' && 'error_word' in s)
    text = `${s.error_word} → ${s.answer === '(delete)' ? t('grammar.delete') : s.answer}`
  else if ((item.type === 'text_gap' || item.type === 'dialogue_gap') && result.gaps) {
    const wrong = Object.entries(result.gaps).filter(([, ok]) => !ok)
    if (wrong.length)
      text = wrong
        .map(
          ([n]) =>
            `${n}) ${(s as Record<string, string>)[n] === '—' ? '—' : (s as Record<string, string>)[n]}`,
        )
        .join('   ')
  }
  return (
    <div
      className={clsx(
        'flex flex-col gap-1 rounded-2xl p-3 text-sm',
        result.correct ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-900',
      )}
    >
      <p className="flex items-center gap-1.5 font-extrabold">
        {result.correct ? <Check size={18} /> : <X size={18} />}
        {result.correct
          ? t('grammar.right')
          : result.score > 0
            ? t('grammar.partly', { percent: Math.round(result.score * 100) })
            : t('grammar.wrong')}
      </p>
      {!result.correct && text && (
        <p>
          {t('grammar.answer')}: <b>{text}</b>
        </p>
      )}
      {result.feedback && <p>{result.feedback}</p>}
      {result.explanation && <p className="text-ink-soft">💡 {result.explanation}</p>}
    </div>
  )
}

/** One grammar exercise. Answers are checked on the server; `result` locks it. */
export function Question({
  item,
  value,
  onChange,
  result,
}: {
  item: Item
  value: Answer | undefined
  onChange(value: Answer): void
  result: CheckResult | null
}) {
  const { t } = useTranslation()
  const locked = Boolean(result)
  let body: React.ReactNode = null

  if (item.type === 'mcq') {
    const solution = result && typeof result.solution === 'string' ? result.solution : null
    body = (
      <div className="flex flex-col gap-3">
        <p className="text-lg font-bold">{item.question}</p>
        <div className="flex flex-col gap-2">
          {item.options.map((option) => {
            const chosen = value === option
            return (
              <button
                key={option}
                type="button"
                disabled={locked}
                onClick={() => onChange(option)}
                className={clsx(
                  'rounded-2xl border-2 px-4 py-3 text-left font-semibold transition-colors',
                  result
                    ? option === solution
                      ? 'border-emerald-400 bg-emerald-50'
                      : chosen
                        ? 'border-rose-300 bg-rose-50'
                        : 'border-line'
                    : chosen
                      ? 'border-brand-500 bg-brand-50'
                      : 'border-line',
                )}
              >
                {option}
              </button>
            )
          })}
        </div>
      </div>
    )
  } else if (item.type === 'gap_fill') {
    const parts = item.sentence.split('___')
    const values = typeof value === 'string' ? value.split(GAP_JOIN) : []
    body = (
      <p className="text-lg leading-loose font-semibold">
        {parts.map((part, i) => (
          <Fragment key={i}>
            {part}
            {i < parts.length - 1 && (
              <GapInput
                value={values[i] ?? ''}
                onChange={(v) => {
                  const next = Array.from({ length: parts.length - 1 }, (_, k) => values[k] ?? '')
                  next[i] = v
                  onChange(next.join(GAP_JOIN))
                }}
                disabled={locked}
                ok={result ? result.correct : undefined}
              />
            )}
          </Fragment>
        ))}
      </p>
    )
  } else if (item.type === 'error_correction') {
    const v = (value as { word: number | null; option: string } | undefined) ?? {
      word: null,
      option: '',
    }
    const span = result?.span
    body = (
      <div className="flex flex-col gap-3">
        <p className="text-sm font-semibold text-ink-soft">{t('grammar.findError')}</p>
        <div className="flex flex-wrap gap-1.5">
          {item.words.map((w, i) => {
            const inError = span ? i >= span[0] && i < span[1] : false
            return (
              <button
                key={i}
                type="button"
                disabled={locked}
                onClick={() => onChange({ ...v, word: i })}
                className={clsx(
                  'rounded-xl border-2 px-2.5 py-1.5 text-lg font-semibold',
                  result && inError
                    ? 'border-rose-400 bg-rose-50 line-through'
                    : v.word === i
                      ? result
                        ? 'border-amber-300 bg-amber-50'
                        : 'border-brand-500 bg-brand-50'
                      : 'border-transparent',
                )}
              >
                {w}
              </button>
            )
          })}
        </div>
        <p className="text-sm font-semibold text-ink-soft">{t('grammar.fixWith')}</p>
        <div className="flex flex-wrap gap-2">
          {item.options.map((o) => (
            <button
              key={o}
              type="button"
              disabled={locked}
              onClick={() => onChange({ ...v, option: o })}
              className={clsx(
                'rounded-2xl border-2 px-4 py-2 font-semibold',
                v.option === o ? 'border-brand-500 bg-brand-50' : 'border-line',
              )}
            >
              {o === '(delete)' ? `🗑 ${t('grammar.delete')}` : o}
            </button>
          ))}
        </div>
      </div>
    )
  } else if (item.type === 'transformation') {
    body = (
      <div className="flex flex-col gap-3">
        <p className="text-sm font-semibold text-ink-soft">{item.instruction}</p>
        <p className="text-lg font-bold">{item.source}</p>
        <textarea
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
          disabled={locked}
          rows={2}
          autoCapitalize="sentences"
          spellCheck={false}
          placeholder={t('grammar.writeHere')}
          className={clsx(input, 'w-full px-3.5 py-2.5 text-base', tone(result, result?.correct))}
        />
      </div>
    )
  } else if (item.type === 'word_order') {
    body = (
      <div className="flex flex-col gap-3">
        <p className="text-sm font-semibold text-ink-soft">{t('grammar.order')}</p>
        <WordOrder key={item.id} words={item.words} onChange={onChange} disabled={locked} />
      </div>
    )
  } else {
    const v = (value as Record<string, string> | undefined) ?? {}
    body = (
      <div className="flex flex-col gap-3">
        {item.instruction && (
          <p className="text-sm font-semibold text-ink-soft">{item.instruction}</p>
        )}
        {item.type === 'text_gap' ? (
          <p className="leading-loose">
            <TextWithGaps
              text={item.text}
              value={v}
              onChange={onChange}
              disabled={locked}
              result={result}
            />
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {item.lines.map((line, i) => (
              <p key={i} className="leading-loose">
                <span className="mr-1.5 rounded-lg bg-brand-100 px-2 py-0.5 text-xs font-extrabold text-brand-700">
                  {line.speaker}
                </span>
                <TextWithGaps
                  text={line.text}
                  value={v}
                  onChange={onChange}
                  disabled={locked}
                  result={result}
                />
              </p>
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {body}
      {result && <Solution item={item} result={result} />}
    </div>
  )
}
