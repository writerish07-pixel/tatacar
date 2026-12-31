import { patch } from '../api';
import { Field, isoDay, SheetButton, text } from '../ui';

export interface Person { id: string; name: string; altMobile?: string | null; email: string | null; address: string | null; oldCar?: string | null; details: Record<string, string> }
const MORE = ['guardian', 'city', 'pin', 'registrationAddress', 'pan', 'gstin', 'dob', 'company', 'designation', 'use', 'oldCarYear', 'oldCarValue'];
const OWN = ['name', 'altMobile', 'email', 'address', 'oldCar'];

/** What the printed papers need. Only the name is compulsory. */
export function CustomerDetails({ lead, onSaved }: { lead: Person; onSaved: () => void }) {
  const d = lead.details;
  const input = (name: string, label: string, value: string | null | undefined, more: Record<string, unknown> = {}) => <Field label={label}><input name={name} defaultValue={value ?? ''} maxLength={120} {...more} /></Field>;
  return (
    <SheetButton label="Customer details" save="Save details" submit={async (f) => {
      const caps = ['pan', 'gstin'];
      await patch(`/leads/${lead.id}/details`, Object.fromEntries([...OWN, ...MORE].map((k) => [k, caps.includes(k) ? text(f, k).toUpperCase().replace(/\s/g, '') : text(f, k)])));
      onSaved();
    }}>
      <p className="muted">These are printed on the quotation, proforma invoice and booking form. Fill what you have.</p>
      {input('name', 'Full name', lead.name, { required: true, minLength: 2 })}
      {input('guardian', 'S/O, D/O or W/O', d.guardian)}
      <div className="grid2">
        {input('altMobile', 'Second mobile', lead.altMobile, { inputMode: 'numeric', pattern: '[6-9][0-9]{9}', title: '10-digit mobile number' })}
        {input('email', 'Email', lead.email, { type: 'email' })}
      </div>
      <Field label="Address"><textarea name="address" rows={2} maxLength={300} defaultValue={lead.address ?? ''} /></Field>
      <div className="grid2">{input('city', 'City', d.city, { maxLength: 80 })}{input('pin', 'PIN code', d.pin, { inputMode: 'numeric', pattern: '[1-9][0-9]{5}', title: '6 digits' })}</div>
      <Field label="Registration address" hint="Leave empty if it is the same"><textarea name="registrationAddress" rows={2} maxLength={400} defaultValue={d.registrationAddress ?? ''} /></Field>
      <div className="grid2">
        {input('pan', 'PAN', d.pan, { pattern: '[A-Za-z]{5}[0-9]{4}[A-Za-z]', title: 'Like ABCDE1234F' })}
        {input('gstin', 'GST number, if a company', d.gstin, { maxLength: 15 })}
        {input('dob', 'Date of birth', d.dob, { type: 'date', max: isoDay() })}
        {input('use', 'Use of the car', d.use, { maxLength: 80, placeholder: 'Personal, taxi, company' })}
        {input('company', 'Company', d.company)}
        {input('designation', 'Designation', d.designation, { maxLength: 80 })}
        {input('oldCar', 'Old car', lead.oldCar, { placeholder: 'Make and model' })}
        {input('oldCarYear', 'Old car year', d.oldCarYear, { inputMode: 'numeric', pattern: '(19|20)[0-9]{2}', title: 'Like 2016' })}
        {input('oldCarValue', 'Old car value (₹)', d.oldCarValue, { inputMode: 'numeric', pattern: '[0-9]{0,9}', title: 'Digits only' })}
      </div>
    </SheetButton>
  );
}
