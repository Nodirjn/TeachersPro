import { useInfiniteQuery } from '@tanstack/react-query'

import { Button, ErrorState, Skeleton } from '@/components/ui'
import { api } from '@/lib/api'

import { ago, type AuditItem } from './api'
import { PageTitle } from './OverviewPage'
import { useSchoolId } from './useSchoolId'

const ICON: Record<string, string> = {
  access: '🔑',
  course: '📚',
  course_request: '📨',
  class: '🏫',
  announcement: '📣',
  speaking: '🎤',
  gym: '🏋️',
  settings: '⚙️',
  branding: '🎨',
  teacher: '👩‍🏫',
  reading: '📖',
  content: '✏️',
}

export function AuditPage({ owner }: { owner: boolean }) {
  const schoolId = useSchoolId()
  const query = useInfiniteQuery({
    queryKey: ['admin', 'school', schoolId, 'audit'],
    queryFn: ({ pageParam }) =>
      api<{ items: AuditItem[]; next: number | null }>(
        `/admin/audit?school_id=${schoolId}${pageParam ? `&before=${pageParam}` : ''}`,
      ),
    initialPageParam: 0,
    getNextPageParam: (last) => last.next ?? undefined,
  })
  if (query.isPending) return <Skeleton className="h-96" />
  if (query.error) return <ErrorState error={query.error} onRetry={query.refetch} />
  const items = query.data.pages.flatMap((p) => p.items)
  return (
    <div>
      <PageTitle
        title="Faoliyat tarixi"
        sub={
          owner
            ? 'Bu maktab adminlari panelda nima qilgani. Boshqa maktabni yuqoridagi ro‘yxatdan tanlang.'
            : 'Siz va yordamchilaringiz panelda nima qilgani.'
        }
      />
      {items.length === 0 ? (
        <p className="card p-5 text-sm text-ink-soft">Hali hech narsa qilinmagan.</p>
      ) : (
        <ul className="card divide-y divide-line">
          {items.map((i) => (
            <li key={i.id} className="flex items-start gap-3 px-4 py-3 text-sm">
              <span className="text-lg leading-none">{ICON[i.action.split('.')[0]] ?? '•'}</span>
              <span className="min-w-0 flex-1">
                <span className="font-bold">{i.label}</span>
                {i.summary && <span className="block break-words text-ink-soft">{i.summary}</span>}
              </span>
              <span className="shrink-0 text-right text-xs text-ink-soft">
                <span className="block font-semibold text-ink">{i.actor}</span>
                <span title={new Date(i.at).toLocaleString('uz-UZ')}>{ago(i.at)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {query.hasNextPage && (
        <Button
          variant="soft"
          className="mx-auto mt-4 w-auto"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          Yana ko‘rsatish
        </Button>
      )}
    </div>
  )
}
