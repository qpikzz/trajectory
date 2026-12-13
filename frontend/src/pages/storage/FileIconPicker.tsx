import { useState } from 'react'
import { Button, Icon, Modal } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'
import {
  BASE_FILE_ICONS,
  PREMIUM_FILE_ICONS,
  fileIconName,
  isFileIconId,
  type FileIconDefinition,
  type FileIconId,
} from './file-icons'

const SHOP_KEY = 'trajectory.storage.icon-shop.v1'
const START_BALANCE = 200

interface IconShopState {
  balance: number
  owned: FileIconId[]
}

function readShop(): IconShopState {
  if (typeof window === 'undefined') return { balance: START_BALANCE, owned: [] }
  try {
    const raw = window.localStorage.getItem(SHOP_KEY)
    if (!raw) return { balance: START_BALANCE, owned: [] }
    const parsed = JSON.parse(raw) as Partial<IconShopState>
    const balance = typeof parsed.balance === 'number' && Number.isFinite(parsed.balance)
      ? Math.max(0, Math.floor(parsed.balance))
      : START_BALANCE
    const owned = Array.isArray(parsed.owned)
      ? parsed.owned.filter((id): id is FileIconId =>
          isFileIconId(id) && PREMIUM_FILE_ICONS.some((item) => item.id === id))
      : []
    return { balance, owned: [...new Set(owned)] }
  } catch {
    return { balance: START_BALANCE, owned: [] }
  }
}

function writeShop(state: IconShopState) {
  try {
    window.localStorage.setItem(SHOP_KEY, JSON.stringify(state))
  } catch {
    return
  }
}

export function FileIconPicker({ value, onChange }: {
  value: FileIconId
  onChange: (id: FileIconId) => void
}) {
  const { t } = useI18n()
  const [shop, setShop] = useState<IconShopState>(() => readShop())
  const [pending, setPending] = useState<FileIconDefinition | null>(null)
  const owns = (id: FileIconId) => shop.owned.includes(id)

  const choose = (option: FileIconDefinition) => {
    if (!option.price || owns(option.id)) {
      onChange(option.id)
      return
    }
    setPending(option)
  }

  const buy = () => {
    if (!pending?.price || shop.balance < pending.price) return
    const next: IconShopState = {
      balance: shop.balance - pending.price,
      owned: owns(pending.id) ? shop.owned : [...shop.owned, pending.id],
    }
    setShop(next)
    writeShop(next)
    onChange(pending.id)
    setPending(null)
  }

  const renderIcon = (option: FileIconDefinition, premium: boolean) => {
    const selected = value === option.id
    const owned = !premium || owns(option.id)
    const name = t(option.labelKey)
    const label = owned ? name : t('storage.icons.priceLabel', { name, count: option.price ?? 0 })
    return (
      <button
        key={option.id}
        type="button"
        aria-label={label}
        aria-pressed={selected}
        title={label}
        onClick={() => choose(option)}
        className={cn(
          'focus-ring flex flex-col items-center justify-center gap-0.5 rounded-sm border type-caption',
          premium ? 'min-h-14 px-1' : 'min-h-11 px-1',
          selected
            ? 'border-teal-500 bg-teal-100 text-teal-500'
            : 'border-border bg-surface text-ink-2 hover:bg-teal-100 hover:text-teal-500',
        )}
      >
        <Icon name={fileIconName(option.id, 'document')} size={20} />
        {premium ? (
          <span className={cn('flex items-center gap-0.5', owned ? 'text-ink-muted' : 'text-coin')}>
            {owned ? t('storage.icons.owned') : <><Icon name="coins" size={16} />{option.price}</>}
          </span>
        ) : null}
      </button>
    )
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="type-body-sm font-medium text-ink">{t('storage.icons.title')}</p>
        <span className="flex items-center gap-1 type-caption text-coin">
          <Icon name="coins" size={16} />
          {t('storage.icons.balance', { count: shop.balance })}
        </span>
      </div>
      <p className="type-caption text-ink-muted">{t('storage.icons.hint')}</p>
      <div role="group" aria-label={t('storage.icons.base')} className="grid grid-cols-5 gap-1">
        {BASE_FILE_ICONS.map((option) => renderIcon(option, false))}
      </div>
      <div role="group" aria-label={t('storage.icons.premium')} className="grid grid-cols-5 gap-1">
        {PREMIUM_FILE_ICONS.map((option) => renderIcon(option, true))}
      </div>
      <Modal
        open={Boolean(pending)}
        onClose={() => setPending(null)}
        title={t('storage.icons.purchaseTitle')}
      >
        {pending ? (
          <div className="space-y-4">
            <p>{t('storage.icons.purchaseConfirm', {
              name: t(pending.labelKey),
              count: pending.price ?? 0,
            })}</p>
            <p className="type-body-sm text-ink-2">
              {t('storage.icons.balance', { count: shop.balance })}
            </p>
            {shop.balance < (pending.price ?? 0) ? (
              <p role="alert" className="type-body-sm text-error">{t('storage.icons.insufficient')}</p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button disabled={shop.balance < (pending.price ?? 0)} onClick={buy}>
                {t('storage.icons.buy')}
              </Button>
              <Button variant="ghost" onClick={() => setPending(null)}>{t('storage.cancel')}</Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  )
}
