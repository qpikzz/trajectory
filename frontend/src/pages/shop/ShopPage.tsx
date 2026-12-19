import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Card, EmptyState, Modal, Skeleton } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { ApiError } from '../../lib/api'
import { getShop, purchase, type ShopItem, type ShopType } from './api'

const types: Array<ShopType | 'all'> = ['all', 'theme', 'background', 'frame']

function withBalance(items: ShopItem[], balance: number, purchasedId: string): ShopItem[] {
  return items.map((item) => {
    if (item.id === purchasedId) return { ...item, owned: true, availability: 'owned' }
    if (item.owned) return item
    if (item.plan_exclusive) return item
    if (item.coin_price === null) return item
    return { ...item, availability: item.coin_price <= balance ? 'available' : 'insufficient_funds' }
  })
}

export function ShopPage() {
  const { t } = useI18n()
  const [data, setData] = useState<Awaited<ReturnType<typeof getShop>> | null>(null)
  const [filter, setFilter] = useState<ShopType | 'all'>('all')
  const [selected, setSelected] = useState<ShopItem | null>(null)
  const [pendingKey, setPendingKey] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    getShop(controller.signal)
      .then(setData)
      .catch(() => {
        if (!controller.signal.aborted) setError(t('shop.errors.load'))
      })
    return () => controller.abort()
  }, [t])

  const items = useMemo(
    () => data?.catalog.filter((item) => filter === 'all' || item.item_type === filter) ?? [],
    [data, filter],
  )

  const closeConfirm = useCallback(() => {
    setSelected(null)
    setPendingKey(null)
  }, [])

  function openConfirm(item: ShopItem) {
    setSelected(item)
    setPendingKey(crypto.randomUUID())
    setError('')
    setNotice('')
  }

  async function buy() {
    if (!selected || !data || !pendingKey) return
    setBusy(true)
    setError('')
    try {
      const result = await purchase(selected.id, pendingKey, new AbortController().signal)
      setData({
        ...data,
        wallet: { balance: result.balance },
        catalog: withBalance(data.catalog, result.balance, selected.id),
      })
      setSelected(null)
      setPendingKey(null)
      setNotice(t('shop.success'))
    } catch (failure) {
      setError(
        failure instanceof ApiError && failure.code === 'WALLET_INSUFFICIENT_FUNDS'
          ? t('shop.errors.insufficient')
          : t('shop.errors.purchase'),
      )
    } finally {
      setBusy(false)
    }
  }

  if (!data && !error) {
    return <div className="study-page space-y-5"><Skeleton className="h-16 w-full" /><Skeleton className="h-72 w-full" /></div>
  }
  if (error && !data) {
    return <Card className="study-page study-panel"><EmptyState title={t('shop.errors.title')} description={error} titleLevel="h1" /></Card>
  }

  return <div className="study-page space-y-5">
    <header className="study-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="type-h1 text-ink">{t('app.sections.shop')}</h1>
          <p className="type-body-sm text-ink-2">{t('shop.description')}</p>
        </div>
        <strong className="type-h2">{data!.wallet.balance} {t('shop.coins')}</strong>
      </div>
    </header>
    <Card className="study-panel flex flex-wrap gap-2">
      {types.map((type) => <Button key={type} size="sm" variant={filter === type ? 'primary' : 'secondary'} onClick={() => setFilter(type)}>{t(`shop.filters.${type}`)}</Button>)}
    </Card>
    {notice && <p role="status" className="type-body-sm text-teal-700">{notice}</p>}
    {error && <p role="alert" className="type-body-sm text-error">{error}</p>}
    <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label={t('shop.catalog')}>
      {items.length === 0
        ? <Card className="study-panel sm:col-span-2 lg:col-span-3"><EmptyState title={t('shop.empty')} description={t('shop.emptyDescription')} /></Card>
        : items.map((item) => <ShopCard key={item.id} item={item} onBuy={() => openConfirm(item)} />)}
    </section>
    <Modal
      open={selected !== null}
      onClose={closeConfirm}
      title={t('shop.confirm.title')}
      footer={
        <>
          <Button variant="secondary" onClick={closeConfirm}>{t('shop.confirm.cancel')}</Button>
          <Button disabled={busy} onClick={() => void buy()}>{t('shop.confirm.buy')}</Button>
        </>
      }
    >
      {selected && <p>{t('shop.confirm.message', { name: t(selected.name_key), price: selected.coin_price ?? 0 })}</p>}
    </Modal>
  </div>
}

function ShopCard({ item, onBuy }: { item: ShopItem; onBuy: () => void }) {
  const { t } = useI18n()
  const unavailable = item.availability !== 'available'
  const status = item.owned
    ? t('shop.status.owned')
    : item.plan_exclusive
      ? t('shop.status.plan', { plan: item.plan_exclusive })
      : unavailable
        ? t(`shop.status.${item.availability}`)
        : t('shop.status.price', { price: item.coin_price ?? 0 })
  return <Card className="study-panel flex min-h-52 flex-col gap-3">
    <h2 className="type-h3">{t(item.name_key)}</h2>
    <p className="type-body-sm text-ink-2">{t(item.description_key)}</p>
    <p className="type-caption">{status}</p>
    <Button className="mt-auto" disabled={unavailable} onClick={onBuy}>
      {item.owned ? t('shop.status.owned') : unavailable ? t(`shop.status.${item.availability}`) : t('shop.actions.buy')}
    </Button>
  </Card>
}
