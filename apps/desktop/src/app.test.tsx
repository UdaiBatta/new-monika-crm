// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ApiError } from '@monika/api-client'
import { App } from './App'
import { guideKey } from './shell/Guide'
import { lessons, moreLessons } from './shell/guide-copy'
import { NAV } from './routes'
import { AuthProvider } from './auth'
import type { Platform } from './platform'

const BASE = 'http://127.0.0.1:8000'
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

interface Fake {
  platform: Platform
  server: { alive: boolean; stored: boolean; passwordsSeen: string[]; calls: { method: string; path: string; body: string }[] }
}

type Extra = (method: string, path: string, body: string) => Response | undefined

/** A tiny stand-in for the server and the Windows layer: one user, one session, optional two-factor step. */
function fakeServer(opts: { twoFactor?: boolean; forbidden?: string[]; startSignedIn?: boolean; extra?: Extra } = {}): Fake {
  const server = { alive: !!opts.startSignedIn, stored: !!opts.startSignedIn, passwordsSeen: [] as string[], calls: [] as { method: string; path: string; body: string }[] }
  const platform: Platform = {
    store: { get: async () => null, set: async () => undefined, delete: async () => undefined },
    credentials: {
      async login(req) {
        if (req.tmpId) {
          if (req.otp !== '123456') throw new ApiError('unauthenticated', 'Incorrect verification code.')
        } else {
          server.passwordsSeen.push(req.password ?? '')
          if (req.username !== 'sales@example.test' || req.password !== 'correct-horse-9') throw new ApiError('unauthenticated', 'Incorrect username or password.')
          if (opts.twoFactor) return { status: 'verification', tmpId: 'T1', method: 'OTP App' }
        }
        server.alive = server.stored = true
        return { status: 'ok' }
      },
      restore: async () => server.stored,
      async end(_b, o) {
        server.stored = false
        if (o.revoke) server.alive = false
      },
    },
    transport: async (url, init) => {
      const path = decodeURIComponent(url.replace(BASE, ''))
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? init.body : ''
      server.calls.push({ method, path, body })
      // like real Frappe: an ended session is a guest, who is "not permitted" on resources and only told "not logged in" by get_logged_user
      if (!server.alive) return path.includes('get_logged_user') ? json(401, {}) : json(403, { exc_type: 'PermissionError' })
      if (path.includes('get_logged_user')) return json(200, { message: 'sales@example.test' })
      if (path.includes('/api/resource/User/')) return json(200, { data: { full_name: 'Sales Tester' } })
      if ((opts.forbidden ?? []).some((d) => path.includes(d))) return json(403, { exc_type: 'PermissionError' })
      const extra = opts.extra?.(method, path, body)
      if (extra) return extra
      if (path.includes('get_count')) return json(200, { message: 7 })
      if (path.includes('/api/resource/Customer')) {
        return json(200, { data: [{ name: 'CUST-1', customer_name: 'Alpha Industries', customer_group: 'Commercial', territory: 'Maharashtra', mobile_no: null, email_id: null, disabled: 0, modified: '2026-10-19 10:00:00' }] })
      }
      if (path.includes('/api/resource/')) return json(200, { data: [{ total: 0 }] })
      return json(404, {})
    },
  }
  return { platform, server }
}

const preference = guideKey('sales@example.test', BASE)
function mount(fake: Fake, firstVisit = false) {
  if (!firstVisit) localStorage.setItem(preference, 'en')
  return render(
    <AuthProvider platform={fake.platform} initialServerUrl={BASE}>
      <App />
    </AuthProvider>,
  )
}

async function signIn(password = 'correct-horse-9') {
  fireEvent.change(await screen.findByLabelText('Email or username'), { target: { value: 'sales@example.test' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
}

afterEach(() => {
  cleanup()
  window.location.hash = ''
})

describe('desktop app', () => {
  it('has translated guidance for every sidebar route', () => {
    const topics = [...lessons, ...moreLessons].filter(l => l.path)
    expect(topics.map(l => l.path).sort()).toEqual(NAV.flatMap(group => group.items.map(i => i.path)).sort())
    for (const topic of topics) for (const tip of topic.tips) {
      expect(tip.text.en && tip.text.hi && tip.text.pa).toBeTruthy()
    }
  })
  it('offers the tour on first login and replays it in any language without writing records', async () => {
    localStorage.removeItem(preference)
    const fake = fakeServer({ forbidden: ['/api/resource/ToDo'] })
    mount(fake, true)
    await signIn()
    await screen.findByRole('dialog')
    fireEvent.click(screen.getByText('हिन्दी'))
    fireEvent.click(screen.getByText('शुरू करें'))
    expect(screen.getByText('काम कहाँ से शुरू करें')).toBeTruthy()
    fireEvent.click(screen.getByText('आगे'))
    expect(screen.getByText('नई पूछताछ दर्ज करने से पहले जाँचें')).toBeTruthy()
    fireEvent.click(screen.getByText('ਪੰਜਾਬੀ'))
    expect(screen.getByText('ਨਵੀਂ ਪੁੱਛਗਿੱਛ ਦਰਜ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਜਾਂਚੋ')).toBeTruthy()
    fireEvent.click(screen.getByText('ਪਿੱਛੇ'))
    fireEvent.click(screen.getByText('English'))
    while (screen.queryByRole('button', { name: 'Next' })) fireEvent.click(screen.getByText('Next'))
    fireEvent.click(screen.getByText('Finish'))
    expect(localStorage.getItem(preference)).toBe('en')
    cleanup()
    mount(fake, true)
    fireEvent.click(await screen.findByRole('button', { name: 'Guide' }))
    fireEvent.click(screen.getByText('ਪੰਜਾਬੀ'))
    fireEvent.click(screen.getByText('ਸ਼ੁਰੂ ਕਰੋ'))
    fireEvent.click(screen.getByText('ਅੱਗੇ'))
    fireEvent.click(screen.getByText('ਖੋਲ੍ਹੋ'))
    await screen.findByText(/ਫ਼ੋਨ, ਕੰਪਨੀ/)
    fireEvent.click(screen.getByText('English'))
    expect(screen.getByText(/Search by phone, company/)).toBeTruthy()
    fireEvent.click(screen.getByText('Next'))
    expect(screen.getByText(/Choose On hold/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close guide' }))
    expect(fake.server.calls.some(c => c.path.includes('/api/resource/') && c.method !== 'GET')).toBe(false)
    expect(guideKey('other@example.test', BASE)).not.toBe(preference)
  })
  it('walks from Quotations into the editor without creating a document', async () => {
    const fake = fakeServer({ startSignedIn: true, forbidden: ['/api/resource/ToDo', '/api/resource/CRM Lead'] })
    mount(fake)
    fireEvent.click(await screen.findByRole('button', { name: 'Guide' }))
    fireEvent.click(screen.getByText('English'))
    await waitFor(() => expect((screen.getByText('Start') as HTMLButtonElement).disabled).toBe(false))
    expect(screen.queryByRole('option', { name: 'My tasks' })).toBeNull()
    fireEvent.change(screen.getByLabelText('Guide topic'), { target: { value: '/quotations' } })
    fireEvent.click(screen.getByText('Start'))
    const click = (label: string) => fireEvent.click(screen.getByRole('button', { name: label }))
    expect(screen.getByText('Review a quotation')).toBeTruthy()
    click('Open')
    await screen.findByText(/Find an existing quotation/)
    click('Next')
    click('Next')
    await screen.findByText(/Select New quotation/)
    click('Open')
    await screen.findByText(/Search by customer name/)
    click('Next')
    await screen.findByText(/Search by item code/)
    click('Next')
    await screen.findByText(/Save draft stores/)
    click('Back')
    click('Back')
    click('Back')
    await screen.findByText(/Select New quotation/)
    expect(fake.server.calls.some(c => c.method !== 'GET' && c.path.includes('/api/resource/'))).toBe(false)
  })

  it('opens on the in-app sign-in screen', async () => {
    mount(fakeServer())
    expect(await screen.findByLabelText('Email or username')).toBeTruthy()
    const password = screen.getByLabelText('Password') as HTMLInputElement
    expect(password.type).toBe('password')
    expect(password.autocomplete).toBe('off')
  })

  it('refuses a wrong password in plain words and empties the password box', async () => {
    mount(fakeServer())
    await signIn('wrong')
    expect((await screen.findByRole('alert')).textContent).toContain('Incorrect username or password.')
    expect((screen.getByLabelText('Password') as HTMLInputElement).value).toBe('')
    expect(screen.queryByText('Dashboard')).toBeNull()
  })

  it('signs in and goes straight to the dashboard with real figures; the password is gone from the page', async () => {
    mount(fakeServer())
    await signIn()
    expect(await screen.findByText('Needs attention')).toBeTruthy()
    expect(await screen.findByText('Business overview')).toBeTruthy()
    expect(screen.getByText('Sales Tester')).toBeTruthy()
    expect(document.body.innerHTML).not.toContain('correct-horse-9')
  })

  it('shows "No access" on the cards a role may not read, without blanking the rest', async () => {
    mount(fakeServer({ forbidden: ['/api/resource/Bin', '/api/resource/Purchase'] }))
    await signIn()
    await screen.findByText('Needs attention')
    expect((await screen.findAllByText(/Not available for your role/)).length).toBeGreaterThan(0)
    expect(screen.getByText('Open quotations')).toBeTruthy() // the other sections still show
  })

  it('lists customers from the server', async () => {
    mount(fakeServer())
    await signIn()
    fireEvent.click(await screen.findByRole('link', { name: /Customers/ }))
    expect(await screen.findByText('Alpha Industries')).toBeTruthy()
    expect(screen.getByText('7 records')).toBeTruthy() // the total comes from the server's count, not from the rows on screen
  })

  it('shows a permission message instead of an empty table when a list is forbidden', async () => {
    mount(fakeServer({ forbidden: ['get_count'] }))
    await signIn()
    fireEvent.click(await screen.findByRole('link', { name: /Customers/ }))
    expect((await screen.findByRole('alert')).textContent).toContain('No access')
  })

  it('signs out: back to the sign-in screen and the server session is ended', async () => {
    const fake = fakeServer()
    mount(fake)
    await signIn()
    fireEvent.keyDown(await screen.findByRole('button', { name: 'Account menu' }), { key: 'Enter' })
    fireEvent.keyDown(await screen.findByRole('menuitem', { name: /Sign out/ }), { key: 'Enter' })
    expect(await screen.findByLabelText('Email or username')).toBeTruthy()
    expect(fake.server.alive).toBe(false)
    expect(fake.server.stored).toBe(false)
  })

  it('continues a saved session on start without asking for a password', async () => {
    mount(fakeServer({ startSignedIn: true }))
    expect(await screen.findByText('Needs attention')).toBeTruthy()
  })

  it('tells the user when the saved session has expired on the server', async () => {
    const fake = fakeServer({ startSignedIn: true })
    fake.server.alive = false
    mount(fake)
    expect(await screen.findByText('Your session has ended. Please sign in again.')).toBeTruthy()
    expect(fake.server.stored).toBe(false)
  })

  it('returns to sign-in when the session is revoked while the app is open', async () => {
    const fake = fakeServer()
    mount(fake)
    await signIn()
    fireEvent.click(await screen.findByRole('link', { name: /Customers/ }))
    await screen.findByText('Alpha Industries')
    fake.server.alive = false // e.g. an administrator logged this user out on the server
    fireEvent.click(screen.getByRole('link', { name: /Products/ }))
    expect(await screen.findByText('Your session has ended. Please sign in again.')).toBeTruthy()
    expect(fake.server.stored).toBe(false)
  })

  it('asks for the two-factor code when the server requires it', async () => {
    mount(fakeServer({ twoFactor: true }))
    await signIn()
    const field = await screen.findByLabelText('Verification code')
    fireEvent.change(field, { target: { value: '000000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Incorrect verification code.')
    fireEvent.change(await screen.findByLabelText('Verification code'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
    expect(await screen.findByText('Needs attention')).toBeTruthy()
  })
})

describe('workspace tabs in the app', () => {
  it('opens a record in its own tab and re-uses that tab when the record is opened again', async () => {
    mount(fakeServer())
    await signIn()
    await screen.findByText('Needs attention')
    fireEvent.click(await screen.findByRole('link', { name: /Customers/ }))
    fireEvent.click(await screen.findByText('Alpha Industries'))
    expect(await screen.findByRole('tab', { name: /Customer: CUST-1/ })).toBeTruthy()
    expect(screen.getAllByRole('tab')).toHaveLength(2)
    fireEvent.click(screen.getAllByRole('tab')[0]!) // back to the list tab
    fireEvent.click(await screen.findByText('Alpha Industries'))
    await waitFor(() => expect(screen.getByRole('tab', { name: /Customer: CUST-1/ }).getAttribute('aria-selected')).toBe('true'))
    expect(screen.getAllByRole('tab')).toHaveLength(2)
  })

  it('remembers tabs per user and forgets them on sign-out', async () => {
    localStorage.clear()
    mount(fakeServer())
    await signIn()
    await screen.findByText('Needs attention')
    await waitFor(() => expect(Object.keys(localStorage).some((k) => k.startsWith('monika.workspace.'))).toBe(true), { timeout: 2000 })
    const saved = Object.entries(localStorage).find(([k]) => k.startsWith('monika.workspace.'))![1]
    expect(saved).not.toContain('correct-horse-9')
    fireEvent.keyDown(await screen.findByRole('button', { name: 'Account menu' }), { key: 'Enter' })
    fireEvent.keyDown(await screen.findByRole('menuitem', { name: /Sign out/ }), { key: 'Enter' })
    await screen.findByLabelText('Email or username')
    expect(Object.keys(localStorage).some((k) => k.startsWith('monika.workspace.'))).toBe(false)
  })
})

describe('finance and purchasing screens', () => {
  const invoice = { name: 'SINV-9', doctype: 'Sales Invoice', docstatus: 1, status: 'Unpaid', customer: 'CUST-1', posting_date: '2026-10-01', due_date: '2026-10-10', net_total: 1000, total_taxes_and_charges: 180, grand_total: 1180, outstanding_amount: 1180, items: [] }
  const extra: Extra = (method, path, body) => {
    if (path.startsWith('/api/resource/Sales Invoice/SINV-9')) return json(200, { data: invoice })
    if (path.includes('/api/resource/Mode of Payment')) return json(200, { data: [{ name: 'Cash', type: 'Cash' }, { name: 'Wire Transfer', type: 'Bank' }] })
    if (path.includes('get_payment_entry')) return json(200, { message: { doctype: 'Payment Entry', payment_type: 'Receive', company: 'Monika Test Co', party_type: 'Customer', party: 'CUST-1', paid_amount: 1180, received_amount: 1180, references: [{ reference_doctype: 'Sales Invoice', reference_name: 'SINV-9', outstanding_amount: 1180, allocated_amount: 1180 }] } })
    if (path.includes('get_bank_cash_account')) return json(200, { message: { account: 'Cash - MTC' } })
    if (method === 'POST' && path === '/api/resource/Payment Entry') return json(200, { data: { name: 'PE-1', ...JSON.parse(body) } })
    if (path.includes('/api/resource/GL Entry') && path.includes('voucher_no')) return json(200, { data: [{ account: 'Debtors - MTC', party: 'CUST-1', debit: 1180, credit: 0, posting_date: '2026-10-01' }, { account: 'Sales - MTC', party: '', debit: 0, credit: 1000, posting_date: '2026-10-01' }, { account: 'Output Tax IGST - MTC', party: '', debit: 0, credit: 180, posting_date: '2026-10-01' }] })
    if (path.includes('/api/resource/Sales Invoice') && path.includes('due_date') && path.includes('outstanding_amount') && path.includes('customer')) return json(200, { data: [{ name: 'SINV-9', customer: 'CUST-1', due_date: '2026-10-10', outstanding_amount: 1180 }] })
    return undefined
  }

  it('finance overview separates invoiced, collected and outstanding, says none of it is profit, and lists overdue invoices', async () => {
    mount(fakeServer({ extra, forbidden: ['GL Entry'] }))
    await signIn()
    fireEvent.click(await screen.findByRole('link', { name: /Finance overview/ }))
    expect((await screen.findAllByText('Collected')).length).toBeGreaterThan(0)
    expect(screen.getByText('Receivable (outstanding)')).toBeTruthy()
    expect(screen.getByText(/None of these figures is profit/)).toBeTruthy()
    expect(await screen.findByRole('link', { name: 'SINV-9' })).toBeTruthy()
    expect(screen.getAllByText(/not available for your role/).length).toBeGreaterThan(0) // the ledger-based GST card, for a role without ledger access
  })

  it('records a partial payment as a draft Payment Entry: refuses more than outstanding, never edits the invoice balance', async () => {
    const fake = fakeServer({ extra })
    mount(fake)
    await signIn()
    fireEvent.click(await screen.findByRole('link', { name: /Finance overview/ }))
    fireEvent.click(await screen.findByRole('link', { name: 'SINV-9' }))
    expect(await screen.findByText('Record a payment received')).toBeTruthy()
    expect(await screen.findByText('Output Tax IGST - MTC')).toBeTruthy() // ledger entries of the invoice
    const amount = screen.getByLabelText(/Amount \(outstanding/)
    const create = screen.getByRole('button', { name: /Create draft payment/ })
    fireEvent.change(screen.getByLabelText('Paid by'), { target: { value: 'Cash' } })
    fireEvent.change(amount, { target: { value: '2000' } })
    expect(screen.getByText('More than the outstanding amount.')).toBeTruthy()
    expect((create as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(amount, { target: { value: '400' } })
    fireEvent.click(create)
    expect(await screen.findByRole('tab', { name: /Payment: PE-1/ })).toBeTruthy()
    const posted = JSON.parse(fake.server.calls.find((c) => c.method === 'POST' && c.path === '/api/resource/Payment Entry')!.body)
    expect([posted.paid_amount, posted.references[0].allocated_amount, posted.paid_to, posted.mode_of_payment]).toEqual([400, 400, 'Cash - MTC', 'Cash'])
    expect(fake.server.calls.some((c) => c.method !== 'GET' && c.path.startsWith('/api/resource/Sales Invoice'))).toBe(false)
  })

  it('purchase order editor: needs a supplier, an item and a date before saving; ERPNext prices and totals it on save', async () => {
    const po = { name: 'PUR-ORD-9', docstatus: 0, status: 'Draft', supplier: 'SUP-1', supplier_name: 'Synthetic Supplier', transaction_date: '2026-10-20', schedule_date: '2099-11-30', taxes_and_charges: '', items: [{ name: 'r1', item_code: 'SYN-1', item_name: 'Synthetic item', qty: 2, uom: 'Nos', rate: 50, amount: 100 }], taxes: [], net_total: 100, total_taxes_and_charges: 0, grand_total: 100, per_received: 0, per_billed: 0, gst_category: 'Unregistered', place_of_supply: '03-Punjab', modified: '2026-10-20 10:00:00' }
    const fake = fakeServer({
      extra: (method, path) => {
        if (path.includes('/api/resource/Purchase Taxes and Charges Template')) return json(200, { data: [{ name: 'Input GST In-state - MTC', tax_category: 'In-State' }] })
        if (path.includes('/api/resource/Supplier?')) return json(200, { data: [{ name: 'SUP-1', supplier_name: 'Synthetic Supplier', gstin: null }] })
        if (path.includes('/api/resource/Item?')) return json(200, { data: [{ item_code: 'SYN-1', item_name: 'Synthetic item', stock_uom: 'Nos', has_serial_no: 0 }] })
        if (method === 'POST' && path === '/api/resource/Purchase Order') return json(200, { data: po })
        if (path.startsWith('/api/resource/Purchase Order/PUR-ORD-9')) return json(200, { data: po })
        return undefined
      },
    })
    mount(fake)
    await signIn()
    fireEvent.click(await screen.findByRole('link', { name: /Purchasing overview/ }))
    fireEvent.click(await screen.findByRole('button', { name: /New purchase order/ }))
    const save = await screen.findByRole('button', { name: /Save draft/ })
    fireEvent.change(screen.getByLabelText('Find supplier'), { target: { value: 'Synth' } })
    fireEvent.mouseDown(await screen.findByRole('option', { name: /Synthetic Supplier/ }))
    fireEvent.change(screen.getByLabelText('Add item'), { target: { value: 'SYN' } })
    fireEvent.mouseDown(await screen.findByRole('option', { name: /SYN-1/ }))
    expect(screen.getByText(/Choose the expected delivery date/)).toBeTruthy()
    expect((save as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Expected delivery'), { target: { value: '2099-11-30' } })
    fireEvent.change(screen.getByLabelText('Quantity for SYN-1'), { target: { value: '2' } })
    fireEvent.click(save)
    expect(await screen.findByText(/Draft saved/)).toBeTruthy()
    const body = JSON.parse(fake.server.calls.find((c) => c.method === 'POST' && c.path === '/api/resource/Purchase Order')!.body)
    expect(body).toMatchObject({ supplier: 'SUP-1', schedule_date: '2099-11-30', items: [{ item_code: 'SYN-1', qty: 2 }] })
    expect(body.items[0].rate).toBeUndefined() // no rate typed: ERPNext's buying price
    expect(await screen.findByRole('button', { name: /Submit/ })).toBeTruthy()
  })
})

describe('people and access', () => {
  const extra: Extra = (method, path, body) => {
    if (path.startsWith('/api/resource/Role Profile')) return json(200, { data: [{ name: 'Owner', role: 'System Manager' }, { name: 'Owner', role: 'Sales Manager' }, { name: 'Store', role: 'Stock User' }, { name: 'Purchasing', role: 'Purchase User' }] })
    if (method === 'GET' && path.startsWith('/api/resource/User?')) {
      if (path.includes('role_profiles.role_profile')) return json(200, { data: [{ name: 'sales@example.test', g: 'Owner' }] })
      if (path.includes('roles.role')) return json(200, { data: [{ name: 'sales@example.test', r: 'System Manager' }, { name: 'store.person@example.test', r: 'Stock User' }] })
      return json(200, { data: [{ name: 'sales@example.test', full_name: 'Sales Tester', enabled: 1, last_login: null }, { name: 'store.person@example.test', full_name: 'Store Person', enabled: 1, last_login: '2026-10-20 09:00:00' }] })
    }
    if (method === 'POST' && path === '/api/resource/User') return json(200, { data: { name: JSON.parse(body).email } })
    if (method === 'PUT' && path.startsWith('/api/resource/User/')) return json(200, { data: {} })
    return undefined
  }

  it('the owner adds a person to a working group: roles follow the group, the password is shown once, and they cannot disable themselves', async () => {
    const fake = fakeServer({ extra })
    mount(fake)
    await signIn()
    fireEvent.click(await screen.findByRole('link', { name: /People and access/ }))
    expect(await screen.findByText('Store Person')).toBeTruthy()
    const rows = screen.getAllByRole('row')
    const mine = rows.find((r) => r.textContent?.includes('(you)'))!
    expect(mine.textContent).not.toContain('Disable') // no way to lock yourself out
    expect(rows.find((r) => r.textContent?.includes('Store Person'))!.textContent).toContain('Disable')

    fireEvent.click(screen.getByRole('button', { name: /Add person/ }))
    fireEvent.change(screen.getByLabelText('First name'), { target: { value: 'New' } })
    fireEvent.change(screen.getByLabelText('Work email (their sign-in)'), { target: { value: 'new.person@example.test' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Store' })[0]!)
    expect(screen.getByText(/They will get: Stock User/)).toBeTruthy()
    const password = (screen.getByLabelText('First password') as HTMLInputElement).value
    fireEvent.click(screen.getByRole('button', { name: /Create account/ }))
    expect(await screen.findByText(password)).toBeTruthy() // shown once to hand over
    const created = JSON.parse(fake.server.calls.find((c) => c.method === 'POST' && c.path === '/api/resource/User')!.body)
    expect([created.role_profiles, created.roles, created.send_welcome_email, created.new_password]).toEqual([[{ role_profile: 'Store' }], [{ role: 'Stock User' }], 0, undefined])
    expect(fake.server.calls.some((c) => c.method === 'PUT' && c.body.includes('new_password'))).toBe(true)
    expect(JSON.stringify(localStorage)).not.toContain(password) // never kept by the app
  })
})

describe('working on the same records', () => {
  const lead = { name: 'CRM-LEAD-9', lead_name: 'Asha Rao', organization: 'Alpha Industries', email: 'asha@alpha.example', mobile_no: '+91 98765 43210', status: 'New', modified: '2026-11-12 10:00:00.000001' }
  const extra: Extra = (method, path) => {
    if (path.includes('monika_erp.api.presence')) return json(200, { message: { viewers: [{ user: 'priya@example.test', name: 'Priya Shah', editing: true, seconds: 3 }], modified: '2026-11-12 10:05:00.000001', modified_by: 'priya@example.test', modified_by_name: 'Priya Shah' } })
    if (path.includes('monika_erp.api.leave')) return json(200, { message: null })
    if (path.startsWith('/api/resource/CRM Lead/CRM-LEAD-9')) return json(200, { data: lead })
    if (method === 'GET' && path.startsWith('/api/resource/CRM Lead?') && path.includes('or_filters')) return json(200, { data: [lead] })
    if (method === 'POST' && path === '/api/resource/CRM Lead') return json(200, { data: { name: 'CRM-LEAD-10' } })
    return undefined
  }

  it('keeps the PO stage during a hold, requires a review date and sends the opened version', async () => {
    const fake = fakeServer({ extra: (method, path, body) => {
      if (path.startsWith('/api/resource/CRM Lead?')) return json(200, { data: [lead] })
      if (method === 'PUT' && path.endsWith(lead.name)) return json(200, { data: { ...lead, ...JSON.parse(body) } })
      if (path.includes('presence')) return json(200, { message: { viewers: [], modified: lead.modified, modified_by: 'sales@example.test' } })
      return extra(method, path, body)
    } })
    mount(fake)
    await signIn()
    fireEvent.click(await screen.findByRole('link', { name: /Enquiries/ }))
    fireEvent.change(await screen.findByLabelText('Filter records'), { target: { value: 'On hold' } })
    await waitFor(() => expect(fake.server.calls.some(c => c.path.includes('custom_me_hold","=",1'))).toBe(true))
    fireEvent.click(await screen.findByText('Asha Rao'))
    fireEvent.change(await screen.findByLabelText('Enquiry type'), { target: { value: 'Business enquiry' } })
    fireEvent.change(screen.getByLabelText('Work stage'), { target: { value: 'PO received - delivery pending' } })
    fireEvent.click(screen.getByLabelText('On hold'))
    fireEvent.click(screen.getByText('Save labels'))
    await screen.findByText('Enter the reason and the next review date.')
    expect(fake.server.calls.some(c => c.method === 'PUT')).toBe(false)
    fireEvent.change(screen.getByLabelText('Reason for hold'), { target: { value: 'Waiting for drawings' } })
    fireEvent.change(screen.getByLabelText('Next review'), { target: { value: '2030-01-01' } })
    fireEvent.click(screen.getByText('Save labels'))
    await screen.findByText('Labels saved')
    expect(JSON.parse(fake.server.calls.find(c => c.method === 'PUT')!.body)).toMatchObject({
      modified: lead.modified, custom_me_hold: 1, custom_me_stage: 'PO received - delivery pending',
    })
  })

  it('a record shows who else has it open and warns when someone saved it after you opened it', async () => {
    mount(fakeServer({ extra }))
    await signIn()
    fireEvent.click(await screen.findByRole('link', { name: /Enquiries/ }))
    fireEvent.click(await screen.findByRole('button', { name: /New enquiry/ }))
    // the duplicate check: same phone typed with different spacing
    fireEvent.change(await screen.findByLabelText('First name'), { target: { value: 'Asha' } })
    fireEvent.change(screen.getByLabelText('Mobile'), { target: { value: '98765-43210' } })
    expect(await screen.findByText(/This may already exist/)).toBeTruthy()
    expect(screen.getByText('same phone')).toBeTruthy()
    const create = screen.getByRole('button', { name: /Create enquiry/ }) as HTMLButtonElement
    expect(create.disabled).toBe(true)
    fireEvent.click(screen.getByLabelText(/this is a different enquiry/))
    expect(create.disabled).toBe(false)
    // open the existing one instead
    fireEvent.click(screen.getByRole('link', { name: 'Asha Rao' }))
    const team = (await screen.findByText(/Also open now/)).closest('details')!
    expect(team.open).toBe(false)
    expect(screen.getByText('Priya Shah is editing')).toBeTruthy()
    fireEvent.click(screen.getByText('Show team'))
    expect(team.open).toBe(true)
    expect(screen.getByText('priya@example.test')).toBeTruthy()
    expect(screen.getByText(/Priya Shah \(editing\)/)).toBeTruthy()
    expect(screen.getByText(/saved this at/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /Reload/ })).toBeTruthy()
  })
})
