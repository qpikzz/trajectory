import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { chatErrorKey, listChats, type ChatList, type ChatSummary } from './chat-api'

interface ChatsContextValue {
  data: ChatList | null
  loading: boolean
  error: string
  ensureLoaded: () => void
  reload: () => void
  addChat: (chat: ChatSummary) => void
  updateChat: (chat: ChatSummary) => void
}

const ChatsContext = createContext<ChatsContextValue | null>(null)

export function ChatsProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<ChatList | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [active, setActive] = useState(false)
  const [revision, setRevision] = useState(0)

  const ensureLoaded = useCallback(() => {
    setActive(true)
  }, [])

  const reload = useCallback(() => {
    setActive(true)
    setRevision((value) => value + 1)
  }, [])

  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    setLoading(true)
    setError('')
    listChats(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setData(result)
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setError(chatErrorKey(failure))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [active, revision])

  const addChat = useCallback((chat: ChatSummary) => {
    setData((previous) => previous
      ? {
          ...previous,
          chats: [chat, ...previous.chats.filter((item) => item.id !== chat.id)],
        }
      : previous)
  }, [])

  const updateChat = useCallback((chat: ChatSummary) => {
    setData((previous) => previous
      ? {
          ...previous,
          chats: previous.chats.map((item) => item.id === chat.id ? { ...item, ...chat } : item),
        }
      : previous)
  }, [])

  const value = useMemo(
    () => ({ data, loading, error, ensureLoaded, reload, addChat, updateChat }),
    [addChat, data, ensureLoaded, error, loading, reload, updateChat],
  )

  return <ChatsContext.Provider value={value}>{children}</ChatsContext.Provider>
}

export function useChats(): ChatsContextValue {
  const context = useContext(ChatsContext)
  if (!context) {
    throw new Error('useChats must be used inside ChatsProvider')
  }
  return context
}

export function useOptionalChats(): ChatsContextValue | null {
  return useContext(ChatsContext)
}
