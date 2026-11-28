import { useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Check, ImagePlus, Trash2 } from 'lucide-react'
import { useRef, useState, type CSSProperties } from 'react'

import { SchoolLogo } from '@/components/SchoolLogo'
import { Button, ErrorState, Skeleton } from '@/components/ui'
import { ApiError, del, patch, upload } from '@/lib/api'
import { brandVars, PALETTES } from '@/lib/brand'

import { useOverview, type School } from './api'
import { AutoMessages, PageTitle } from './OverviewPage'
import { useSchoolId } from './useSchoolId'

const field =
  'w-full rounded-2xl border-2 border-line bg-surface px-3.5 py-2.5 text-sm outline-none focus:border-brand-400'

/** How the Mini App header looks with these settings. */
function Preview({
  title,
  tagline,
  color,
  logo,
}: {
  title: string
  tagline: string
  color: string
  logo: string | null
}) {
  return (
    <div
      style={brandVars(color) as CSSProperties}
      className="mx-auto w-full max-w-xs rounded-[2rem] border-4 border-ink/80 bg-canvas p-4 shadow-card"
    >
      <div className="flex items-center gap-2">
        <SchoolLogo src={logo} />
        <div className="min-w-0 leading-tight">
          <p className="truncate font-extrabold text-brand-700">{title}</p>
          {tagline && <p className="truncate text-[11px] text-ink-soft">{tagline}</p>}
        </div>
      </div>
      <p className="mt-4 text-lg font-extrabold">Salom, Malika 👋</p>
      <div className="card mt-3 p-3">
        <p className="text-xs font-semibold text-brand-600">Davom ettirish</p>
        <p className="font-bold">Unit 3 · A trip</p>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-brand-100">
          <div className="h-full w-3/5 rounded-full bg-gradient-to-r from-brand-400 to-brand-600" />
        </div>
      </div>
      <div className="mt-3 rounded-full bg-gradient-to-r from-brand-500 to-brand-600 py-2.5 text-center text-sm font-semibold text-white">
        Darsni boshlash
      </div>
    </div>
  )
}

function Branding({ school }: { school: School }) {
  const client = useQueryClient()
  const [title, setTitle] = useState(school.app_title)
  const [tagline, setTagline] = useState(school.tagline)
  const [color, setColor] = useState(school.brand_color)
  const [logo, setLogo] = useState(school.logo_url)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const base = `/admin/schools/${school.id}`
  const shownTitle = title.trim() || (school.is_default ? 'Laylo Ustozpro' : school.name)

  const refresh = () => client.invalidateQueries({ queryKey: ['admin'] })
  const run = async (job: () => Promise<{ logo_url: string | null }>, ok: string) => {
    setBusy(true)
    setMessage(null)
    try {
      const result = await job()
      setLogo(result.logo_url)
      setMessage({ ok: true, text: ok })
      await refresh()
    } catch (error) {
      setMessage({ ok: false, text: error instanceof ApiError ? error.message : 'Xatolik' })
    } finally {
      setBusy(false)
    }
  }
  const save = () =>
    run(
      () => patch(`${base}/branding`, { app_title: title, tagline, brand_color: color }),
      'Saqlandi. O‘quvchilar ilovani qayta ochganda yangi ko‘rinishni ko‘radi.',
    )
  const sendLogo = (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return run(() => upload(`${base}/logo`, form), 'Logo yangilandi')
  }

  return (
    <section className="card grid gap-6 p-5 lg:grid-cols-[1fr_20rem]">
      <div className="flex flex-col gap-4">
        <div>
          <h2 className="text-lg font-extrabold">🎨 Ilova ko‘rinishi</h2>
          <p className="text-sm text-ink-soft">
            O‘quvchilaringiz Mini App’da sizning nomingiz, logongiz va rangingizni ko‘radi.
          </p>
        </div>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Ilova nomi
          <input
            value={title}
            maxLength={64}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={school.is_default ? 'Laylo Ustozpro' : school.name}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Qisqa shior
          <input
            value={tagline}
            maxLength={128}
            onChange={(e) => setTagline(e.target.value)}
            placeholder="Masalan: IELTS 7+ sari birga"
            className={field}
          />
        </label>
        <div className="flex flex-col gap-2 text-sm font-semibold">
          Rang
          <div className="flex flex-wrap gap-2">
            {Object.entries(PALETTES).map(([name, p]) => (
              <button
                key={name}
                type="button"
                onClick={() => setColor(name)}
                title={p.label}
                aria-label={p.label}
                aria-pressed={color === name}
                className={clsx(
                  'grid size-10 place-items-center rounded-full text-white ring-offset-2 transition',
                  color === name && 'ring-2 ring-ink',
                )}
                style={{ background: `linear-gradient(135deg, ${p.shades[4]}, ${p.shades[7]})` }}
              >
                {color === name && <Check size={18} strokeWidth={3} />}
              </button>
            ))}
          </div>
          <p className="text-xs font-normal text-ink-soft">{PALETTES[color]?.label}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <SchoolLogo src={logo} className="size-14" />
          <input
            ref={fileInput}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void sendLogo(file)
              e.target.value = ''
            }}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => fileInput.current?.click()}
            className="flex items-center gap-1.5 rounded-full bg-brand-100 px-4 py-2 font-bold text-brand-700"
          >
            <ImagePlus size={16} /> {logo ? 'Logoni almashtirish' : 'Logo yuklash'}
          </button>
          {logo && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => del(`${base}/logo`), 'Logo olib tashlandi')}
              className="flex items-center gap-1.5 rounded-full px-3 py-2 font-bold text-rose-600 hover:bg-rose-50"
            >
              <Trash2 size={16} /> Olib tashlash
            </button>
          )}
          <span className="w-full text-xs text-ink-soft">
            Kvadrat rasm yaxshi chiqadi (PNG/JPG, 5 MB gacha). O‘rtasi kesib olinadi.
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button className="w-auto" disabled={busy} onClick={() => void save()}>
            Saqlash
          </Button>
          {message && (
            <p className={clsx('text-sm', message.ok ? 'text-emerald-700' : 'text-rose-600')}>
              {message.text}
            </p>
          )}
        </div>
      </div>
      <div>
        <p className="mb-2 text-center text-xs font-bold text-ink-soft">Ko‘rinishi</p>
        <Preview title={shownTitle} tagline={tagline.trim()} color={color} logo={logo} />
      </div>
    </section>
  )
}

export function SettingsPage() {
  const schoolId = useSchoolId()
  const query = useOverview(schoolId)
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const school = query.data.school
  return (
    <div className="flex flex-col gap-4">
      <PageTitle title="Sozlamalar" sub={school.name} />
      <Branding key={school.id} school={school} />
      <AutoMessages
        schoolId={schoolId}
        reminders={school.reminders_enabled}
        weekly={school.weekly_report}
      />
    </div>
  )
}
