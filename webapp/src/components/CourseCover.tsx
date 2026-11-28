import clsx from 'clsx'

export function CourseCover({
  src,
  title,
  className,
}: {
  src: string | null
  title: string
  className?: string
}) {
  if (src) {
    return (
      <img src={src} alt="" className={clsx('rounded-xl object-cover shadow-card', className)} />
    )
  }
  return (
    <div
      className={clsx(
        'grid place-items-center rounded-xl bg-gradient-to-br from-brand-400 to-brand-700 p-2 text-center text-xs font-bold text-white',
        className,
      )}
    >
      {title}
    </div>
  )
}
