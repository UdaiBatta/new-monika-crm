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
  secrets: Map<string, string>
  requests: string[]
}

/** A tiny stand-in for the server: enough routes for sign-in, the dashboard and two list screens. */
function fakeServer(opts: { password?: string; forbidden?: string[]; refreshOk?: boolean } = {}): Fake {
  const secrets = new Map<string, string>()
  const requests: string[] = []
  const platform: Platform = {
    store: {
      get: async (k) => secrets.get(k) ?? null,
      set: async (k, v) => void secrets.set(k, v),
      delete: async (k) => void secrets.delete(k),
    },
    flow: {
      obtainAuthorizationCode: async (req) => {
        if (req.password !== (opts.password ?? 'right')) throw new ApiError('unauthenticated', 'Incorrect username or password.')
        return { code: 'code-1', state: req.state }
      },
    },
    transport: async (url, init) => {
      const path = decodeURIComponent(url.replace(BASE, ''))
      requests.push(path)
      if (path.includes('oauth2.get_token')) {
        const body = String(init.body)
        if (body.includes('refresh_token') && opts.refreshOk === false) return json(401, { error: 'invalid_grant' })
        return json(200, { access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 3600, token_type: 'Bearer' })
      }
      if (path.includes('openid_profile')) return json(200, { email: 'sales@example.test', name: 'Sales Tester' })
      if ((opts.forbidden ?? []).some((d) => path.includes(d))) return json(403, { exc_type: 'PermissionError' })
      if (path.includes('get_count')) return json(200, { message: 7 })
      if (path.includes('/api/resource/Customer')) {
        if (path.includes('count(name)')) return json(200, { data: [{ total: 1 }] })
        return json(200, { data: [{ name: 'CUST-1', customer_name: 'Alpha Industries', customer_group: 'Commercial', territory: 'Maharashtra', mobile_no: null, email_id: null, disabled: 0, modified: '2026-10-19 10:00:00' }] })
      }
      if (path.includes('/api/resource/')) return json(200, { data: [{ total: 0 }] })
      return json(404, {})
    },
  }
  return { platform, secrets, requests }
}

function mount(fake: Fake) {
  return render(
    <AuthProvider platform={fake.platform} clientId="client-1" initialServerUrl={BASE}>
      <App />
    </AuthProvider>,
  )
}

async function signIn(password: string) {
  fireEvent.change(await screen.findByLabelText('Email or username'), { target: { value: 'sales@example.test' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
}

afterEach(() => {
  cleanup()
  window.location.hash = ''
})

describe('desktop app', () => {
  it('shows the sign-in screen first and refuses a wrong password with a plain message', async () => {
    mount(fakeServer())
    await signIn('wrong')
    expect((await screen.findByRole('alert')).textContent).toContain('Incorrect username or password.')
    expect(screen.queryByText('Dashboard')).toBeNull()
  })

  it('signs in, reads real figures into the dashboard and keeps the refresh token only in secure storage', async () => {
    const fake = fakeServer()
    mount(fake)
    await signIn('right')
    expect(await screen.findByText('Active customers')).toBeTruthy()
    await waitFor(() => expect(screen.getAllByText('7').length).toBeGreaterThan(0))
    expect(fake.secrets.get(`refresh_token::${BASE}`)).toBe('refresh-1')
    expect(screen.getByText('Sales Tester')).toBeTruthy()
  })

  it('shows "No access" on the cards a role may not read, without blanking the rest', async () => {
    mount(fakeServer({ forbidden: ['/api/resource/Bin'] }))
    await signIn('right')
    await screen.findByText('Active customers')
    expect(await screen.findByText('No access')).toBeTruthy()
    expect(screen.getAllByText('7').length).toBeGreaterThan(0)
  })

  it('lists customers from the server', async () => {
    mount(fakeServer())
    await signIn('right')
    fireEvent.click(await screen.findByRole('link', { name: /Customers/ }))
    expect(await screen.findByText('Alpha Industries')).toBeTruthy()
    expect(screen.getByText('7 records')).toBeTruthy() // the total comes from the server's count, not from the rows on screen
  })

  it('shows a permission message instead of an empty table when a list is forbidden', async () => {
    mount(fakeServer({ forbidden: ['/api/resource/Customer'] }))
    await signIn('right')
    fireEvent.click(await screen.findByRole('link', { name: /Customers/ }))
    expect((await screen.findByRole('alert')).textContent).toContain('No access')
  })

  it('returns to sign-in on sign out and forgets the saved session', async () => {
    const fake = fakeServer()
    mount(fake)
    await signIn('right')
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(await screen.findByLabelText('Email or username')).toBeTruthy()
    expect(fake.secrets.size).toBe(0)
  })

  it('restores a saved session on start and tells the user when it has expired', async () => {
    const ok = fakeServer()
    ok.secrets.set(`refresh_token::${BASE}`, 'refresh-1')
    mount(ok)
    expect(await screen.findByText('Active customers')).toBeTruthy()
    cleanup()

    const expired = fakeServer({ refreshOk: false })
    expired.secrets.set(`refresh_token::${BASE}`, 'old')
    mount(expired)
    expect(await screen.findByText('Your session has ended. Please sign in again.')).toBeTruthy()
    expect(expired.secrets.size).toBe(0)
  })
})
