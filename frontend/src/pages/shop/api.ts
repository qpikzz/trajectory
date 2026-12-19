import { clearCsrfToken, prepareAuth } from '../../auth/api'
import { ApiError, apiRequest, readJson } from '../../lib/api'

export type ShopType = 'theme' | 'background' | 'frame'
export interface ShopItem { id: string; item_type: ShopType; name_key: string; description_key: string; asset_key: string; profile_asset_id: string | null; coin_price: number | null; plan_exclusive: 'plus' | 'pro' | null; availability: 'owned' | 'locked_plan' | 'insufficient_funds' | 'available'; owned: boolean }
export interface OwnedItem { item_id: string; item_type: ShopType; profile_asset_id: string | null; acquired_at: string; active: boolean }

export async function getShop(signal: AbortSignal) {
  const [wallet, catalog, owned] = await Promise.all([
    apiRequest('/wallet', { signal }).then(readJson<{ balance: number }>) ,
    apiRequest('/wallet/catalog', { signal }).then(readJson<{ items: ShopItem[] }>),
    apiRequest('/wallet/owned', { signal }).then(readJson<{ items: OwnedItem[] }>),
  ])
  return { wallet, catalog: catalog.items, owned: owned.items }
}

export async function purchase(itemId: string, key: string, signal: AbortSignal) {
  const send = async () => apiRequest('/wallet/purchases', { method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key, 'X-CSRF-Token': await prepareAuth() }, body: JSON.stringify({ item_id: itemId }) }).then(readJson<{ balance: number; owned: boolean }> )
  try { return await send() } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'CSRF_INVALID') throw error
    clearCsrfToken(); return send()
  }
}
