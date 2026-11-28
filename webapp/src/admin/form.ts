import { ApiError } from '@/lib/api'

export const field =
  'w-full rounded-2xl border-2 border-line bg-surface px-3.5 py-2.5 text-sm outline-none focus:border-brand-400'

export function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Xatolik, qayta urinib ko‘ring'
}
