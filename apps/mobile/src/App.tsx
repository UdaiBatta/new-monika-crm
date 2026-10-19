import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, FlatList, Pressable, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { ApiError, FrappeClient, PasswordSession, describeError, isApiError, type SessionState } from '@monika/api-client'
import { listCustomers, listItems, lookupScanned, type CustomerRow, type ItemRow, type Page, type ScanResult } from '@monika/domain'
import { tokens } from '@monika/design-tokens'
import { checkServer, loadServerUrl, saveServerUrl } from './config'
import { credentials, transport } from './platform'

const c = tokens.color

// ---------------------------------------------------------------- small helpers

type Async<T> = { status: 'loading' } | { status: 'ok'; data: T } | { status: 'error'; error: ApiError }
const toApiError = (e: unknown): ApiError => (isApiError(e) ? e : new ApiError('server', e instanceof Error ? e.message : 'Unexpected error'))

function useAsync<T>(load: (signal: AbortSignal) => Promise<T>, deps: readonly unknown[]): [Async<T>, () => void] {
  const [state, setState] = useState<Async<T>>({ status: 'loading' })
  const [tick, setTick] = useState(0)
  const loader = useRef(load)
  loader.current = load
  useEffect(() => {
    const ctl = new AbortController()
    setState((s) => (s.status === 'ok' ? s : { status: 'loading' }))
    loader.current(ctl.signal).then(
      (data) => !ctl.signal.aborted && setState({ status: 'ok', data }),
      (e) => !ctl.signal.aborted && setState({ status: 'error', error: toApiError(e) }),
    )
    return () => ctl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick])
  return [state, useCallback(() => setTick((t) => t + 1), [])]
}

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

function Button({ label, onPress, primary, disabled }: { label: string; onPress: () => void; primary?: boolean; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={[s.btn, primary && s.btnPrimary, disabled && { opacity: 0.5 }]} accessibilityRole="button">
      <Text style={[s.btnText, primary && { color: '#fff' }]}>{label}</Text>
    </Pressable>
  )
}

function Notice({ error, onRetry }: { error: ApiError; onRetry?: () => void }) {
  const d = describeError(error)
  return (
    <View style={s.notice} accessibilityRole="alert">
      <Text style={s.noticeTitle}>{d.title}</Text>
      <Text style={s.muted}>{d.hint}</Text>
      {d.retry && onRetry && <Button label="Try again" onPress={onRetry} />}
    </View>
  )
}

// ---------------------------------------------------------------- sign in

function Login({ session, state, serverUrl, onServer }: { session: PasswordSession; state: SessionState; serverUrl: string; onServer: (url: string) => void }) {
  const [server, setServer] = useState(serverUrl)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState<string>()
  const busy = state.status === 'signing-in'
  const verifying = state.status === 'verification'
  const info = state.status === 'signed-out' && state.reason === 'expired' ? 'Your session has ended. Please sign in again.' : undefined

  const fail = (e: unknown) => setError(isApiError(e) ? e.message : 'Sign-in failed. Please try again.')

  const signIn = async () => {
    setError(undefined)
    let url: string
    try {
      url = checkServer(server)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That server address is not valid.')
      return
    }
    if (url !== serverUrl) {
      await saveServerUrl(url)
      onServer(url) // rebuilds the session for the new server; the user taps Sign in once more
      return
    }
    const typed = password
    setPassword('') // the password leaves this screen's memory as soon as it is sent
    try {
      await session.signIn(username.trim(), typed)
    } catch (e) {
      fail(e)
    }
  }

  const verify = async () => {
    setError(undefined)
    try {
      await session.submitVerification(code)
      setCode('')
    } catch (e) {
      setCode('')
      fail(e)
    }
  }

  return (
    <View style={s.center}>
      <View style={s.card}>
        <View style={s.mark}><Text style={s.markText}>M</Text></View>
        <Text style={s.h1}>Monika Engineers</Text>
        {info && !error && <Text style={s.info}>{info}</Text>}
        {error && <Text style={s.error} accessibilityRole="alert">{error}</Text>}
        {verifying ? (
          <>
            <Text style={s.label}>Verification code</Text>
            <TextInput style={s.input} value={code} onChangeText={setCode} keyboardType="number-pad" autoFocus autoComplete="off" />
            <Button label="Verify" primary onPress={() => void verify()} disabled={!code.trim()} />
            <Button label="Back" onPress={() => { setError(undefined); void session.cancelVerification() }} />
          </>
        ) : (
          <>
            <Text style={s.label}>Server address (https)</Text>
            <TextInput style={s.input} value={server} onChangeText={setServer} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://…" />
            <Text style={s.label}>Email or username</Text>
            <TextInput style={s.input} value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} autoComplete="off" editable={!busy} />
            <Text style={s.label}>Password</Text>
            <TextInput style={s.input} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="off" editable={!busy} />
            <Button label={busy ? 'Signing in…' : 'Sign in'} primary onPress={() => void signIn()} disabled={busy || !username || !password || !server} />
          </>
        )}
      </View>
    </View>
  )
}

// ---------------------------------------------------------------- lists

function SearchList<R>({ client, fetchPage, row, empty }: { client: FrappeClient; fetchPage: (c: FrappeClient, q: { search: string; page: number; pageSize: number }, s: AbortSignal) => Promise<Page<R>>; row: (r: R) => { title: string; lines: string[] }; empty: string }) {
  const [search, setSearch] = useState('')
  const term = useDebounced(search)
  const [result, reload] = useAsync((signal) => fetchPage(client, { search: term, page: 1, pageSize: 40 }, signal), [client, term])
  return (
    <View style={{ flex: 1 }}>
      <TextInput style={[s.input, { margin: 12 }]} value={search} onChangeText={setSearch} placeholder="Search" autoCapitalize="none" autoCorrect={false} />
      {result.status === 'loading' && <ActivityIndicator style={{ margin: 24 }} color={c.brand} />}
      {result.status === 'error' && <Notice error={result.error} onRetry={reload} />}
      {result.status === 'ok' &&
        (result.data.rows.length === 0 ? (
          <Text style={[s.muted, { textAlign: 'center', margin: 24 }]}>{term ? `Nothing matches "${term}".` : empty}</Text>
        ) : (
          <FlatList
            data={result.data.rows}
            keyExtractor={(_, i) => String(i)}
            ListHeaderComponent={<Text style={[s.muted, { marginHorizontal: 12 }]}>{result.data.total} records</Text>}
            renderItem={({ item }) => {
              const r = row(item)
              return (
                <View style={s.row}>
                  <Text style={s.rowTitle}>{r.title}</Text>
                  {r.lines.map((l, i) => <Text key={i} style={s.muted}>{l}</Text>)}
                </View>
              )
            }}
          />
        ))}
    </View>
  )
}

const customerRow = (r: CustomerRow) => ({ title: r.customer_name, lines: [[r.customer_group, r.territory].filter(Boolean).join(' · ') || '—'] })
const itemRow = (r: ItemRow) => ({ title: `${r.item_code}  ${r.item_name ?? ''}`.trim(), lines: [[r.brand, r.item_group].filter(Boolean).join(' · ') || '—', r.has_serial_no ? 'Serial tracked' : 'Not serial tracked'] })

// ---------------------------------------------------------------- scan

function ScanResultCard({ result }: { result: ScanResult }) {
  if (result.kind === 'none') return <Text style={s.error}>No serial number, item or barcode matches “{result.code}”.</Text>
  const item = result.item
  const stock = result.stock
  return (
    <View style={s.resultCard}>
      {result.kind === 'serial' ? (
        <>
          <Text style={s.rowTitle}>Serial {result.serial.name}</Text>
          <Text>Status: {result.serial.status ?? '—'}</Text>
          <Text>Warehouse: {result.serial.warehouse ?? '—'}</Text>
          {result.serial.reference_doctype && <Text>Last movement: {result.serial.reference_doctype} {result.serial.reference_name}</Text>}
          {result.serial.warranty_period != null && <Text>Warranty period: {result.serial.warranty_period} days</Text>}
          <Text style={[s.rowTitle, { marginTop: 8 }]}>{result.serial.item_code} {result.serial.item_name ?? item?.item_name ?? ''}</Text>
        </>
      ) : (
        <Text style={s.rowTitle}>{item?.item_code} {item?.item_name ?? ''}</Text>
      )}
      {item && <Text>{[item.brand, item.item_group].filter(Boolean).join(' · ')}</Text>}
      <Text>{stock ? `On hand ${stock.onHand} · reserved ${stock.reserved}` : 'Stock levels are not visible to your role.'}</Text>
    </View>
  )
}

function Scan({ client }: { client: FrappeClient }) {
  const [permission, requestPermission] = useCameraPermissions()
  const [code, setCode] = useState('')
  const [typed, setTyped] = useState('')
  const [lookup, reload] = useAsync<ScanResult | null>(async (signal) => (code ? lookupScanned(client, code, signal) : null), [client, code])
  const last = useRef({ data: '', at: 0 })

  const onScanned = ({ data }: { data: string }) => {
    const now = Date.now()
    if (data === last.current.data && now - last.current.at < 2000) return // the camera reports the same label many times
    last.current = { data, at: now }
    setCode(data)
  }

  if (!permission) return <ActivityIndicator style={{ margin: 24 }} color={c.brand} />
  return (
    <View style={{ flex: 1 }}>
      {permission.granted ? (
        <View style={s.camera}>
          {!code && <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr', 'code128'] }} onBarcodeScanned={onScanned} />}
          {!code && <Text style={s.cameraHint}>Point the camera at a QR or Code 128 label</Text>}
        </View>
      ) : (
        <View style={s.notice}>
          <Text style={s.muted}>The camera is needed to scan labels. You can also type a code below.</Text>
          <Button label="Allow camera" onPress={() => void requestPermission()} />
        </View>
      )}
      <View style={{ padding: 12, gap: 8 }}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput style={[s.input, { flex: 1 }]} value={typed} onChangeText={setTyped} placeholder="Or type a serial / item code" autoCapitalize="none" autoCorrect={false} />
          <Button label="Look up" onPress={() => setCode(typed)} disabled={!typed.trim()} />
        </View>
        {code !== '' && lookup.status === 'loading' && <ActivityIndicator color={c.brand} />}
        {code !== '' && lookup.status === 'error' && <Notice error={lookup.error} onRetry={reload} />}
        {code !== '' && lookup.status === 'ok' && lookup.data && <ScanResultCard result={lookup.data} />}
        {code !== '' && <Button label="Scan another" primary onPress={() => { setCode(''); setTyped(''); last.current = { data: '', at: 0 } }} />}
      </View>
    </View>
  )
}

// ---------------------------------------------------------------- shell

type Tab = 'scan' | 'customers' | 'products' | 'account'

function Home({ session, client, state, serverUrl }: { session: PasswordSession; client: FrappeClient; state: Extract<SessionState, { status: 'signed-in' }>; serverUrl: string }) {
  const [tab, setTab] = useState<Tab>('scan')
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }}>
        {tab === 'scan' && <Scan client={client} />}
        {tab === 'customers' && <SearchList client={client} fetchPage={listCustomers} row={customerRow} empty="No customers yet." />}
        {tab === 'products' && <SearchList client={client} fetchPage={listItems} row={itemRow} empty="No products yet." />}
        {tab === 'account' && (
          <View style={{ padding: 16, gap: 8 }}>
            <Text style={s.rowTitle}>{state.user.fullName || state.user.email}</Text>
            <Text style={s.muted}>{state.user.email}</Text>
            <Text style={s.muted}>{serverUrl}</Text>
            <Button label="Sign out" onPress={() => void session.signOut()} />
          </View>
        )}
      </View>
      <View style={s.tabs}>
        {(['scan', 'customers', 'products', 'account'] as Tab[]).map((t) => (
          <Pressable key={t} style={s.tab} onPress={() => setTab(t)} accessibilityRole="tab">
            <Text style={[s.tabText, tab === t && { color: c.brand, fontWeight: '700' }]}>{t === 'scan' ? 'Scan' : t === 'customers' ? 'Customers' : t === 'products' ? 'Products' : 'Account'}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  )
}

export function App() {
  const [serverUrl, setServerUrl] = useState<string | undefined>()
  useEffect(() => {
    void loadServerUrl().then(setServerUrl)
  }, [])

  const built = useMemo(() => {
    if (serverUrl === undefined) return undefined
    try {
      const baseUrl = checkServer(serverUrl)
      const session = new PasswordSession({ baseUrl, auth: credentials, transport })
      return { baseUrl, session, client: new FrappeClient({ baseUrl, transport, tokens: session }) }
    } catch {
      return undefined // empty or unusable address: the sign-in form asks for one
    }
  }, [serverUrl])

  const [state, setState] = useState<SessionState>({ status: 'signed-out' })
  useEffect(() => {
    if (!built) return
    setState(built.session.getState())
    const unsubscribe = built.session.subscribe(setState)
    void built.session.restore()
    return unsubscribe
  }, [built])

  const unusable = useMemo(() => new PasswordSession({ baseUrl: 'https://invalid.invalid', auth: credentials, transport }), [])
  let body
  if (serverUrl === undefined || state.status === 'restoring') body = <ActivityIndicator style={{ flex: 1 }} color={c.brand} />
  else if (built && state.status === 'signed-in') body = <Home session={built.session} client={built.client} state={state} serverUrl={built.baseUrl} />
  else body = <Login session={built?.session ?? unusable} state={state} serverUrl={built?.baseUrl ?? serverUrl} onServer={setServerUrl} />

  return (
    <View style={s.screen}>
      <StatusBar barStyle="dark-content" />
      {body}
    </View>
  )
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.bg, paddingTop: StatusBar.currentHeight ?? 44 },
  center: { flex: 1, justifyContent: 'center', padding: 20 },
  card: { backgroundColor: c.surface, borderColor: c.border, borderWidth: 1, borderRadius: 12, padding: 20, gap: 8 },
  mark: { width: 40, height: 40, borderRadius: 8, backgroundColor: c.brand, alignItems: 'center', justifyContent: 'center' },
  markText: { color: '#fff', fontWeight: '700', fontSize: 20 },
  h1: { fontSize: 20, fontWeight: '600', color: c.text, marginBottom: 4 },
  label: { color: c.textMuted, fontSize: 12 },
  input: { borderWidth: 1, borderColor: c.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: c.surface, color: c.text },
  btn: { borderWidth: 1, borderColor: c.border, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 14, alignItems: 'center', backgroundColor: c.surface },
  btnPrimary: { backgroundColor: c.brand, borderColor: c.brand },
  btnText: { color: c.text, fontWeight: '600' },
  muted: { color: c.textMuted },
  error: { color: c.danger, backgroundColor: c.dangerSoft, padding: 10, borderRadius: 8 },
  info: { color: c.info, backgroundColor: c.infoSoft, padding: 10, borderRadius: 8 },
  notice: { margin: 12, padding: 16, backgroundColor: c.surface, borderRadius: 12, borderColor: c.border, borderWidth: 1, gap: 6 },
  noticeTitle: { color: c.danger, fontWeight: '700' },
  row: { backgroundColor: c.surface, marginHorizontal: 12, marginTop: 8, padding: 12, borderRadius: 10, borderColor: c.border, borderWidth: 1 },
  rowTitle: { fontWeight: '600', color: c.text },
  resultCard: { backgroundColor: c.surface, borderColor: c.border, borderWidth: 1, borderRadius: 12, padding: 12, gap: 2 },
  camera: { height: 280, backgroundColor: '#000', justifyContent: 'flex-end' },
  cameraHint: { color: '#fff', textAlign: 'center', padding: 8, backgroundColor: 'rgba(0,0,0,0.5)' },
  tabs: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.surface },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 14 },
  tabText: { color: c.textMuted },
})
