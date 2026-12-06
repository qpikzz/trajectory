const noteRoute = /^\/notes\/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i

export function noteIdFromPath(path: string) {
  return noteRoute.exec(path)?.[1] ?? null
}

export const notePath = (id: string) => `/notes/${id}`
