import { z } from 'zod'
import { isApiError, type FilterTuple, type FrappeClient } from '@monika/api-client'
import { itemSpec, stockForItems, type ItemRow, type StockLevel } from './records'
import { parseRows } from './paging'

const text = z.string().nullable().optional()
const num = z.number().nullable().optional()

export const serialSchema = z.object({
  name: z.string(),
  item_code: z.string(),
  item_name: text,
  status: text,
  warehouse: text,
  warranty_period: num,
  reference_doctype: text,
  reference_name: text,
  posting_date: text,
})
export type SerialRecord = z.infer<typeof serialSchema>

/** Only these fields are requested, so cost fields on the Serial No record never reach a phone. */
const SERIAL_FIELDS = ['name', 'item_code', 'item_name', 'status', 'warehouse', 'warranty_period', 'reference_doctype', 'reference_name', 'posting_date']

/** On the stable Frappe/ERPNext release the Serial No's name is the serial number itself (globally unique). */
export async function findSerial(c: FrappeClient, serial: string, signal?: AbortSignal): Promise<SerialRecord | null> {
  const rows = await c.list<unknown>('Serial No', { fields: SERIAL_FIELDS, filters: [['name', '=', serial]], pageLength: 1 }, signal)
  return parseRows(serialSchema, rows, 'serial number')[0] ?? null
}

async function findItem(c: FrappeClient, code: string, signal?: AbortSignal): Promise<ItemRow | null> {
  const attempts: FilterTuple[][] = [[['name', '=', code]], [['Item Barcode', 'barcode', '=', code]]]
  for (const filters of attempts) {
    const rows = await c.list<unknown>('Item', { fields: itemSpec.fields, filters, pageLength: 1 }, signal)
    const item = parseRows(itemSpec.schema, rows, 'item')[0]
    if (item) return item
  }
  return null
}

export type ScanResult =
  | { kind: 'serial'; serial: SerialRecord; item: ItemRow | null; stock: StockLevel | undefined }
  | { kind: 'item'; item: ItemRow; stock: StockLevel | undefined }
  | { kind: 'none'; code: string }

/**
 * What a scanned QR or Code128 label refers to: a serial number first, otherwise an item code or item barcode.
 * The label format is not decided yet (manufacturer vs internal serials), so the text is used as it is.
 * A role without access to serial numbers gets a `forbidden` error; it is not silently treated as "not found".
 */
export async function lookupScanned(c: FrappeClient, scanned: string, signal?: AbortSignal): Promise<ScanResult> {
  const code = scanned.trim()
  if (!code) return { kind: 'none', code }
  const stockOf = async (itemCode: string): Promise<StockLevel | undefined> => {
    try {
      return (await stockForItems(c, [itemCode], signal))[itemCode]
    } catch (e) {
      if (isApiError(e) && (e.code === 'forbidden' || e.code === 'invalid_response')) return undefined // stock not visible to this role
      throw e
    }
  }
  const serial = await findSerial(c, code, signal)
  if (serial) {
    const item = await findItem(c, serial.item_code, signal).catch(() => null)
    return { kind: 'serial', serial, item, stock: await stockOf(serial.item_code) }
  }
  const item = await findItem(c, code, signal)
  return item ? { kind: 'item', item, stock: await stockOf(item.item_code) } : { kind: 'none', code }
}
