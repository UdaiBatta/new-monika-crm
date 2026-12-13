import { ApiError, type FrappeClient } from '@monika/api-client'
import { saveDraft } from './transactions'

export const enquiryKinds = ['Business enquiry', 'Accounts related']
export const workStages = [
  'New enquiry', 'Checking availability', 'Quotation pending', 'Quotation sent',
  'Follow-up required', 'PO received - delivery pending', 'Work in progress',
  'Cannot supply', 'Ready for billing', 'Billed - dispatch pending',
  'Dispatched', 'Awaiting acknowledgement', 'Issue reported', 'Delivered and closed',
]

export interface EnquiryWork {
  kind: string
  request: string
  stage: string
  hold: boolean
  reason: string
  review: string
}

export function readWork(row: Record<string, unknown>): EnquiryWork {
  const field = (key: string) => String(row['custom_me_' + key] ?? '')
  return { kind: field('kind'), request: field('request'), stage: field('stage'),
    hold: Number(field('hold')) === 1, reason: field('reason'), review: field('review') }
}

export function workFields(w: EnquiryWork) {
  if (!enquiryKinds.includes(w.kind)) throw new ApiError('validation', 'Choose the enquiry type.')
  if (w.kind === 'Business enquiry' && !workStages.includes(w.stage)) throw new ApiError('validation', 'Choose the current stage.')
  if (w.hold && (!w.reason.trim() || !w.review)) throw new ApiError('validation', 'Enter the reason and the next review date.')
  return {
    custom_me_kind: w.kind, custom_me_request: w.request.trim(),
    custom_me_stage: w.kind === 'Business enquiry' ? w.stage : '',
    custom_me_hold: Number(w.hold), custom_me_reason: w.hold ? w.reason.trim() : '',
    custom_me_review: w.hold ? w.review : null,
  }
}

export async function updateWork(client: FrappeClient, name: string, modified: string, work: EnquiryWork) {
  if (!modified || !name) throw new ApiError('validation', 'Reload the enquiry before changing its labels.')
  const saved = await saveDraft(client, 'CRM Lead', name, workFields(work), modified)
  const result = readWork(saved)
  if (result.kind !== work.kind || result.hold !== work.hold || (work.kind === 'Business enquiry' && result.stage !== work.stage)) {
    throw new ApiError('invalid_response', 'Could not confirm the labels. Reload before trying again.')
  }
  return result
}
