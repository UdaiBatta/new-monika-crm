import type { ReactNode } from 'react'
import { useParams } from 'react-router-dom'
import { getCustomer, listCustomerAddresses, listCustomerContacts, listCustomerInvoices, listCustomerOrders } from '@monika/domain'
import { useAuth } from '../auth'
import { date, dash, money, percent, text } from '../format'
import { useAsync } from '../hooks'
import { Badge, Empty, PageHeader, Show } from '../ui'
import { Button } from '@/components/ui/button'
import { RecordLink, recordPath, useWorkspace } from '../workspace'
import { Interactions } from './Interactions'

function Section<T>({ title, deps, load, empty, children }: { title: string; deps: readonly unknown[]; load: (signal: AbortSignal) => Promise<T[]>; empty: string; children: (rows: T[]) => ReactNode }) {
  const [rows, reload] = useAsync(load, deps)
  return (
    <section className="panel">
      <h2>{title}</h2>
      <Show value={rows} retry={reload} compact>
        {(data) => (data.length === 0 ? <Empty title={empty} /> : children(data))}
      </Show>
    </section>
  )
}

function Field({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="field">
      <dt className="muted">{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}

export function CustomerDetail() {
  const { name = '' } = useParams()
  const { client, state } = useAuth()
  const ws = useWorkspace()
  const user = state.status === 'signed-in' ? state.user.email : ''
  const [customer, reload] = useAsync((s) => getCustomer(client, name, s), [client, name])
  return (
    <section className="page" key={name}>
      <Show value={customer} retry={reload}>
        {(c) => (
          <>
            <PageHeader title={c.customer_name} subtitle={<>{text(c.customer_type)} · {text(c.customer_group)}</>} actions={<>{c.disabled ? <Badge tone="warning">Disabled</Badge> : <Badge tone="success">Active</Badge>}<Button size="sm" onClick={() => ws.openTab(`/r/Quotation/new?customer=${encodeURIComponent(c.name)}`)}>New quotation</Button></>} />
            <dl className="fields">
              <Field label="Territory" value={text(c.territory)} />
              <Field label="Phone" value={text(c.mobile_no)} />
              <Field label="Email" value={text(c.email_id)} />
              <Field label="GSTIN" value={text(c.gstin)} />
              <Field label="GST category" value={text(c.gst_category)} />
              <Field label="Tax ID / PAN" value={text(c.tax_id)} />
              <Field label="Payment terms" value={text(c.payment_terms)} />
              <Field label="Currency" value={text(c.default_currency)} />
              <Field label="Created" value={date(c.creation)} />
            </dl>

            <div className="grid-2">
              <Section deps={[client, c.name]} title="Contacts" load={(s) => listCustomerContacts(client, c.name, s)} empty="No contacts linked">
                {(rows) => (
                  <ul className="plain">
                    {rows.map((r) => (
                      <li key={r.name}>
                        <strong>{[r.first_name, r.last_name].filter(Boolean).join(' ') || r.name}</strong>
                        <span className="muted"> {text(r.designation) === dash ? '' : `· ${r.designation}`}</span>
                        <div className="muted">{[r.mobile_no ?? r.phone, r.email_id].filter(Boolean).join(' · ') || dash}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
              <Section deps={[client, c.name]} title="Addresses" load={(s) => listCustomerAddresses(client, c.name, s)} empty="No addresses linked">
                {(rows) => (
                  <ul className="plain">
                    {rows.map((r) => (
                      <li key={r.name}>
                        <strong>{text(r.address_title)}</strong> <Badge>{text(r.address_type)}</Badge>
                        <div>{[r.address_line1, r.city, r.state, r.pincode].filter(Boolean).join(', ') || dash}</div>
                        {r.gstin && <div className="muted">GSTIN {r.gstin}</div>}
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            </div>

            <div className="grid-2">
              <Section deps={[client, c.name]} title="Quotations" load={(s) => client.list<{ name: string; transaction_date: string; grand_total: number; status: string }>('Quotation', { fields: ['name', 'transaction_date', 'grand_total', 'status'], filters: [['party_name', '=', c.name], ['docstatus', '<', 2]], orderBy: 'transaction_date desc', pageLength: 20 }, s)} empty="No quotations yet">
                {(rows) => (
                  <table>
                    <thead><tr><th>Quotation</th><th>Date</th><th>Status</th><th className="right">Total</th></tr></thead>
                    <tbody>{rows.map((r) => <tr key={r.name}><td><RecordLink to={recordPath('Quotation', r.name)}>{r.name}</RecordLink></td><td>{date(r.transaction_date)}</td><td><Badge tone={r.status === 'Ordered' ? 'success' : r.status === 'Draft' ? 'warning' : 'info'}>{text(r.status)}</Badge></td><td className="right">{money(r.grand_total)}</td></tr>)}</tbody>
                  </table>
                )}
              </Section>
              <Interactions doctype="Customer" name={c.name} user={user} />
            </div>

            <Section deps={[client, c.name]} title="Recent sales orders" load={(s) => listCustomerOrders(client, c.name, s)} empty="No submitted sales orders">
              {(rows) => (
                <table>
                  <thead><tr><th>Order</th><th>Date</th><th>Status</th><th className="right">Delivered</th><th className="right">Billed</th><th className="right">Total</th></tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.name}><td><RecordLink to={recordPath('Sales Order', r.name)}>{r.name}</RecordLink></td><td>{date(r.transaction_date)}</td><td><Badge tone="info">{text(r.status)}</Badge></td><td className="right">{percent(r.per_delivered)}</td><td className="right">{percent(r.per_billed)}</td><td className="right">{money(r.grand_total)}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Section>

            <Section deps={[client, c.name]} title="Recent invoices" load={(s) => listCustomerInvoices(client, c.name, s)} empty="No submitted invoices">
              {(rows) => (
                <table>
                  <thead><tr><th>Invoice</th><th>Date</th><th>Status</th><th className="right">Total</th><th className="right">Outstanding</th></tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.name}><td><RecordLink to={recordPath('Sales Invoice', r.name)}>{r.name}</RecordLink></td><td>{date(r.posting_date)}</td><td><Badge tone={r.status === 'Paid' ? 'success' : r.status === 'Overdue' ? 'danger' : 'warning'}>{text(r.status)}</Badge></td><td className="right">{money(r.grand_total)}</td><td className="right">{money(r.outstanding_amount)}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Section>
          </>
        )}
      </Show>
    </section>
  )
}
