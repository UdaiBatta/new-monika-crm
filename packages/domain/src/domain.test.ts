import { describe, expect, it } from 'vitest'
import { FrappeClient, type Transport } from '@monika/api-client'
import { customerSpec, listCustomers, orderByClause, stockForItems, loadDashboard } from './index'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

function clientFor(handler: (url: string) => Response) {
  const calls: string[] = []
  const transport: Transport = async (url) => {
    calls.push(decodeURIComponent(url))
    return handler(url)
  }
  return { client: new FrappeClient({ baseUrl: 'http://x', transport }), calls }
}

const row = { name: 'C1', customer_name: 'Alpha', modified: '2026-10-19 10:00:00' }

describe('list queries', () => {
  it('only lets whitelisted fields reach order_by', () => {
    expect(orderByClause(customerSpec, { field: 'customer_name', dir: 'asc' })).toBe('customer_name asc')
    expect(orderByClause(customerSpec, { field: 'name; drop table', dir: 'asc' })).toBe('modified desc')
    expect(orderByClause(customerSpec)).toBe('modified desc')
  })

  it('searches several fields at once, pages from 1 and returns the total', async () => {
    const { client, calls } = clientFor((url) => (decodeURIComponent(url).includes('"COUNT"') ? json(200, { data: [{ total: 42 }] }) : json(200, { data: [row] })))
    const page = await listCustomers(client, { search: 'alp', page: 3, pageSize: 20 })
    expect(page).toMatchObject({ total: 42, page: 3, pageSize: 20 })
    const listCall = calls.find((c) => !c.includes('"COUNT"'))!
    expect(listCall).toContain('limit_start=40')
    expect(listCall).toContain('%alp%')
    expect(listCall).toContain('"customer_name","like"')
  })

  it('refuses records that do not match what the app expects', async () => {
    const { client } = clientFor((url) => (decodeURIComponent(url).includes('"COUNT"') ? json(200, { data: [{ total: 1 }] }) : json(200, { data: [{ name: 'C1' }] })))
    await expect(listCustomers(client, { page: 1, pageSize: 20 })).rejects.toMatchObject({ code: 'invalid_response' })
  })
})

describe('stock', () => {
  it('adds up stock across warehouses and gives zero to items with no stock rows', async () => {
    const { client } = clientFor(() =>
      json(200, { data: [{ item_code: 'A', actual_qty: 3, reserved_qty: 1 }, { item_code: 'A', actual_qty: 2, reserved_qty: 0 }] }),
    )
    expect(await stockForItems(client, ['A', 'B'])).toEqual({ A: { onHand: 5, reserved: 1 }, B: { onHand: 0, reserved: 0 } })
  })
})

describe('dashboard', () => {
  it('keeps going when one figure is forbidden', async () => {
    const { client } = clientFor((url) => {
      if (url.includes('Bin')) return json(403, { exc_type: 'PermissionError' })
      if (url.includes('Sales%20Invoice')) return json(200, { data: [{ total: 27100 }] })
      if (url.includes('get_count')) return json(200, { message: 5 })
      return json(200, { data: [{ total: 9 }] })
    })
    const d = await loadDashboard(client)
    expect(d.customers).toEqual({ ok: true, value: 5 })
    expect(d.receivables).toEqual({ ok: true, value: 27100 })
    expect(d.unitsOnHand).toMatchObject({ ok: false, error: { code: 'forbidden' } })
  })
})
