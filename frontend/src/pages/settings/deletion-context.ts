import { createContext } from 'react'
import type { Deletion } from './api'

export const DeletionContext = createContext<{
  available: boolean
  schedule: (job: Deletion) => void
}>({ available: false, schedule: () => undefined })
