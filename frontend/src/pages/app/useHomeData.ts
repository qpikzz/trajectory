import { useCallback, useEffect, useRef, useState } from 'react'
import {
  DEFAULT_TIME_ZONE,
  getHomePlan,
  getHomeWeek,
  getKnowledgeTopics,
  getPlanActual,
  getRecentNotes,
  getProfile,
  getStatsSummary,
  getSummary,
  getUsage,
  getWallet,
  isMissingEndpoint,
  listChats,
  listSubjects,
  todayInTimeZone,
  weekRange,
} from './home-api'

export type QueryStatus = 'loading' | 'ready' | 'error' | 'unavailable'

export interface QueryState<T> {
  status: QueryStatus
  data: T | null
  retry: () => void
  refreshed: boolean
}

function useQuery<T>(
  loader: (signal: AbortSignal) => Promise<T>,
  deps: string[],
  unavailableOn404 = false,
): QueryState<T> {
  const loaderRef = useRef(loader)
  loaderRef.current = loader
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<{ status: QueryStatus; data: T | null }>({
    status: 'loading',
    data: null,
  })
  const [refreshed, setRefreshed] = useState(false)
  const key = deps.join('|')

  useEffect(() => {
    const controller = new AbortController()
    setState((previous) =>
      previous.data === null
        ? { status: 'loading', data: null }
        : previous,
    )
    loaderRef.current(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ status: 'ready', data })
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        setState({
          status:
            unavailableOn404 && isMissingEndpoint(error)
              ? 'unavailable'
              : 'error',
          data: null,
        })
      })
    return () => controller.abort()
  }, [attempt, key, unavailableOn404])

  const retry = useCallback(() => {
    setRefreshed(true)
    setAttempt((value) => value + 1)
  }, [])

  return { ...state, retry, refreshed }
}

export function useHomeData() {
  const [today] = useState(() => todayInTimeZone(DEFAULT_TIME_ZONE))
  const [week] = useState(() => weekRange(today))
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') {
        setRevision((value) => value + 1)
      }
    }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])

  const profile = useQuery((signal) => getProfile(signal), [])
  const summary = useQuery((signal) => getSummary(signal), [])
  const wallet = useQuery((signal) => getWallet(signal), [], true)
  const stats = useQuery((signal) => getStatsSummary(signal), [today], true)
  const actual = useQuery(
    (signal) => getPlanActual(week.start, week.end, signal),
    [week.start, week.end],
    true,
  )
  const usage = useQuery((signal) => getUsage(signal), [])
  const plan = useQuery(
    (signal) => getHomePlan(week.start, week.end, signal),
    [week.start, week.end, String(revision)],
  )
  const schedule = useQuery(
    (signal) => getHomeWeek(week.start, week.end, signal),
    [week.start, week.end, String(revision)],
  )
  const subjects = useQuery((signal) => listSubjects(signal), [])
  const note = useQuery((signal) => getRecentNotes(signal), [])
  const chats = useQuery((signal) => listChats(signal), [])
  const knowledge = useQuery(
    (signal) => getKnowledgeTopics(signal),
    [],
    true,
  )

  return {
    today,
    week,
    profile,
    summary,
    wallet,
    stats,
    actual,
    usage,
    plan,
    schedule,
    subjects,
    note,
    chats,
    knowledge,
  }
}
