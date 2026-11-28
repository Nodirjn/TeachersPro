import { ErrorState, Skeleton } from '@/components/ui'

import { useAdminT } from './i18n'
import { PageTitle } from './OverviewPage'
import { useLeads } from './saasApi'

const AUDIENCE_ICON = { tutor: '🧑‍🏫', center: '🏫', university: '🎓' } as const

/** Owners: everyone who signed up on the public page, and the school it created. */
export function LeadsPage({ owner }: { owner: boolean }) {
  const { t } = useAdminT()
  const leads = useLeads(owner)
  if (!owner) return null
  if (leads.error) return <ErrorState error={leads.error} onRetry={() => void leads.refetch()} />
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <PageTitle title={t('leads.title')} sub={t('leads.sub')} />
      {leads.isPending ? (
        <Skeleton className="h-40" />
      ) : leads.data.length === 0 ? (
        <p className="card p-5 text-sm text-ink-soft">{t('leads.none')}</p>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink-soft">
                <th className="p-3">{t('leads.who')}</th>
                <th className="p-3">{t('leads.organisation')}</th>
                <th className="p-3">{t('leads.students')}</th>
                <th className="p-3">{t('leads.contact')}</th>
                <th className="p-3">{t('leads.result')}</th>
                <th className="p-3">{t('leads.when')}</th>
              </tr>
            </thead>
            <tbody>
              {leads.data.map((l) => (
                <tr key={l.id} className="border-b border-line/60 last:border-0">
                  <td className="p-3">
                    <b>
                      {AUDIENCE_ICON[l.audience]} {l.name}
                    </b>
                    <span className="block text-xs text-ink-soft">
                      {t(`leads.audience.${l.audience}`)} · ID {l.telegram_id ?? '—'}
                    </span>
                  </td>
                  <td className="p-3">{l.organisation}</td>
                  <td className="p-3">{l.students || '—'}</td>
                  <td className="p-3">{l.contact || '—'}</td>
                  <td className="p-3">
                    {l.school_id ? (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-700">
                        {t('leads.created', { id: l.school_id })}
                      </span>
                    ) : (
                      <span className="text-xs text-rose-600">{l.note || '—'}</span>
                    )}
                  </td>
                  <td className="p-3 text-xs text-ink-soft">
                    {l.created_at ? new Date(l.created_at).toLocaleString() : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
