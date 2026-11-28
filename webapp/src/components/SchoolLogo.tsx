import clsx from 'clsx'
import { GraduationCap } from 'lucide-react'

/** The school's logo, or the graduation cap on the brand gradient. */
export function SchoolLogo({ src, className }: { src: string | null; className?: string }) {
  if (src)
    return (
      <img
        src={`${import.meta.env.VITE_API_URL ?? ''}${src}`}
        alt=""
        className={clsx('rounded-xl bg-surface object-cover', className ?? 'size-9')}
      />
    )
  return (
    <span
      className={clsx(
        'grid place-items-center rounded-xl bg-gradient-to-br from-brand-400 to-brand-700 text-white',
        className ?? 'size-9',
      )}
    >
      <GraduationCap size={20} />
    </span>
  )
}
