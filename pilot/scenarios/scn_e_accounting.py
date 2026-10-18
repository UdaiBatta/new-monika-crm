"""Scenario E (Accounting): invoice from the delivery, partial payment, receivable balance, ledger entries,
stock-to-ledger agreement, period lock. Base ERPNext only (no GST app installed yet). Synthetic data."""
import frappe
from frappe.utils import add_days, flt, nowdate

from common import COMPANY, attempt, expect_error, rec, summary


def run():
    from erpnext.accounts.doctype.payment_entry.payment_entry import get_payment_entry
    from erpnext.accounts.utils import get_stock_and_account_balance
    from erpnext.stock.doctype.delivery_note.delivery_note import make_sales_invoice

    dn_name = frappe.db.get_value("Delivery Note", {"company": COMPANY, "docstatus": 1, "is_return": 0}, "name", order_by="creation desc")
    rec("E", "a submitted delivery note is available", bool(dn_name), dn_name)
    if not dn_name:
        return summary("E")

    def make_invoice():
        si = make_sales_invoice(dn_name)
        si.insert(ignore_permissions=True)
        si.submit()
        return si

    si = attempt("E", "sales invoice created from the delivery note and submitted", make_invoice)
    if not si:
        return summary("E")

    expected = 27500 * 1 + 14200 * 1 + 450 * 12  # one VFD was returned after delivery
    rec("E", "invoice bills only what stayed delivered (1 VFD + 1 PLC + 12 MCB = 47,100)", abs(si.grand_total - expected) < 0.01, f"{si.name} {si.grand_total}")
    rec("E", "invoice is fully outstanding before any payment", abs(si.outstanding_amount - si.grand_total) < 0.01, si.outstanding_amount)

    frappe.db.commit()
    gl = frappe.get_all("GL Entry", filters={"voucher_type": "Sales Invoice", "voucher_no": si.name, "is_cancelled": 0},
                        fields=["account", "debit", "credit"])
    debit, credit = sum(g.debit for g in gl), sum(g.credit for g in gl)
    rec("E", "invoice general-ledger entries balance (debit = credit)", abs(debit - credit) < 0.01 and debit > 0, f"debit={debit} credit={credit} lines={len(gl)}")
    debtors = [g for g in gl if "Debtors" in g.account]
    rec("E", "receivable (Debtors) debited with the invoice total", debtors and abs(debtors[0].debit - si.grand_total) < 0.01, debtors)

    def part_pay():
        pe = get_payment_entry("Sales Invoice", si.name)
        pe.paid_amount = pe.received_amount = 20000
        pe.reference_no, pe.reference_date = "SYN-NEFT-0001", nowdate()
        pe.references[0].allocated_amount = 20000
        pe.insert(ignore_permissions=True)
        pe.submit()
        return pe

    pe = attempt("E", "partial payment of 20,000 recorded against the invoice", part_pay)
    frappe.db.commit()
    si.reload()
    rec("E", "outstanding falls to 27,100 and status is Partly Paid", abs(si.outstanding_amount - (si.grand_total - 20000)) < 0.01 and si.status == "Partly Paid",
        f"{si.outstanding_amount} {si.status}")

    from erpnext.accounts.report.accounts_receivable.accounts_receivable import execute as ar_report
    cols, rows = ar_report(frappe._dict({"company": COMPANY, "report_date": nowdate(), "party_type": "Customer", "party": [si.customer],
                                         "ageing_based_on": "Due Date", "range": "30, 60, 90, 120"}))[:2]
    inv_row = next((r for r in rows if r.get("voucher_no") == si.name), None)
    rec("E", "accounts-receivable report shows the outstanding balance of 27,100", bool(inv_row) and abs(flt(inv_row.get("outstanding")) - (si.grand_total - 20000)) < 0.01,
        inv_row and {k: inv_row.get(k) for k in ("invoiced", "paid", "outstanding")})

    # whole-ledger integrity
    totals = frappe.db.sql("select sum(debit), sum(credit) from `tabGL Entry` where is_cancelled=0 and company=%s", COMPANY)[0]
    rec("E", "whole ledger balances (total debit = total credit)", abs(flt(totals[0]) - flt(totals[1])) < 0.01, totals)
    bad = frappe.db.sql("""select voucher_no from `tabGL Entry` where is_cancelled=0 and company=%s group by voucher_type, voucher_no
        having abs(sum(debit)-sum(credit)) > 0.01""", COMPANY)
    rec("E", "no voucher is individually unbalanced", not bad, bad[:3])

    # stock value in the ledger equals stock value in the books (perpetual inventory)
    stock_acc = frappe.db.get_value("Company", COMPANY, "default_inventory_account")
    rec("E", "perpetual inventory is on (stock posts to the ledger)", bool(frappe.db.get_value("Company", COMPANY, "enable_perpetual_inventory")), stock_acc)
    if stock_acc:
        acc_bal, stock_bal, _ = get_stock_and_account_balance(stock_acc, nowdate(), COMPANY)
        rec("E", "stock-in-hand account equals the stock ledger value", abs(flt(acc_bal) - flt(stock_bal)) < 0.01, f"account={acc_bal} stock={stock_bal}")
    cogs = frappe.db.sql("select sum(debit) from `tabGL Entry` where is_cancelled=0 and voucher_type='Delivery Note' and account like 'Cost of Goods Sold%%'")[0][0]
    rec("E", "delivery posted cost of goods sold", flt(cogs) > 0, cogs)

    # financial period control: a closed period must refuse back-dated postings
    # Stable v16 keeps the freeze on the Company (accounts_frozen_till_date), not on Accounts Settings.
    old = frappe.db.get_value("Company", COMPANY, "accounts_frozen_till_date")
    frappe.db.set_value("Company", COMPANY, "accounts_frozen_till_date", add_days(nowdate(), -1))
    frappe.db.commit()

    def backdated():
        d = frappe.get_doc({"doctype": "Sales Invoice", "customer": si.customer, "company": COMPANY, "posting_date": add_days(nowdate(), -2),
                            "set_posting_time": 1, "items": [{"item_code": "SYN-MCB-2P20", "qty": 1, "rate": 470, "warehouse": "Stores - MTC", "use_serial_batch_fields": 1}], "update_stock": 0})
        d.insert(ignore_permissions=True)
        d.submit()
    expect_error("E", "posting into a frozen (closed) period is refused", backdated)
    frappe.db.rollback()
    frappe.db.set_value("Company", COMPANY, "accounts_frozen_till_date", old)
    frappe.db.commit()

    # cancel and amend: a posted invoice can be reversed, not edited
    attempt("E", "payment can be cancelled and the receivable is restored", lambda: _cancel_payment(pe, si))
    frappe.db.commit()
    summary("E")


def _cancel_payment(pe, si):
    pe.reload()
    pe.cancel()
    si.reload()
    return abs(si.outstanding_amount - si.grand_total) < 0.01 and pe.docstatus == 2
