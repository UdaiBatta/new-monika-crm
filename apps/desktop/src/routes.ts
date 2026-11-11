import {
  BarChart3, Bell, TrendingUp, Gauge, ClipboardPen, CopyCheck, FileSpreadsheet, PieChart, UserCog, Boxes, ClipboardList, CreditCard, FileText, HandCoins, Landmark, LayoutDashboard, ListChecks, MessageSquareText,
  PackageCheck, Receipt, ScanBarcode, Settings, ShoppingCart, Target, Truck, Users, Warehouse, type LucideIcon,
} from 'lucide-react'

/**
 * Every place in the app: its title, icon and sidebar section. The sidebar, the tab strip and the breadcrumb all
 * read from here, so a module is described once. `doctype` is what the user must be allowed to read for the
 * module to be shown; the server still enforces permissions on every request.
 */
export interface NavItem {
  path: string
  label: string
  icon: LucideIcon
  doctype?: string
}

export interface NavSection {
  label: string
  items: NavItem[]
}

export const NAV: NavSection[] = [
  {
    label: 'Overview',
    items: [
      { path: '/', label: 'Owner dashboard', icon: LayoutDashboard },
      { path: '/tasks', label: 'My tasks', icon: ListChecks, doctype: 'ToDo' },
      { path: '/notifications', label: 'Notifications', icon: Bell, doctype: 'Notification Log' },
    ],
  },
  {
    label: 'CRM',
    items: [
      { path: '/enquiries', label: 'Enquiries', icon: MessageSquareText, doctype: 'CRM Lead' },
      { path: '/opportunities', label: 'Opportunities', icon: Target, doctype: 'CRM Deal' },
      { path: '/customers', label: 'Customers', icon: Users, doctype: 'Customer' },
      { path: '/duplicates', label: 'Possible duplicates', icon: CopyCheck, doctype: 'CRM Lead' },
    ],
  },
  {
    label: 'Sales',
    items: [
      { path: '/sales', label: 'Sales overview', icon: TrendingUp, doctype: 'Quotation' },
      { path: '/quotations', label: 'Quotations', icon: FileText, doctype: 'Quotation' },
      { path: '/orders', label: 'Sales orders', icon: ClipboardList, doctype: 'Sales Order' },
      { path: '/delivery-notes', label: 'Deliveries', icon: Truck, doctype: 'Delivery Note' },
    ],
  },
  {
    label: 'Inventory',
    items: [
      { path: '/inventory', label: 'Inventory overview', icon: Gauge, doctype: 'Bin' },
      { path: '/products', label: 'Products and stock', icon: Boxes, doctype: 'Item' },
      { path: '/serials', label: 'Serialized units', icon: ScanBarcode, doctype: 'Serial No' },
      { path: '/stock-moves', label: 'Stock movements', icon: Warehouse, doctype: 'Stock Ledger Entry' },
    ],
  },
  {
    label: 'Purchasing',
    items: [
      { path: '/purchasing', label: 'Purchasing overview', icon: Gauge, doctype: 'Purchase Order' },
      { path: '/requirements', label: 'Requirements', icon: ClipboardPen, doctype: 'Material Request' },
      { path: '/suppliers', label: 'Suppliers', icon: Landmark, doctype: 'Supplier' },
      { path: '/purchase-orders', label: 'Purchase orders', icon: ShoppingCart, doctype: 'Purchase Order' },
      { path: '/receipts', label: 'Goods receipts', icon: PackageCheck, doctype: 'Purchase Receipt' },
    ],
  },
  {
    label: 'Finance',
    items: [
      { path: '/finance', label: 'Finance overview', icon: PieChart, doctype: 'Sales Invoice' },
      { path: '/invoices', label: 'Sales invoices', icon: Receipt, doctype: 'Sales Invoice' },
      { path: '/payments', label: 'Payments', icon: CreditCard, doctype: 'Payment Entry' },
      { path: '/invoices?view=outstanding', label: 'Receivables', icon: HandCoins, doctype: 'Sales Invoice' },
      { path: '/payables', label: 'Supplier invoices', icon: BarChart3, doctype: 'Purchase Invoice' },
      { path: '/reports/receivables', label: 'Receivables report', icon: HandCoins, doctype: 'GL Entry' },
      { path: '/reports/payables', label: 'Payables report', icon: FileSpreadsheet, doctype: 'GL Entry' },
      { path: '/reports/trial-balance', label: 'Trial balance', icon: FileSpreadsheet, doctype: 'GL Entry' },
    ],
  },
  {
    label: 'Administration',
    items: [
      { path: '/people', label: 'People and access', icon: UserCog, doctype: 'Role Profile' },
      { path: '/settings', label: 'Settings', icon: Settings },
    ],
  },
]

const ALL = NAV.flatMap((s) => s.items.map((i) => ({ ...i, section: s.label })))

/** Labels for record tabs, keyed by ERPNext document type. Only these may be opened as record pages. */
export const RECORD_TYPES: Record<string, { label: string; icon: LucideIcon; list: string }> = {
  Quotation: { label: 'Quotation', icon: FileText, list: '/quotations' },
  'Sales Order': { label: 'Sales order', icon: ClipboardList, list: '/orders' },
  'Delivery Note': { label: 'Delivery', icon: Truck, list: '/delivery-notes' },
  'Sales Invoice': { label: 'Invoice', icon: Receipt, list: '/invoices' },
  'Payment Entry': { label: 'Payment', icon: CreditCard, list: '/payments' },
  'Purchase Order': { label: 'Purchase order', icon: ShoppingCart, list: '/purchase-orders' },
  'Purchase Receipt': { label: 'Goods receipt', icon: PackageCheck, list: '/receipts' },
  'Purchase Invoice': { label: 'Supplier invoice', icon: BarChart3, list: '/payables' },
  'Material Request': { label: 'Requirement', icon: ClipboardPen, list: '/requirements' },
  Item: { label: 'Product', icon: Boxes, list: '/products' },
  'Serial No': { label: 'Serial', icon: ScanBarcode, list: '/serials' },
  Supplier: { label: 'Supplier', icon: Landmark, list: '/suppliers' },
  'CRM Lead': { label: 'Enquiry', icon: MessageSquareText, list: '/enquiries' },
  'CRM Deal': { label: 'Opportunity', icon: Target, list: '/opportunities' },
}

export interface Place {
  title: string
  icon: LucideIcon
  section: string
  crumbs: { label: string; path?: string }[]
}

const decode = (s: string) => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** What a route is called, for tabs and breadcrumbs. */
export function describe(path: string): Place {
  const [pathname = '/', search = ''] = path.split('?')
  const exact = ALL.find((i) => i.path === path) ?? ALL.find((i) => i.path === pathname)
  const record = /^\/r\/([^/]+)\/(.+)$/.exec(pathname)
  if (record) {
    const doctype = decode(record[1]!)
    const name = decode(record[2]!)
    const t = RECORD_TYPES[doctype]
    const list = ALL.find((i) => i.path === t?.list)
    const isNew = name === 'new'
    return {
      title: isNew ? `New ${(t?.label ?? doctype).toLowerCase()}` : `${t?.label ?? doctype}: ${name}`,
      icon: t?.icon ?? FileText,
      section: list?.section ?? '',
      crumbs: [{ label: list?.section ?? '' }, { label: list?.label ?? doctype, path: t?.list }, { label: isNew ? 'New' : name }],
    }
  }
  const work = /^\/(receive|dispatch)\/(.+)$/.exec(pathname)
  if (work) {
    const name = decode(work[2]!)
    const receive = work[1] === 'receive'
    return { title: `${receive ? 'Receive' : 'Dispatch'}: ${name}`, icon: receive ? PackageCheck : Truck, section: 'Inventory', crumbs: [{ label: 'Inventory' }, { label: 'Inventory overview', path: '/inventory' }, { label: `${receive ? 'Receive against' : 'Dispatch against'} ${name}` }] }
  }
  const supplierEdit = /^\/suppliers\/(.+)\/edit$/.exec(pathname)
  if (supplierEdit) {
    const name = decode(supplierEdit[1]!)
    return { title: `Edit supplier: ${name}`, icon: Landmark, section: 'Purchasing', crumbs: [{ label: 'Purchasing' }, { label: 'Suppliers', path: '/suppliers' }, { label: name }] }
  }
  const customer = /^\/customers\/(.+)$/.exec(pathname)
  if (customer) {
    const name = decode(customer[1]!)
    return { title: `Customer: ${name}`, icon: Users, section: 'CRM', crumbs: [{ label: 'CRM' }, { label: 'Customers', path: '/customers' }, { label: name }] }
  }
  if (exact) {
    const view = new URLSearchParams(search).get('view')
    const suffix = view && exact.path === pathname ? ` · ${view}` : ''
    return { title: exact.label + suffix, icon: exact.icon, section: exact.section, crumbs: [{ label: exact.section }, { label: exact.label + suffix }] }
  }
  return { title: 'Monika Engineers', icon: LayoutDashboard, section: '', crumbs: [{ label: 'Monika Engineers' }] }
}

/** Which sidebar entry a route belongs to (records highlight their module). */
export function moduleOf(path: string): string {
  const [pathname = '/'] = path.split('?')
  if (ALL.some((i) => i.path === path)) return path
  const record = /^\/r\/([^/]+)\//.exec(pathname)
  if (record) return RECORD_TYPES[decode(record[1]!)]?.list ?? '/'
  if (pathname.startsWith('/customers')) return '/customers'
  if (pathname.startsWith('/suppliers/')) return '/suppliers'
  if (pathname.startsWith('/receive/') || pathname.startsWith('/dispatch/')) return '/inventory'
  return pathname
}
