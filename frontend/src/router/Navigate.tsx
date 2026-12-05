import { useEffect } from 'react'
import { useRouter } from './useRouter'

interface NavigateProps {
  to: string
  replace?: boolean
}

export function Navigate({ to, replace = true }: NavigateProps) {
  const { navigate } = useRouter()

  useEffect(() => {
    navigate(to, { replace })
  }, [navigate, replace, to])

  return null
}
