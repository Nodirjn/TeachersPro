import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Crown, GraduationCap, LayoutDashboard, Smartphone } from 'lucide-react'

import { Spinner } from '@/components/ui'
import { api } from '@/lib/api'
import { setDemoPersona } from '@/lib/demo'

interface Persona {
  role: 'owner' | 'teacher' | 'student'
  name: string
  telegram_id: number
  school: string
}

const ROLE = {
  owner: { title: 'Platforma egasi', icon: Crown, tone: 'from-amber-300 to-orange-500' },
  teacher: {
    title: 'Ustozlar (admin panel)',
    icon: LayoutDashboard,
    tone: 'from-violet-400 to-brand-600',
  },
  student: { title: 'O‘quvchilar (Mini App)', icon: Smartphone, tone: 'from-sky-400 to-blue-600' },
} as const

function go(persona: Persona) {
  setDemoPersona({
    telegram_id: persona.telegram_id,
    first_name: persona.name.split('—')[0].replace('O‘quvchi', '').trim() || 'Demo',
    school: persona.school,
  })
  try {
    // A different person: forget the previous session and language.
    localStorage.removeItem('ustozpro.admin.token')
    localStorage.removeItem('ustozpro.admin.school')
    localStorage.removeItem('lang')
  } catch {
    /* private mode */
  }
  window.location.href = persona.role === 'student' ? `/?t=${persona.school}` : '/admin'
}

/**
 * Local demo only (/demo): pick who to be — the platform owner, a teacher or a student
 * of one of the demo schools. The API answers 404 unless DEV_AUTH_ENABLED is on.
 */
/** Sign in with any Telegram ID (e.g. the teacher of a school just made in the console). */
function OtherPerson() {
  const [id, setId] = useState('')
  const [school, setSchool] = useState('')
  const field = 'rounded-2xl border-2 border-line bg-surface px-3 py-2 text-sm'
  const ready = Number(id) > 0
  return (
    <section className="card flex flex-col gap-2 p-5">
      <p className="font-extrabold">Boshqa ID bilan kirish</p>
      <p className="text-xs text-ink-soft">
        Masalan, konsolda yaratilgan yangi maktab ustozining ID si (admin panel) yoki o‘quvchi
        (maktabning qisqa id si bilan).
      </p>
      <div className="flex flex-wrap gap-2">
        <input
          className={field}
          placeholder="Telegram ID"
          inputMode="numeric"
          value={id}
          onChange={(e) => setId(e.target.value.replace(/\D/g, ''))}
        />
        <input
          className={field}
          placeholder="maktab (masalan, hangeul)"
          value={school}
          onChange={(e) => setSchool(e.target.value.trim().toLowerCase())}
        />
        <button
          type="button"
          disabled={!ready}
          className="rounded-full bg-brand-500 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
          onClick={() =>
            go({
              role: 'teacher',
              name: 'Ustoz',
              telegram_id: Number(id),
              school: school || 'laylo',
            })
          }
        >
          Admin panel
        </button>
        <button
          type="button"
          disabled={!ready || !school}
          className="rounded-full bg-brand-100 px-4 py-2 text-sm font-bold text-brand-700 disabled:opacity-50"
          onClick={() => go({ role: 'student', name: 'O‘quvchi', telegram_id: Number(id), school })}
        >
          Mini App
        </button>
      </div>
    </section>
  )
}

export default function DemoLauncher() {
  const personas = useQuery({
    queryKey: ['demo', 'personas'],
    queryFn: () => api<Persona[]>('/demo/personas'),
    retry: false,
  })

  return (
    <div className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-6 p-5 md:p-10">
      <header className="flex items-center gap-3">
        <span className="grid size-12 place-items-center rounded-2xl bg-gradient-to-br from-brand-400 to-brand-700 text-white shadow-card">
          <GraduationCap size={26} />
        </span>
        <div>
          <h1 className="text-2xl font-extrabold">Ustozpro — test rejimi</h1>
          <p className="text-sm text-ink-soft">
            Kim bo‘lib kirishni tanlang. Ma’lumotlar faqat shu kompyuterda, to‘lovlar —
            simulyatsiya.
          </p>
        </div>
      </header>

      {personas.isPending && <Spinner />}
      {personas.error && (
        <p className="card p-5 text-sm">
          Demo rejim yoqilmagan. Backend <code>.env.demo</code> bilan ishga tushirilganini
          tekshiring (<code>make demo</code>).
        </p>
      )}

      {(['owner', 'teacher', 'student'] as const).map((role) => {
        const people = personas.data?.filter((p) => p.role === role) ?? []
        if (!people.length) return null
        const { title, icon: Icon, tone } = ROLE[role]
        return (
          <section key={role} className="flex flex-col gap-2">
            <h2 className="flex items-center gap-2 px-1 font-extrabold">
              <span
                className={`grid size-8 place-items-center rounded-xl bg-gradient-to-br text-white ${tone}`}
              >
                <Icon size={16} />
              </span>
              {title}
            </h2>
            <div className="grid gap-2 md:grid-cols-2">
              {people.map((p) => (
                <button
                  key={p.telegram_id}
                  type="button"
                  onClick={() => go(p)}
                  className="card pressable flex items-center justify-between gap-3 p-4 text-left"
                >
                  <span className="font-semibold">{p.name}</span>
                  <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs text-brand-700">
                    ID {p.telegram_id}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )
      })}

      {personas.data && <OtherPerson />}

      <section className="card flex flex-col gap-2 p-5 text-sm text-ink-soft">
        <p className="font-bold text-ink">Nimani sinab ko‘rish mumkin</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            Koreys o‘quvchisi (Dilnoza): interfeys 한국어 / O‘zbekcha, koreyscha mashqlar, marafon,
            reyting.
          </li>
          <li>
            Hangeul ustozi: Til va bo‘limlar, Extra Practice, Marafonlar, Resurslar, To‘lovlar.
          </li>
          <li>
            Egasi: To‘lovlar konsoli → chekni tasdiqlash, “vaqtni oldinga surish”, maktab yaratish.
          </li>
          <li>Anna (Deutsch): obuna to‘xtatilgan — “Ilova vaqtincha to‘xtatilgan” oynasi.</li>
          <li>
            Test kartalar: 8600 0000 0000 0001 (muvaffaqiyatli), …0002 (mablag‘ yetarli emas).
          </li>
        </ul>
      </section>
    </div>
  )
}
