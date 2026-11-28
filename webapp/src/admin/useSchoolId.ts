import { useParams } from 'react-router-dom'

/** The school (teacher) chosen in the admin panel URL: /admin/s/:school/… */
export function useSchoolId(): number {
  return Number(useParams().school)
}
