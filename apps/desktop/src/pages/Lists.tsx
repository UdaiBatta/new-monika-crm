import { useSearchParams } from 'react-router-dom'
import { recordPath, useWorkspace } from '../workspace'
import {
  listCustomers, listDeals, listItems, listLeads, stockForItems, enquiryKinds, workStages, localDay,
  type CustomerRow, type DealRow, type ItemRow, type LeadRow, type Page, type StockLevel,
} from '@monika/domain'
import { isApiError, type FilterTuple } from '@monika/api-client'
import { ListPage, type Column } from '../ListPage'
import { date, dash, money, percent, qty, text } from '../format'
import { Badge } from '../ui'
import { Button } from '@/components/ui/button'

export function Customers() {
  const { openTab } = useWorkspace()
  const columns: Column<CustomerRow>[] = [
    { header: 'Customer', sortField: 'customer_name', render: (r) => <strong>{r.customer_name}</strong> },
    { header: 'Group', sortField: 'customer_group', render: (r) => text(r.customer_group) },
    { header: 'Territory', sortField: 'territory', render: (r) => text(r.territory) },
    { header: 'Phone', render: (r) => text(r.mobile_no) },
    { header: 'Email', render: (r) => text(r.email_id) },
    { header: 'Updated', sortField: 'modified', render: (r) => date(r.modified) },
  ]
  return (
    <ListPage
      title="Customers"
      subtitle="Organisations you sell to"
      searchPlaceholder="Search name, phone or email"
      columns={columns}
      defaultSort={{ field: 'modified', dir: 'desc' }}
      fetch={listCustomers}
      rowKey={(r) => r.name}
      onOpen={(r) => openTab(`/customers/${encodeURIComponent(r.name)}`)}
      emptyTitle="No customers yet"
      emptyHint="Customers appear here once they are created or an opportunity is won."
    />
  )
}

export function Enquiries() {
  const { openTab } = useWorkspace()
  const today = localDay(new Date())
  const columns: Column<LeadRow>[] = [
    { header: 'Contact', sortField: 'lead_name', render: r => <><strong>{text(r.lead_name)}</strong><div>{r.mobile_no}</div></> },
    { header: 'Organisation', sortField: 'organization', render: r => <>{text(r.organization)}<div className="line-clamp-2 text-muted-foreground">{r.custom_me_request}</div></> },
    { header: 'Work stage', render: r => <>
      <span className={r.custom_me_stage === 'Issue reported' ? 'font-semibold text-danger' : 'font-medium'}>{r.custom_me_stage || r.custom_me_kind || 'Needs a label'}</span>
      {!!r.custom_me_hold && <strong className="block text-danger">On hold · {r.custom_me_review && r.custom_me_review <= today ? 'Review due' : 'Review'} {date(r.custom_me_review)}</strong>}
    </> },
    { header: 'CRM status', sortField: 'status', render: r => <>{r.converted ? 'Converted' : text(r.status)}<div className="text-muted-foreground">{r.source}</div></> },
    { header: 'Owner', render: r => r.lead_owner || 'Unassigned' },
    { header: 'Updated', sortField: 'modified', render: (r) => date(r.modified) },
  ]
  return (
    <div className="enquiry-inbox"><ListPage
      title="Enquiries"
        subtitle="Find a request, check who is handling it and update its label."
        searchPlaceholder="Search contact, phone, company or request"
        views={[
          { label: 'On hold', filters: [['custom_me_hold', '=', 1]] },
          { label: 'Review due', filters: [['custom_me_hold', '=', 1], ['custom_me_review', '<=', today]] },
          ...enquiryKinds.map(label => ({ label, filters: [['custom_me_kind', '=', label] as FilterTuple] })),
          ...workStages.map(label => ({ label, filters: [['custom_me_stage', '=', label] as FilterTuple] })),
        ]}
      columns={columns}
      defaultSort={{ field: 'modified', dir: 'desc' }}
      fetch={listLeads}
      rowKey={(r) => r.name}
      onOpen={(r) => openTab(recordPath('CRM Lead', r.name))}
      actions={<Button size="sm" onClick={() => openTab(recordPath('CRM Lead', 'new'))}>New enquiry</Button>}
        emptyTitle="No matching enquiries"
        emptyHint="Clear your search or choose All records to see more."
      /></div>
  )
}

export function Opportunities() {
  const { openTab } = useWorkspace()
  const columns: Column<DealRow>[] = [
    { header: 'Organisation', sortField: 'organization', render: (r) => <strong>{text(r.organization)}</strong> },
    { header: 'Contact', render: (r) => text(r.lead_name) },
    { header: 'Status', sortField: 'status', render: (r) => <Badge tone="info">{text(r.status)}</Badge> },
    { header: 'Value', sortField: 'deal_value', align: 'right', render: (r) => money(r.deal_value, r.currency) },
    { header: 'Chance', align: 'right', render: (r) => percent(r.probability) },
    { header: 'Expected close', sortField: 'expected_closure_date', render: (r) => date(r.expected_closure_date) },
    { header: 'Owner', render: (r) => text(r.deal_owner) },
  ]
  return (
    <ListPage
      title="Opportunities"
      subtitle="Qualified deals (CRM Deal)"
      searchPlaceholder="Search organisation, contact or status"
      columns={columns}
      defaultSort={{ field: 'modified', dir: 'desc' }}
      fetch={listDeals}
      rowKey={(r) => r.name}
      onOpen={(r) => openTab(recordPath('CRM Deal', r.name))}
      emptyTitle="No opportunities yet"
      emptyHint="Convert an enquiry to start tracking a deal."
    />
  )
}

/** Item row plus stock; `stock` is undefined when the signed-in role may not read stock. */
type ProductRow = ItemRow & { stock?: StockLevel }

export async function listProducts(...args: Parameters<typeof listItems>): Promise<Page<ProductRow>> {
  const [client, q, signal] = args
  const page = await listItems(client, q, signal)
  try {
    const stock = await stockForItems(client, page.rows.map((r) => r.item_code), signal)
    return { ...page, rows: page.rows.map((r) => ({ ...r, stock: stock[r.item_code] })) }
  } catch (e) {
    if (isApiError(e) && (e.code === 'forbidden' || e.code === 'invalid_response')) return page // list still useful without stock
    throw e
  }
}

export function Products() {
  const { openTab } = useWorkspace()
  const [sp] = useSearchParams()
  const columns: Column<ProductRow>[] = [
    { header: 'Code', sortField: 'item_code', render: (r) => <strong>{r.item_code}</strong> },
    { header: 'Name', sortField: 'item_name', render: (r) => text(r.item_name) },
    { header: 'Group', sortField: 'item_group', render: (r) => text(r.item_group) },
    { header: 'Brand', sortField: 'brand', render: (r) => text(r.brand) },
    { header: 'Tracking', render: (r) => (r.has_serial_no ? <Badge tone="success">Serial</Badge> : <Badge>None</Badge>) },
    { header: 'On hand', align: 'right', render: (r) => (r.stock ? `${qty(r.stock.onHand)} ${r.stock_uom ?? ''}` : dash) },
    { header: 'Reserved', align: 'right', render: (r) => (r.stock ? qty(r.stock.reserved) : dash) },
    { header: 'Std. rate', align: 'right', render: (r) => money(r.standard_rate) },
  ]
  return (
    <ListPage
      title="Products & stock"
      subtitle="Item master with live stock from all warehouses"
      searchPlaceholder="Search code, name, brand or group"
      columns={columns}
      defaultSort={{ field: 'item_code', dir: 'asc' }}
      fetch={listProducts}
      rowKey={(r) => r.name}
      initialSearch={sp.get('q') ?? ''}
      onOpen={(r) => openTab(recordPath('Item', r.item_code))}
      emptyTitle="No products yet"
      emptyHint="Items created in the item master will appear here."
    />
  )
}
