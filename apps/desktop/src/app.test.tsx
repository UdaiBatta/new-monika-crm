// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ApiError } from '@monika/api-client'
import { App } from './App'
import { AuthProvider } from './auth'
import type { Platform } from './platform'

const BASE = 'http://127.0.0.1:8000'
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

interface Fake {
  platform: Platform
  server: { alive: boolean; stored: boolean; passwordsSeen: string[] }
}

/** A tiny stand-in for the server and the Windows layer: one user, one session, optional two-factor step. */
function fakeServer(opts: { twoFactor?: boolean; forbidden?: string[]; startSignedIn?: boolean } = {}): Fake {
  const server = { alive: !!opts.startSignedIn, stored: !!opts.startSignedIn, passwordsSeen: [] as string[] }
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
    transport: async (url) => {
      const path = decodeURIComponent(url.replace(BASE, ''))
      // like real Frappe: an ended session is a guest, who is "not permitted" on resources and only told "not logged in" by get_logged_user
      if (!server.alive) return path.includes('get_logged_user') ? json(401, {}) : json(403, { exc_type: 'PermissionError' })
      if (path.includes('get_logged_user')) return json(200, { message: 'sales@example.test' })
      if (path.includes('/api/resource/User/')) return json(200, { data: { full_name: 'Sales Tester' } })
      if ((opts.forbidden ?? []).some((d) => path.includes(d))) return json(403, { exc_type: 'PermissionError' })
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

function mount(fake: Fake) {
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
