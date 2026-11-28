import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { BookOpenText } from 'lucide-react'

import { getAccessToken } from '@/lib/api'

/** A book's first page as its cover (the picture is fetched with the login token). */
export function BookCover({ path, className }: { path: string; className?: string }) {
  const query = useQuery({
    queryKey: ['cover', path],
    queryFn: async () => {
      const res = await fetch(`${import.meta.env.VITE_API_URL ?? ''}/api/v1${path}`, {
        headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` },
      })
      if (!res.ok) throw new Error('cover')
      return URL.createObjectURL(await res.blob())
    },
    staleTime: Infinity,
    gcTime: 60 * 60_000,
    retry: false,
  })
  return (
    <span
      className={clsx(
        'relative block shrink-0 overflow-hidden rounded-lg bg-gradient-to-br from-sky-400 to-brand-600 shadow-card ring-1 ring-black/5',
        className,
      )}
    >
      {query.data ? (
        <img src={query.data} alt="" className="h-full w-full object-cover object-top" />
      ) : (
        <span className="grid h-full w-full place-items-center text-white">
          <BookOpenText size={20} />
        </span>
      )}
    </span>
  )
}
