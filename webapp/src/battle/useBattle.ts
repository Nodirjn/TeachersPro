import type { TFunction } from 'i18next'
import { useCallback, useEffect, useRef, useState } from 'react'

import { getAccessToken, socketUrl } from '@/lib/api'
import { haptic } from '@/lib/telegram'

/** 'a1' | 'enterprise' (built-in decks) or 'c<id>' (a section the teacher built). */
export type Source = string
/** A source's name: built-in decks are translated, a teacher's section keeps its title. */
export function sourceName(
  t: TFunction,
  sources: Record<string, SourceInfo> | null,
  key: string,
): string {
  if (key === 'a1' || key === 'enterprise') return t(`battle.sources.${key}`)
  return sources?.[key]?.label ?? t('battle.sources.custom')
}

export type Mode = 'mixed' | 'vocab' | 'grammar'

export interface SourceInfo {
  label: string
  vocab: boolean
  words: number
  grammar: number
}

export interface Waiting {
  id: string
  name: string
  mode: Mode
  source: Source
}

export interface Question {
  n: number
  total: number
  kind: 'vocab' | 'grammar'
  prompt: 'meaning' | 'english' | 'grammar'
  text: string
  options: string[]
  time: number
}

export interface Reveal {
  n: number
  answer: number
  you: { choice: number | null; ok: boolean; score: number }
  opponent: { choice: number | null; ok: boolean; score: number }
}

export interface PlayerSummary {
  name: string
  bot: boolean
  score: number
  correct: number
  time: number
}

export interface EndMessage {
  reason: 'completed' | 'faster' | 'afk' | 'both_afk' | 'left' | 'disconnected'
  result: 'win' | 'lose' | 'draw'
  you: PlayerSummary
  opponent: PlayerSummary
  review: { text: string; answer: string; yours: string | null; ok: boolean }[]
}

export interface BattleState {
  mode: Mode
  source: Source
  sourceLabel: string
  total: number
  time: number
  you: string
  opponent: { name: string; bot: boolean }
  countdownUntil: number
  question: Question | null
  questionStarted: number
  myChoice: number | null
  oppAnswered: boolean
  reveal: Reveal | null
  myScore: number
  oppScore: number
}

export type View =
  | { name: 'connecting' }
  | { name: 'offline' }
  | { name: 'lobby' }
  | {
      name: 'searching'
      mode: Mode
      source: Source
      endsAt: number
      seconds: number
      alone: boolean
      noOpponent: boolean
    }
  | { name: 'battle' }
  | { name: 'end'; end: EndMessage }

const PING_MS = 20_000
const RETRY_MS = 5_000

/** One WebSocket to the battle server, and everything the screens need from it. */
export function useBattleConnection() {
  const socket = useRef<WebSocket | null>(null)
  const [view, setView] = useState<View>({ name: 'connecting' })
  const [online, setOnline] = useState(0)
  const [waiting, setWaiting] = useState<Waiting[]>([])
  const [sources, setSources] = useState<Record<Source, SourceInfo> | null>(null)
  const [config, setConfig] = useState({ questions: 10, time: 15, afk: 2 })
  const [battle, setBattle] = useState<BattleState | null>(null)
  const [invite, setInvite] = useState<Waiting | null>(null)
  const [myId, setMyId] = useState('')
  const [attempt, setAttempt] = useState(0)

  const send = useCallback((message: object) => {
    const ws = socket.current
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message))
  }, [])

  useEffect(() => {
    const token = getAccessToken()
    if (!token) {
      setView({ name: 'offline' })
      return
    }
    const ws = new WebSocket(socketUrl(`/battle/ws?token=${encodeURIComponent(token)}`))
    socket.current = ws
    let closedByUs = false
    const ping = window.setInterval(() => send({ type: 'ping' }), PING_MS)

    ws.onmessage = (event) => {
      let m: Record<string, unknown>
      try {
        m = JSON.parse(event.data as string)
      } catch {
        return
      }
      switch (m.type) {
        case 'welcome':
          setMyId(m.id as string)
          setSources(m.sources as Record<Source, SourceInfo>)
          setConfig(m.config as typeof config)
          setView({ name: 'lobby' })
          break
        case 'online':
          setOnline(m.count as number)
          setWaiting(m.waiting as Waiting[])
          break
        case 'searching':
          setView({
            name: 'searching',
            mode: m.mode as Mode,
            source: m.source as Source,
            endsAt: Date.now() + (m.seconds as number) * 1000,
            seconds: m.seconds as number,
            alone: m.alone as boolean,
            noOpponent: false,
          })
          break
        case 'no_opponent':
          setView((v) => (v.name === 'searching' ? { ...v, noOpponent: true } : v))
          haptic('light')
          break
        case 'invite':
          setInvite(m.from as Waiting)
          haptic('success')
          break
        case 'invite_gone':
          setInvite((current) => (!m.id || current?.id === m.id ? null : current))
          break
        case 'cancelled':
          setView({ name: 'lobby' })
          break
        case 'start':
          setInvite(null)
          setBattle({
            mode: m.mode as Mode,
            source: m.source as Source,
            sourceLabel: m.sourceLabel as string,
            total: m.total as number,
            time: m.time as number,
            you: (m.you as { name: string }).name,
            opponent: m.opponent as BattleState['opponent'],
            countdownUntil: Date.now() + (m.countdown as number),
            question: null,
            questionStarted: 0,
            myChoice: null,
            oppAnswered: false,
            reveal: null,
            myScore: 0,
            oppScore: 0,
          })
          setView({ name: 'battle' })
          break
        case 'question':
          setBattle(
            (b) =>
              b && {
                ...b,
                question: m as unknown as Question,
                questionStarted: Date.now(),
                myChoice: null,
                oppAnswered: false,
                reveal: null,
              },
          )
          break
        case 'opponent_answered':
          setBattle((b) => b && { ...b, oppAnswered: true })
          break
        case 'reveal': {
          const r = m as unknown as Reveal
          setBattle(
            (b) => b && { ...b, reveal: r, myScore: r.you.score, oppScore: r.opponent.score },
          )
          break
        }
        case 'end':
          setView({ name: 'end', end: m as unknown as EndMessage })
          break
      }
    }
    let retry: number | undefined
    ws.onclose = () => {
      window.clearInterval(ping)
      if (closedByUs) return
      setView({ name: 'offline' })
      // The connection lives for the whole app (online status, invites): reconnect quietly.
      retry = window.setTimeout(() => setAttempt((a) => a + 1), RETRY_MS)
    }

    return () => {
      closedByUs = true
      window.clearInterval(ping)
      window.clearTimeout(retry)
      ws.close()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt])

  const answer = useCallback(
    (choice: number) => {
      setBattle((b) => {
        if (!b?.question || b.myChoice !== null || b.reveal) return b
        send({ type: 'answer', n: b.question.n, choice })
        return { ...b, myChoice: choice }
      })
    },
    [send],
  )

  return {
    view,
    setView,
    online,
    waiting: waiting.filter((w) => w.id !== myId),
    sources,
    config,
    battle,
    invite,
    dismissInvite: () => setInvite(null),
    find: (mode: Mode, source: Source) => send({ type: 'find', mode, source }),
    join: (id: string) => send({ type: 'join', id }),
    cancel: () => send({ type: 'cancel' }),
    playRobot: () => send({ type: 'robot' }),
    keepWaiting: () => send({ type: 'wait' }),
    leave: () => send({ type: 'leave' }),
    answer,
    reconnect: () => {
      setView({ name: 'connecting' })
      setAttempt((a) => a + 1)
    },
  }
}
