import { session, xeroApi, json } from './_xero.mjs';

// GET /api/xero-contracts?from=YYYY-MM-DD[&contacts=id,id]
// Sales invoices and credit notes dated from `from`, WITH their lines, for the Contract tracker on the Performance page.
//   -> { from, invoices: [{ id, number, reference, contactId, contactName, date, status, heading, subTotal, total, credited,
//                           lines: [{ d, q, u, a }] }],
//        creditNotes: [{ id, number, reference, contactId, contactName, date, status, subTotal, remaining,
//                        allocations: [{ invoiceId, number, amount }] }], fetchedAt }
// All amounts exclude GST. credited = credit notes applied to the invoice; remaining = credit not yet applied to any invoice.
// Draft and awaiting-approval invoices are included (status says which); voided and deleted ones are not.
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dt = s => { const [y, m, d] = s.split('-').map(Number); return `DateTime(${y},${m},${d})`; };
const iso = s => { const m = /\/Date\((\d+)/.exec(s || ''); return m ? new Date(+m[1]).toISOString().slice(0, 10) : (s || '').slice(0, 10); };
const num = v => { const n = parseFloat(v); return isFinite(n) ? n : 0; };
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
// Share of a GST-inclusive amount that is not GST, using the document's own totals
const exGst = (amount, doc) => { const t = num(doc.Total); return t ? r2(num(amount) * num(doc.SubTotal) / t) : r2(num(amount)); };

export function lineRows(doc) {
  const incl = doc.LineAmountTypes === 'Inclusive';
  const lines = [];
  let heading = '';
  for (const l of doc.LineItems || []) {
    const has = l.LineAmount != null && (num(l.LineAmount) !== 0 || l.AccountCode);
    if (!has) { if (!heading && l.Description) heading = String(l.Description); continue; }   // description-only line = the invoice heading
    lines.push({ d: l.Description || '', q: num(l.Quantity), u: num(l.UnitAmount), a: r2(num(l.LineAmount) - (incl ? num(l.TaxAmount) : 0)) });
  }
  return { heading, lines };
}
export const invoiceRow = i => ({
  id: i.InvoiceID, number: i.InvoiceNumber || '', reference: i.Reference || '', contactId: i.Contact?.ContactID || '', contactName: i.Contact?.Name || '',
  date: iso(i.DateString || i.Date), status: i.Status, subTotal: num(i.SubTotal), total: num(i.Total), credited: exGst(i.AmountCredited, i), ...lineRows(i)
});
export const creditRow = c => ({
  id: c.CreditNoteID, number: c.CreditNoteNumber || '', reference: c.Reference || '', contactId: c.Contact?.ContactID || '', contactName: c.Contact?.Name || '',
  date: iso(c.DateString || c.Date), status: c.Status, subTotal: num(c.SubTotal), remaining: exGst(c.RemainingCredit, c),
  allocations: (c.Allocations || []).map(a => ({ invoiceId: a.Invoice?.InvoiceID || '', number: a.Invoice?.InvoiceNumber || '', amount: exGst(a.Amount, c) })),
  ...lineRows(c)
});

// Paged calls return the lines (100 documents a page)
async function paged(t, path, key, max = 15) {
  const out = [];
  for (let page = 1; page <= max; page++) {
    const r = await xeroApi(t, `${path}&page=${page}`);
    const list = r[key] || [];
    out.push(...list);
    if (list.length < 100) break;
  }
  return out;
}

export default async (req) => {
  const u = new URL(req.url);
  const from = u.searchParams.get('from') || '';
  if (!DAY.test(from)) return json({ error: 'from date is needed (YYYY-MM-DD)' }, 400);
  const ids = (u.searchParams.get('contacts') || '').split(',').map(s => s.trim()).filter(s => GUID.test(s));
  const contacts = ids.length ? `&ContactIDs=${ids.join(',')}` : '';
  try {
    const t = await session();
    const where = type => encodeURIComponent(`Type=="${type}" AND Date>=${dt(from)}`);
    const [inv, cn] = await Promise.all([
      paged(t, `/Invoices?where=${where('ACCREC')}&Statuses=DRAFT,SUBMITTED,AUTHORISED,PAID${contacts}&order=Date`, 'Invoices'),
      paged(t, `/CreditNotes?where=${where('ACCRECCREDIT')}&order=Date`, 'CreditNotes').then(v => ({ ok: true, v }), e => ({ ok: false, e }))
    ]);
    const creditNotes = cn.ok ? cn.v.filter(c => ['AUTHORISED', 'PAID'].includes(c.Status) && (!ids.length || ids.includes(c.Contact?.ContactID))).map(creditRow) : [];
    return json({
      from, invoices: inv.map(invoiceRow).sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number)),
      creditNotes, creditError: cn.ok ? null : cn.e.message, fetchedAt: new Date().toISOString()
    });
  } catch (e) { return json({ error: e.message, needsReconnect: /not connected|401|403|not authori[sz]ed/i.test(e.message) }, 502); }
};
