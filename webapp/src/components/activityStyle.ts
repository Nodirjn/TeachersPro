import {
  BookOpen,
  FileText,
  Headphones,
  Layers,
  Mic,
  PenLine,
  Target,
  type LucideIcon,
} from 'lucide-react'

import type { ActivityKind } from '@/api/types'

export const ACTIVITY_STYLE: Record<ActivityKind, { icon: LucideIcon; tone: string }> = {
  vocabulary: { icon: BookOpen, tone: 'bg-brand-100 text-brand-600' },
  grammar: { icon: Layers, tone: 'bg-violet-100 text-violet-600' },
  reading: { icon: FileText, tone: 'bg-sky-100 text-sky-600' },
  listening: { icon: Headphones, tone: 'bg-pink-100 text-pink-600' },
  speaking: { icon: Mic, tone: 'bg-emerald-100 text-emerald-600' },
  writing: { icon: PenLine, tone: 'bg-amber-100 text-amber-600' },
  quiz: { icon: Target, tone: 'bg-fuchsia-100 text-fuchsia-600' },
  worksheet: { icon: FileText, tone: 'bg-rose-100 text-rose-500' },
}
