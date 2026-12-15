import type { Translate } from '../../i18n/catalog'
import type { NoteSummary } from '../app/storage-api'
import type { StorageNode } from './api'

export type Entry = { kind: 'note'; note: NoteSummary } | { kind: 'node'; node: StorageNode }

export function entryId(entry: Entry) {
  return entry.kind === 'note' ? entry.note.id : entry.node.id
}

export function entryLabel(entry: Entry, t: Translate) {
  return entry.kind === 'note'
    ? entry.note.title
    : entry.node.name ?? t(entry.node.name_key ?? 'storage.system.my_data')
}

export function entryKind(entry: Entry) {
  return entry.kind === 'note' ? 'note' : entry.node.kind
}
