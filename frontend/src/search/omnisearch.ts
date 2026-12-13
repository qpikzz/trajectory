import { routeDefinitions } from '../app/route-policy'
import { getMessages, listChats } from '../pages/chat/chat-api'
import { searchNotes, type NoteSearchItem } from '../pages/app/storage-api'
import { notePath } from '../pages/app/note-path'

export type SearchKind = 'catalog' | 'note' | 'chat'

export interface SearchHit {
  id: string
  kind: SearchKind
  title: string
  subtitle?: string
  path: string
}

const catalogIds = new Set([
  'home',
  'chat',
  'storage',
  'notes',
  'schedule',
  'progress',
  'subjects',
  'knowledgeCheck',
  'import',
  'achievements',
  'profile',
  'settings',
  'plans',
])

function normalize(value: string) {
  return value.trim().toLocaleLowerCase()
}

function noteHit(note: NoteSearchItem): SearchHit {
  return {
    id: `note-${note.id}`,
    kind: 'note',
    title: note.title,
    subtitle: note.snippet,
    path: notePath(note.id),
  }
}

export async function searchApp(
  query: string,
  translate: (key: string) => string,
  signal: AbortSignal,
): Promise<SearchHit[]> {
  const needle = normalize(query)
  if (needle.length < 2) return []

  const catalog: SearchHit[] = routeDefinitions
    .filter((route) => catalogIds.has(route.id))
    .map((route) => ({ route, title: translate(route.labelKey) }))
    .filter(({ title }) => normalize(title).includes(needle))
    .map(({ route, title }) => ({
      id: `catalog-${route.id}`,
      kind: 'catalog' as const,
      title,
      path: route.path,
    }))

  const [notesResult, chatsResult] = await Promise.allSettled([
    searchNotes(needle, signal),
    listChats(signal),
  ])

  if (signal.aborted) return []

  const notes = notesResult.status === 'fulfilled'
    ? notesResult.value.items.map(noteHit)
    : []

  const chats: SearchHit[] = []
  if (chatsResult.status === 'fulfilled') {
    const data = chatsResult.value
    const candidates = [
      {
        id: data.mentor_chat.id,
        name: translate(data.mentor_chat.name_key),
        path: '/chat',
      },
      ...data.chats.map((chat) => ({
        id: chat.id,
        name: chat.name ?? translate('chat.untitled'),
        path: `/chat?chat=${encodeURIComponent(chat.id)}`,
      })),
    ]

    for (const chat of candidates) {
      const titleMatch = normalize(chat.name).includes(needle)
      if (titleMatch) {
        chats.push({
          id: `chat-${chat.id}`,
          kind: 'chat',
          title: chat.name,
          path: chat.path,
        })
      }
    }

    const messageChecks = await Promise.allSettled(
      candidates.slice(0, 5).map(async (chat) => {
        const history = await getMessages(chat.id, signal)
        const message = history.messages.find((item) =>
          normalize(item.content).includes(needle),
        )
        return message ? { chat, message } : null
      }),
    )

    if (signal.aborted) return []

    messageChecks.forEach((result) => {
      if (result.status !== 'fulfilled' || !result.value) return
      const { chat, message } = result.value
      const id = `chat-${chat.id}`
      if (chats.some((hit) => hit.id === id)) return
      chats.push({
        id,
        kind: 'chat',
        title: chat.name,
        subtitle: message.content.slice(0, 140),
        path: chat.path,
      })
    })
  }

  return [...catalog, ...notes, ...chats]
}
