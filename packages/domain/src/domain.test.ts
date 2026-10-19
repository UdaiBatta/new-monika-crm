import { describe, expect, it } from 'vitest'
import { FrappeClient, type Transport } from '@monika/api-client'
import { customerSpec, readiness, parseSerials, validateEntries, saveQuotation, validateDraft, inr, listCustomers, loadOwnerDashboard, periodFor, inrCompact, lookupScanned, orderByClause, stockForItems, loadDashboard } from './index'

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

describe('scan lookup', () => {
  const serial = { name: 'SYN-VFD-00001', item_code: 'SYN-VFD-7K5', status: 'Active', warehouse: 'Stores - MTC' }
  const item = { name: 'SYN-VFD-7K5', item_code: 'SYN-VFD-7K5', item_name: 'VFD 7.5 kW', modified: '2026-10-19 10:00:00' }
  const routes = (url: string) => {
    const u = decodeURIComponent(url)
    if (u.includes('/Serial No')) return u.includes('"SYN-VFD-00001"') ? json(200, { data: [serial] }) : u.includes('FORBIDDEN') ? json(403, {}) : json(200, { data: [] })
    if (u.includes('/Bin')) return json(200, { data: [{ item_code: 'SYN-VFD-7K5', actual_qty: 3, reserved_qty: 0 }] })
    if (u.includes('/Item')) return u.includes('"SYN-VFD-7K5"') || u.includes('BARCODE1') ? json(200, { data: [item] }) : json(200, { data: [] })
    return json(404, {})
  }

  it('recognises a serial number and brings its item and stock', async () => {
    const { client, calls } = clientFor(routes)
    const r = await lookupScanned(client, ' SYN-VFD-00001 ')
    expect(r).toMatchObject({ kind: 'serial', serial: { name: 'SYN-VFD-00001' }, item: { item_code: 'SYN-VFD-7K5' }, stock: { onHand: 3 } })
    expect(calls.join('\n')).not.toContain('purchase_rate') // cost is never requested
  })

  it('falls back to an item code or an item barcode, then to "not found"', async () => {
    const { client } = clientFor(routes)
    expect(await lookupScanned(client, 'SYN-VFD-7K5')).toMatchObject({ kind: 'item' })
    expect(await lookupScanned(client, 'BARCODE1')).toMatchObject({ kind: 'item' })
    expect(await lookupScanned(client, 'nothing-like-this')).toEqual({ kind: 'none', code: 'nothing-like-this' })
    expect(await lookupScanned(client, '   ')).toEqual({ kind: 'none', code: '' })
  })

  it('reports a role without access instead of pretending the serial does not exist', async () => {
    const { client } = clientFor(routes)
    await expect(lookupScanned(client, 'FORBIDDEN')).rejects.toMatchObject({ code: 'forbidden' })
  })
})

describe('owner dashboard', () => {
  it('formats rupees the Indian way, in full and compact', () => {
    expect(inr(1234567.5)).toBe('₹12,34,567.50')
    expect(inr(100000)).toBe('₹1,00,000')
    expect(inr(-47100)).toBe('-₹47,100')
    expect(inrCompact(145512)).toBe('₹1.46 L')
    expect(inrCompact(51460000)).toBe('₹5.15 Cr')
    expect(inrCompact(999)).toBe('₹999')
  })

  it('builds periods from the local calendar date', () => {
    const now = new Date(2026, 9, 19, 23, 30) // late evening: must still be the 19th
    expect(periodFor('30d', now)).toEqual({ from: '2026-09-20', to: '2026-10-19', label: 'Last 30 days' })
    expect(periodFor('month', now).from).toBe('2026-10-01')
    expect(periodFor('quarter', now).from).toBe('2026-10-01')
    expect(periodFor('year', now).from).toBe('2026-01-01')
  })

  const routes = (url: string) => {
    const u = decodeURIComponent(url)
    if (u.includes('/Purchase Invoice')) return json(403, {})
    if (u.includes('get_count')) return json(200, { message: 4 })
    if (u.includes('/Sales Invoice') && u.includes('posting_date') && u.includes('group_by')) return json(200, { data: [{ posting_date: '2026-10-18', total: 1000, n: 1 }, { posting_date: '2026-10-19', total: 2500, n: 2 }] })
    if (u.includes('/Sales Invoice') && u.includes('posting_date')) return json(200, { data: [{ total: 2000 }] })
    if (u.includes('/Sales Invoice')) return json(200, { data: [{ customer: 'Alpha', due_date: '2026-10-19', outstanding_amount: 1000 }, { customer: 'Alpha', due_date: '2026-10-01', outstanding_amount: 500 }, { customer: 'Beta', due_date: '2026-07-01', outstanding_amount: 250 }, { customer: 'Gamma', due_date: '2026-11-30', outstanding_amount: 100 }] })
    if (u.includes('/CRM Lead') && u.includes('"source"')) return json(200, { data: [{ source: 'Website', n: 2 }, { source: null, n: 1 }] })
    if (u.includes('/CRM Lead') && u.includes('"status"')) return json(200, { data: [{ status: 'New', n: 1 }, { status: 'Qualified', n: 2 }] })
    if (u.includes('/CRM Lead')) return json(200, { data: [{ lead_owner: 'a@x', n: 3 }] })
    if (u.includes('/CRM Deal') && u.includes('deal_owner')) return json(200, { data: [{ deal_owner: 'a@x', n: 2 }] })
    if (u.includes('/CRM Deal')) return json(200, { data: [{ status: 'Negotiation', n: 1, value: 85000 }, { status: 'Demo/Making', n: 1, value: 120000 }] })
    if (u.includes('/Quotation') && u.includes('group_by=owner')) return json(200, { data: [{ owner: 'a@x', n: 2, value: 5000 }] })
    if (u.includes('/Quotation')) return json(200, { data: [{ status: 'Open', n: 1, value: 74600 }, { status: 'Ordered', n: 1, value: 74600 }] })
    if (u.includes('/Sales Order')) return json(200, { data: [{ name: 'SO-1', customer: 'Alpha', grand_total: 1000, per_delivered: 50, delivery_date: '2026-11-01', status: 'To Deliver and Bill' }, { name: 'SO-2', customer: 'Beta', grand_total: 400, per_delivered: 0, delivery_date: null, status: 'To Deliver and Bill' }] })
    if (u.includes('/Payment Entry')) return json(200, { data: [{ total: 20000, n: 1 }] })
    if (u.includes('/Purchase Order')) return json(200, { data: [{ value: 151600, n: 1 }] })
    if (u.includes('/Bin') && u.includes('group_by')) return json(200, { data: [{ item_code: 'A', onHand: 3, reserved: 17, projected: -14 }, { item_code: 'B', onHand: 8, reserved: 0, projected: 8 }] })
    if (u.includes('/Bin')) return json(200, { data: [{ units: 11, value: 69008, reserved: 17 }] })
    if (/\/(Delivery Note|Item|Sales Order)\b/.test(u)) return json(200, { data: [] })
    return json(404, {})
  }

  it('computes every section from the records, with definitions that hold', async () => {
    const { client } = clientFor(routes)
    const now = new Date(2026, 9, 19, 12, 0)
    const d = await loadOwnerDashboard(client, periodFor('30d', now), now)
    expect(d.sales).toEqual({ ok: true, value: { total: 3500, invoices: 3, previousTotal: 2000, daily: [{ date: '2026-10-18', total: 1000 }, { date: '2026-10-19', total: 2500 }] } })
    expect(d.enquiries).toMatchObject({ ok: true, value: { total: 3, bySource: [{ source: 'Website', count: 2 }, { source: 'Not recorded', count: 1 }] } })
    expect(d.pipeline).toMatchObject({ ok: true, value: { count: 2, value: 205000 } })
    expect(d.quotations).toMatchObject({ ok: true, value: { open: { count: 1, value: 74600 } } })
    // 50% delivered of 1000 leaves 500 pending, nothing delivered of 400 leaves 400
    expect(d.orders).toMatchObject({ ok: true, value: { count: 2, value: 1400, pendingValue: 900 } })
    expect(d.receivables).toEqual({
      ok: true,
      value: {
        total: 1850,
        overdue: 750,
        invoices: 4,
        ageing: [{ label: 'Not yet due', amount: 1100 }, { label: '1–30 days late', amount: 500 }, { label: '31–60 days late', amount: 0 }, { label: 'Over 60 days late', amount: 250 }],
        topDebtors: [{ customer: 'Alpha', outstanding: 1500 }, { customer: 'Beta', outstanding: 250 }, { customer: 'Gamma', outstanding: 100 }],
        truncated: false,
      },
    })
    expect(d.collected).toEqual({ ok: true, value: { total: 20000, payments: 1 } })
    expect(d.inventory).toMatchObject({ ok: true, value: { units: 11, value: 69008, reserved: 17, short: [{ item_code: 'A', projected: -14 }] } })
    expect(d.team).toMatchObject({ ok: true, value: [{ user: 'a@x', enquiries: 3, deals: 2, quotations: 2, quotationValue: 5000 }] })
  })

  it('keeps going when a section is forbidden, and reports it on that section only', async () => {
    const { client } = clientFor(routes)
    const now = new Date(2026, 9, 19, 12, 0)
    const d = await loadOwnerDashboard(client, periodFor('30d', now), now)
    expect(d.payables).toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(d.receivables.ok).toBe(true)
  })
})

describe('quotations', () => {
  it('checks a draft before sending it', () => {
    expect(validateDraft({ party_name: '', items: [] })).toEqual(['Choose a customer.', 'Add at least one product.'])
    expect(validateDraft({ party_name: 'A', items: [{ item_code: 'X', qty: 0 }, { item_code: 'Y', qty: 1, rate: -1, discount_percentage: 120 }] })).toEqual([
      'Line 1: quantity must be more than zero.',
      'Line 2: price cannot be negative.',
      'Line 2: discount must be between 0 and 100%.',
    ])
    expect(validateDraft({ party_name: 'A', transaction_date: '2026-10-20', valid_till: '2026-10-01', items: [{ item_code: 'X', qty: 1 }] })).toEqual(['"Valid till" cannot be before the quotation date.'])
  })

  it('saves a draft, then lets ERPNext apply the GST template it chose and compute the totals', async () => {
    const seen: string[] = []
    const { client } = clientFor((url) => {
      const u = decodeURIComponent(url)
      seen.push(u)
      if (u.includes('get_taxes_and_charges')) return json(200, { message: [{ account_head: 'SGST', rate: 9 }, { account_head: 'CGST', rate: 9 }] })
      if (u.endsWith('/api/resource/Quotation')) return json(200, { data: { name: 'Q-1', docstatus: 0, taxes_and_charges: 'Output GST In-state', taxes: [], items: [{ item_code: 'X', qty: 2, rate: 100, amount: 200 }], net_total: 200, grand_total: 200 } })
      if (u.includes('/api/resource/Quotation/Q-1')) return json(200, { data: { name: 'Q-1', docstatus: 0, taxes_and_charges: 'Output GST In-state', taxes: [{ description: 'SGST', rate: 9, tax_amount: 18 }, { description: 'CGST', rate: 9, tax_amount: 18 }], items: [{ item_code: 'X', qty: 2, rate: 100, amount: 200 }], net_total: 200, total_taxes_and_charges: 36, grand_total: 236 } })
      return json(404, {})
    })
    const q = await saveQuotation(client, { party_name: 'A', items: [{ item_code: 'X', qty: 2 }] })
    expect(q.grand_total).toBe(236) // from the server, not added up in the app
    expect(q.taxes.map((t) => t.tax_amount)).toEqual([18, 18])
    expect(seen.filter((u) => u.includes('/api/resource/Quotation'))).toHaveLength(2)
  })

  it('refuses an invalid draft without calling the server', async () => {
    const { client, calls } = clientFor(() => json(200, {}))
    await expect(saveQuotation(client, { party_name: 'A', items: [] })).rejects.toMatchObject({ code: 'validation' })
    expect(calls).toHaveLength(0)
  })
})

describe('receiving and dispatch entries', () => {
  const lines = [
    { idx: 0, item_code: 'VFD', item_name: '', uom: 'Nos', warehouse: 'W', pending: 2, serialized: true },
    { idx: 1, item_code: 'CABLE', item_name: '', uom: 'm', warehouse: 'W', pending: 100, serialized: false },
  ]
  it('reads scanned serials separated by lines, spaces or commas', () => {
    expect(parseSerials('A1\nA2, A3 ;A4\n\n')).toEqual(['A1', 'A2', 'A3', 'A4'])
  })
  it('needs exactly one distinct serial per serial-tracked unit, and no more than is open', () => {
    expect(validateEntries(lines, [{ idx: 0, qty: 2, serials: ['A1', 'A2'] }, { idx: 1, qty: 12.5, serials: [] }])).toEqual([])
    expect(validateEntries(lines, [{ idx: 0, qty: 2, serials: ['A1'] }])).toEqual(['VFD: 1 serial number for 2 units. Every unit needs its own.'])
    expect(validateEntries(lines, [{ idx: 0, qty: 2, serials: ['A1', 'A1'] }])).toContain('VFD: the same serial number is entered twice.')
    expect(validateEntries(lines, [{ idx: 0, qty: 3, serials: ['A1', 'A2', 'A3'] }])[0]).toMatch(/more than the 2 still open/)
    expect(validateEntries(lines, [{ idx: 0, qty: 1.5, serials: ['A1'] }])).toContain('VFD: serial-tracked items are counted in whole units.')
    expect(validateEntries(lines, [])).toEqual(['Enter a quantity on at least one line.'])
  })
})

describe('dispatch readiness', () => {
  it('hands stock to the earliest-promised orders first and never counts the same units twice', () => {
    const r = readiness(
      [{ name: 'B', due: '2026-11-02' }, { name: 'A', due: '2026-11-01' }, { name: 'C', due: '' }],
      [
        { order: 'A', item_code: 'VFD', warehouse: 'W', remaining: 3 },
        { order: 'B', item_code: 'VFD', warehouse: 'W', remaining: 2 },
        { order: 'C', item_code: 'MCB', warehouse: 'W', remaining: 1 },
      ],
      [{ item_code: 'VFD', warehouse: 'W', actual: 4 }, { item_code: 'MCB', warehouse: 'X', actual: 9 }],
    )
    expect(r['A']).toEqual({ ready: true, short: [] })
    expect(r['B']).toEqual({ ready: false, short: ['VFD'] }) // only 1 left after A
    expect(r['C']).toEqual({ ready: false, short: ['MCB'] }) // stock is in another warehouse
  })
})
