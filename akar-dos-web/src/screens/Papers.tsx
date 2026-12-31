import type { ReactNode } from 'react';
import { emi } from '../catalog';
import { day, inr, rupeesInWords, carName } from '../ui';
import type { Booking } from './Bookings';
import type { Breakdown, Company, Finance, Quotation, QuoteLine } from './Quotations';

/** The common frame of every printed paper. */
export function PaperPage({ s, title, meta, stamp, children, signs }: { s: Company; title: string; meta: Array<[string, string]>; stamp?: string; children: ReactNode; signs: string[] }) {
  const contact = [s.companyPhone, s.companyEmail].filter(Boolean).join('  |  ');
  const tax = [s.companyGstin && `GSTIN ${s.companyGstin}`, s.companyPan && `PAN ${s.companyPan}`].filter(Boolean).join('  |  ');
  const branches = s.companyBranches.split('\n').filter((b) => b.trim());
  return (
    <article className="paper">
      {stamp ? <div className="stamp" aria-hidden="true">{stamp}</div> : null}
      <header className="paper-head">
        <img src="/logo.png" alt="" />
        <div><strong>{s.companyName}</strong>{[s.companyAddress, contact, tax].filter(Boolean).map((l) => <span key={l}>{l}</span>)}</div>
        <h2>{title}</h2>
      </header>
      <dl className="paper-meta">{meta.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {children}
      <div className="signs">{signs.map((x) => <span key={x}>{x}</span>)}</div>
      {branches.length ? <footer className="paper-foot">{branches.map((b) => <span key={b}>{b}</span>)}</footer> : null}
    </article>
  );
}

type Row = [string, number | string | null | undefined];
const Facts = ({ title, rows }: { title: string; rows: Row[] }) => {
  const list = rows.filter(([, v]) => v);
  return <section className="facts"><h3>{title}</h3><dl>{list.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section>;
};
const Terms = ({ title, text, wide = false }: { title: string; text: string; wide?: boolean }) => {
  const list = text.split('\n').map((t) => t.replace(/^\s*\d+[.)]\s*/, '').trim()).filter(Boolean);
  return list.length ? <section className={wide ? 'terms wide' : 'terms'}><h3>{title}</h3><ol>{list.map((t) => <li key={t}>{t}</li>)}</ol></section> : null;
};
const GrandTotal = ({ label, amount }: { label: string; amount: number }) => <><div className="grand"><span>{label}</span><b>{inr(amount)}</b></div><p className="in-words">{rupeesInWords(amount)}</p></>;
const Amounts = ({ title, rows, total }: { title: string; rows: Row[]; total?: [string, number] }) => (
  <table className="amounts">
    <thead><tr><th>{title}</th><th>Amount</th></tr></thead>
    <tbody>
      {rows.map(([k, v]) => <tr key={k}><td>{k}</td><td>{typeof v === 'number' ? inr(v) : v}</td></tr>)}
      {total ? <tr className="sub"><td>{total[0]}</td><td>{inr(total[1])}</td></tr> : null}
    </tbody>
  </table>
);

const sum = (list: Array<{ amount: number }>) => list.reduce((s, l) => s + l.amount, 0);
const rowsOf = (list: QuoteLine[]): Row[] => list.map((l) => [l.label, l.amount]);
const discountsOf = (b: Breakdown): Row[] => [...rowsOf(b.discounts), ...(b.additionalDiscount ? [['Additional discount', b.additionalDiscount] as Row] : []), ...(b.sss ? [['SSS', b.sss] as Row] : [])];
const discountTotal = (b: Breakdown) => b.exShowroom - b.billingPrice;
const own = (b: Breakdown): Row[] => (b.insuranceBy === 'CUSTOMER' ? [['Insurance', "Customer's own"]] : []);
const party = (l: { name: string; mobile: string; email: string | null; address: string | null; details: Record<string, string> }): Row[] => [
  ['Name', l.name], ['S/O, D/O, W/O', l.details.guardian], ['Mobile', l.mobile], ['Email', l.email],
  ['Address', [l.address, l.details.city, l.details.pin].filter(Boolean).join(', ')],
];
const loanRows = (f: Finance, total: number): Row[] => {
  const monthly = emi(f);
  return [
    ['Bank (HPN)', f.bank], ['Arranged by', f.by === 'SHOWROOM' ? 'Showroom' : 'Customer'], ['Loan amount', f.amount ? inr(f.amount) : ''], ['Down payment', f.amount && f.amount < total ? inr(total - f.amount) : ''],
    ['Period', f.months ? `${f.months} months${f.rate ? ` at ${f.rate}%` : ''}` : ''], ['Monthly instalment, about', monthly ? inr(Math.round(monthly)) : ''],
  ];
};

export function QuotationPaper({ q }: { q: Quotation }) {
  const b = q.breakdown;
  const receivable = b.total + discountTotal(b);
  const accessories: Row[] = b.accessories.length ? [[`Accessories (${b.accessories.length})`, b.accessoryTotal]] : [];
  const discounts = discountsOf(b);
  return (
    <PaperPage s={q.settings} title="Quotation" meta={[['Quotation no.', `${q.number}, version ${q.version}`], ['Date', day(q.createdAt)], ['Valid until', day(q.validUntil)], ['Sales advisor', q.lead.assignedTo.name]]}
      signs={['Customer', 'Sales advisor', `For ${q.settings.companyName}`]}>
      <div className="two">
        <Facts title="Customer" rows={party(q.lead)} />
        <Facts title="Car" rows={[['Model', q.model], ['Variant', q.variant], ['Fuel', q.fuel], ['Year', String(q.modelYear)], ['Colour', q.colour]]} />
      </div>
      <div className="two">
        <Amounts title="Price" rows={[['Ex-showroom price', b.exShowroom], ...(b.tcs ? [['TCS', b.tcs] as Row] : []), ...rowsOf(b.charges), ...own(b), ...accessories]} total={['Total', receivable]} />
        <div>
          {discounts.length ? <Amounts title="Discounts" rows={discounts} total={['Total discount', discountTotal(b)]} /> : null}
          {q.finance ? <Facts title="Loan" rows={loanRows(q.finance, b.total)} /> : null}
          {b.accessories.length ? <section className="facts"><h3>Accessories</h3><p>{b.accessories.map((a) => `${a.name} ${inr(a.price)}`).join(', ')}</p></section> : null}
        </div>
      </div>
      <GrandTotal label="On-road price to pay" amount={b.total} />
      {q.status === 'PENDING_APPROVAL' ? <p className="fine">The additional discount is subject to final approval at booking.</p> : null}
      {q.settings.bankDetails ? <section className="terms"><h3>Pay to</h3><p className="pre">{q.settings.bankDetails}</p></section> : null}
      <Terms title="Terms" text={`${q.settings.quotationTerms}${q.settings.cancellationCharge ? `\nIf a booking is cancelled, ${inr(q.settings.cancellationCharge)} is charged.` : ''}`} />
    </PaperPage>
  );
}

function gstRate(s: Company, car: { model: string; fuel: string }): number {
  if (/^(ev|electric)$/i.test(car.fuel)) return s.gstEvPercent;
  const high = s.gstHighModels.split(/[,\n]/).map((m) => m.trim().toLowerCase()).filter(Boolean);
  return high.some((m) => car.model.toLowerCase().startsWith(m)) ? s.gstHighPercent : s.gstPercent;
}

export function ProformaPaper({ q }: { q: Quotation }) {
  const { breakdown: b, settings: s, lead } = q;
  const unit = q.bookings[0]?.unit;
  const rate = gstRate(s, q);
  const taxable = b.billingPrice / (1 + rate / 100);
  const half = (b.billingPrice - taxable) / 2;
  const rows: Array<[string, string, number]> = [
    [`${carName(q)}, ${q.fuel}, ${q.modelYear}`, '8703', b.exShowroom],
    ...(discountTotal(b) ? [['Less: discounts', '', -discountTotal(b)] as [string, string, number], ['Price of the car after discount, GST included', '', b.billingPrice] as [string, string, number]] : []),
    ...(b.tcs ? [['TCS', '', b.tcs] as [string, string, number]] : []),
    ...b.charges.map((c): [string, string, number] => [c.label, '', c.amount]),
    ...(b.accessories.length ? [[`Accessories: ${b.accessories.map((a) => a.name).join(', ')}`, '', b.accessoryTotal] as [string, string, number]] : []),
  ];
  return (
    <PaperPage s={s} title="Proforma invoice" stamp="PROFORMA" meta={[['Proforma no.', `PI-${q.number}`], ['Date', day(q.createdAt)], ['Valid until', day(q.validUntil)], ['Quotation', `${q.number}, version ${q.version}`]]} signs={['Customer', `For ${s.companyName}`]}>
      <p className="fine">Not a tax invoice. For loan and information only.</p>
      <div className="two">
        <Facts title="Buyer" rows={[...party(lead), ['PAN', lead.details.pan], ['GSTIN', lead.details.gstin]]} />
        <Facts title="Car" rows={[['Model', q.model], ['Variant', q.variant], ['Fuel', q.fuel], ['Year', String(q.modelYear)], ['Colour', q.colour], ['Chassis no.', unit?.vin], ['Engine no.', unit?.engineNo], ['Hypothecation', q.finance?.bank]]} />
      </div>
      <table className="amounts items">
        <thead><tr><th>Particulars</th><th>HSN</th><th>Amount</th></tr></thead>
        <tbody>
          {rows.map(([label, hsn, amount]) => <tr key={label} className={label.startsWith('Price of the car after') ? 'sub' : ''}><td>{label}</td><td>{hsn}</td><td>{amount < 0 ? `− ${inr(-amount)}` : inr(amount)}</td></tr>)}
        </tbody>
      </table>
      <GrandTotal label="Total amount" amount={b.total} />
      <div className="two">
        <Facts title={`GST inside the car price (${rate}%)`} rows={[['Taxable value', inr(taxable)], [`CGST ${rate / 2}%`, inr(half)], [`SGST ${rate / 2}%`, inr(half)], ['Place of supply', s.companyState]]} />
        {q.finance ? <Facts title="Loan" rows={loanRows(q.finance, b.total)} /> : <span />}
      </div>
      {s.bankDetails ? <section className="terms"><h3>Bank account for payment</h3><p className="pre">{s.bankDetails}</p></section> : null}
      <Terms title="Terms" text={s.proformaTerms} />
    </PaperPage>
  );
}

const MODE: Record<string, string> = { UPI: 'UPI', BANK: 'Bank transfer', CARD: 'Card', CHEQUE: 'Cheque', CASH: 'Cash', LOAN: 'Bank loan', EXCHANGE: 'Old car value' };

/** Order booking and commitment form. */
export function BookingPaper({ b }: { b: Booking }) {
  const s = b.settings;
  const step = (code: string) => b.steps.find((x) => x.code === code)?.data ?? {};
  const papers = step('DOCUMENTS');
  const loan = step('LOAN');
  const d = b.lead.details;
  const bill = { ...b.quotation.breakdown, accessories: b.accessories, accessoryTotal: Number(b.accessoryTotal), total: b.total };
  const of = (...groups: Array<QuoteLine['group']>) => bill.charges.filter((c) => groups.includes(c.group));
  const yes = (label: string, amount: number): [string, string, string] => [label, amount ? 'Yes' : 'No', amount ? inr(amount) : ''];
  const addOns = of('ADDON');
  const price = [
    yes('Ex-showroom price', bill.exShowroom),
    yes(`Insurance${addOns.length ? ` with ${addOns.map((a) => a.label.toLowerCase()).join(', ')}` : ''}`, sum(of('INSURANCE', 'ADDON'))),
    yes('Accessories', bill.accessoryTotal), yes('Coating', sum(of('COATING'))), yes('Extended warranty', sum(of('WARRANTY'))),
    yes('Road tax and registration', sum(of('RTO', 'RTO_EXTRA'))), yes('TCS', bill.tcs), ...bill.charges.filter((c) => !c.group).map((c) => yes(c.label, c.amount)),
  ];
  const cut = (g: QuoteLine['group']) => sum(bill.discounts.filter((x) => x.group === g));
  const plain = bill.discounts.filter((x) => !x.group);
  const less = [
    yes('Exchange offer', cut('EXCHANGE')), yes('Corporate offer', cut('CORPORATE')), yes('Loyalty', cut('LOYALTY')),
    ...plain.map((x) => yes(x.label, x.amount)), yes('Additional discount', bill.additionalDiscount), ...(bill.sss ? [yes('SSS', bill.sss)] : []),
  ];
  const table = (title: string, rows: Array<[string, string, string]>, label: string, total: number) => (
    <table className="amounts"><thead><tr><th>{title}</th><th>Applies</th><th>Amount</th></tr></thead>
      <tbody>{rows.map(([k, y, v]) => <tr key={k}><td>{k}</td><td>{y}</td><td>{v}</td></tr>)}<tr className="sub"><td>{label}</td><td /><td>{inr(total)}</td></tr></tbody></table>
  );
  const f = b.quotation.finance;
  const loanAmount = Number(loan.loanAmount ?? f?.amount ?? 0);
  const received = b.payments.filter((p) => p.status !== 'REJECTED');
  return (
    <PaperPage s={s} title="Order booking and commitment form" meta={[['Booking no.', String(b.number)], ['Date', day(b.createdAt)], ['Customer advisor', b.sales.name], ['Team leader', b.sales.teamLeader?.name ?? '']]} signs={['Customer', 'Customer advisor', 'Team leader']}>
      <div className="two">
        <Facts title="Customer" rows={[
          ['Full name', String(papers.nameOnPapers ?? b.lead.name)], ['S/O, D/O, W/O', d.guardian], ['Mobile', [b.lead.mobile, b.lead.altMobile].filter(Boolean).join(', ')], ['Email', b.lead.email],
          ['Address', [b.lead.address, d.city, d.pin].filter(Boolean).join(', ')], ['Registration address', d.registrationAddress || 'Same'], ['PAN', String(papers.pan ?? d.pan ?? '')], ['GST number', String(papers.gstin ?? d.gstin ?? '')],
          ['Date of birth', d.dob ? day(d.dob) : ''], ['Company', [d.company, d.designation].filter(Boolean).join(', ')], ['Use of the car', d.use],
        ]} />
        <div>
          <Facts title="Car" rows={[['Model', b.model], ['Variant', b.variant], ['Fuel, year', `${b.fuel}, ${b.modelYear}`], ['Colour', b.colour], ['Chassis no.', b.unit?.vin], ['Engine no.', b.unit?.engineNo], ['Allotted on', day(b.allocatedAt)]]} />
          <Facts title="Delivery" rows={[['Place', b.deliveryPlace || 'Showroom'], ['Expected date', b.promisedDate ? day(b.promisedDate) : 'To be told'], ['Special instructions', b.instructions]]} />
        </div>
      </div>
      <div className="two">{table('Receivable from the customer', price, 'Total', bill.total + discountTotal(bill))}{table('Deductions', less, 'Total', discountTotal(bill))}</div>
      <GrandTotal label="Amount to pay" amount={bill.total} />
      <div className="two">
        {b.purchaseMode === 'LOAN'
          ? <Facts title="Loan" rows={loanRows({ by: f?.by ?? 'SHOWROOM', bank: String(loan.bank ?? f?.bank ?? 'To be decided'), amount: loanAmount || undefined, months: f?.months, rate: f?.rate }, bill.total)} />
          : <Facts title="Payment" rows={[['Paying with', 'Own money']]} />}
        {b.lead.oldCar ? <Facts title="Old car" rows={[['Car', b.lead.oldCar], ['Year', d.oldCarYear], ['Value', d.oldCarValue ? inr(d.oldCarValue) : '']]} /> : <span />}
      </div>
      {received.length ? (
        <table className="amounts items"><thead><tr><th>Payment</th><th>Reference</th><th>Receipt no.</th><th>Date</th><th>Amount</th></tr></thead>
          <tbody>{received.map((p) => <tr key={p.id}><td>{MODE[p.mode] ?? p.mode}{p.status === 'VERIFIED' ? '' : ' (to be verified)'}</td><td>{p.reference}</td><td>{p.receiptNo}</td><td>{day(p.createdAt)}</td><td>{inr(p.amount)}</td></tr>)}
            <tr className="sub"><td colSpan={4}>Balance, after verified payments</td><td>{inr(b.balance)}</td></tr></tbody></table>
      ) : null}
      <Terms wide title="Terms of sale" text={`${s.bookingTerms}${s.cancellationCharge ? `\nIf the booking is cancelled, ${inr(s.cancellationCharge)} is charged.` : ''}`} />
      <p className="fine">I have read, understood and accept the terms of sale on this form.</p>
      <p className="fine">Offers and news by call and WhatsApp from the dealership and Tata Motors: [&nbsp;&nbsp;] Yes &nbsp; [&nbsp;&nbsp;] No</p>
    </PaperPage>
  );
}
