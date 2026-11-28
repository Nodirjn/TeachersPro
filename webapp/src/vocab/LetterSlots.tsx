import clsx from 'clsx'
import { forwardRef, useMemo, useState } from 'react'

import { cleanTyped, slotLayout, type Slot } from './slots'

/**
 * The word as boxes: given letters are shown, the student types the rest right into
 * the gaps. A transparent input lies on top so the phone keyboard opens on tap.
 */
export const LetterSlots = forwardRef<
  HTMLInputElement,
  {
    answer: string
    value: string
    onChange(value: string): void
    onSubmit(): void
    disabled?: boolean
    /** After checking: colour every typed letter right or wrong. */
    result?: 'right' | 'wrong' | null
  }
>(function LetterSlots({ answer, value, onChange, onSubmit, disabled, result }, ref) {
  const layout = useMemo(() => slotLayout(answer), [answer])
  const [focused, setFocused] = useState(false)

  // Split into words so a long phrase wraps between words, never inside one.
  const groups = useMemo(() => {
    const out: { slot: Slot; index: number }[][] = [[]]
    layout.forEach((slot, index) => {
      if (slot.char === ' ') out.push([])
      else out[out.length - 1].push({ slot, index })
    })
    return out.filter((g) => g.length)
  }, [layout])

  const typedAt = useMemo(() => {
    const map = new Map<number, string>()
    let k = 0
    layout.forEach((slot, index) => {
      if (!slot.fixed) map.set(index, value[k++] ?? '')
    })
    return map
  }, [layout, value])

  const cursor = layout.findIndex((s, i) => !s.fixed && !typedAt.get(i))
  const longWord = Math.max(...groups.map((g) => g.length))
  const size =
    longWord > 11 ? 'w-6 h-9 text-lg' : longWord > 8 ? 'w-7 h-10 text-xl' : 'w-8 h-11 text-2xl'

  return (
    <div className="relative">
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-2" aria-hidden>
        {groups.map((group, g) => (
          <div key={g} className="flex gap-1">
            {group.map(({ slot, index }) => {
              const typed = typedAt.get(index)
              const isLetterBox = slot.fixed ? /[\p{L}\p{N}]/u.test(slot.char) : true
              if (!isLetterBox) {
                return (
                  <span key={index} className={clsx('grid place-items-end font-bold', size)}>
                    {slot.char}
                  </span>
                )
              }
              const right =
                result && !slot.fixed && typed?.toLowerCase() === slot.char.toLowerCase()
              return (
                <span
                  key={index}
                  className={clsx(
                    'grid place-items-center rounded-lg border-b-[3px] font-extrabold transition-colors',
                    size,
                    slot.fixed && 'border-brand-200 bg-brand-100 text-brand-700',
                    !slot.fixed && !result && 'border-ink-soft/40 bg-white text-ink',
                    !slot.fixed &&
                      !result &&
                      focused &&
                      index === cursor &&
                      'border-brand-500 bg-brand-50',
                    !slot.fixed &&
                      result &&
                      (right
                        ? 'border-emerald-400 bg-emerald-50 text-emerald-700'
                        : 'border-rose-400 bg-rose-50 text-rose-600'),
                  )}
                >
                  {slot.fixed ? slot.char : typed}
                </span>
              )
            })}
          </div>
        ))}
      </div>
      <input
        ref={ref}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(cleanTyped(e.target.value, layout))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            onSubmit()
          }
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="go"
        aria-label="answer"
        className="absolute inset-0 h-full w-full cursor-text opacity-0"
        style={{ fontSize: 16 }}
      />
    </div>
  )
})
