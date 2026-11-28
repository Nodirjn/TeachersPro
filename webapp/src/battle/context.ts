import { createContext, useContext } from 'react'

import type { useBattleConnection } from './useBattle'

export type Battle = ReturnType<typeof useBattleConnection>

export const BattleContext = createContext<Battle | null>(null)

export function useBattle(): Battle {
  const value = useContext(BattleContext)
  if (!value) throw new Error('useBattle must be used inside BattleProvider')
  return value
}
