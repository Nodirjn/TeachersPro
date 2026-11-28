import { Sparkles } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { PageHeader } from '@/components/layout'
import { EmptyState } from '@/components/ui'

export function ComingSoonPage() {
  const { t } = useTranslation()
  return (
    <div>
      <PageHeader title={t('soon.title')} />
      <EmptyState icon={Sparkles} title={t('soon.title')} text={t('soon.text')} />
    </div>
  )
}
