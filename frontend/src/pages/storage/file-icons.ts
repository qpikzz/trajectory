import type { IconName } from '../../components/ui/Icon'

export type FileIconId =
  | 'fileText'
  | 'notes'
  | 'book'
  | 'flask'
  | 'calculator'
  | 'globe'
  | 'code'
  | 'palette'
  | 'music'
  | 'atom'
  | 'star'
  | 'crown'
  | 'rocket'
  | 'gem'
  | 'flame'

export interface FileIconDefinition {
  id: FileIconId
  icon: IconName
  labelKey: string
  price?: number
}

export const BASE_FILE_ICONS: FileIconDefinition[] = [
  { id: 'fileText', icon: 'fileText', labelKey: 'storage.icons.item.fileText' },
  { id: 'notes', icon: 'notes', labelKey: 'storage.icons.item.notes' },
  { id: 'book', icon: 'subjects', labelKey: 'storage.icons.item.book' },
  { id: 'flask', icon: 'flask', labelKey: 'storage.icons.item.flask' },
  { id: 'calculator', icon: 'calculator', labelKey: 'storage.icons.item.calculator' },
  { id: 'globe', icon: 'globe', labelKey: 'storage.icons.item.globe' },
  { id: 'code', icon: 'code', labelKey: 'storage.icons.item.code' },
  { id: 'palette', icon: 'palette', labelKey: 'storage.icons.item.palette' },
  { id: 'music', icon: 'music', labelKey: 'storage.icons.item.music' },
  { id: 'atom', icon: 'atom', labelKey: 'storage.icons.item.atom' },
]

export const PREMIUM_FILE_ICONS: FileIconDefinition[] = [
  { id: 'star', icon: 'star', labelKey: 'storage.icons.item.star', price: 30 },
  { id: 'crown', icon: 'crown', labelKey: 'storage.icons.item.crown', price: 45 },
  { id: 'rocket', icon: 'rocket', labelKey: 'storage.icons.item.rocket', price: 60 },
  { id: 'gem', icon: 'gem', labelKey: 'storage.icons.item.gem', price: 75 },
  { id: 'flame', icon: 'flame', labelKey: 'storage.icons.item.flame', price: 90 },
]

export const FILE_ICONS = [...BASE_FILE_ICONS, ...PREMIUM_FILE_ICONS]

const iconIds = new Set<FileIconId>(FILE_ICONS.map((item) => item.id))
const iconNames = new Map<FileIconId, IconName>(FILE_ICONS.map((item) => [item.id, item.icon]))

export function isFileIconId(value: unknown): value is FileIconId {
  return typeof value === 'string' && iconIds.has(value as FileIconId)
}

export function fileIconName(
  id: FileIconId | null | undefined,
  kind: 'folder' | 'note' | 'document',
): IconName {
  if (id && iconNames.has(id)) return iconNames.get(id) ?? 'fileText'
  if (kind === 'folder') return 'folder'
  if (kind === 'note') return 'notes'
  return 'fileText'
}

export function fileIconOption(id: FileIconId | null | undefined) {
  return FILE_ICONS.find((item) => item.id === id) ?? null
}
