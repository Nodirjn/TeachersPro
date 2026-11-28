import { useEffect } from 'react'

import { useSchool } from '@/api/hooks'
import { applyBrand } from '@/lib/brand'

/** Paints the app in the school's colour once the school info is known. */
export function BrandTheme() {
  const { school } = useSchool()
  const color = school?.brand_color
  useEffect(() => {
    if (color) applyBrand(color)
  }, [color])
  return null
}
