import { useEffect, useState, type ChangeEvent } from 'react';
import { get, post, remove } from './api';
import { Choice, Problem, Sheet, useAction, when } from './ui';

const MAX_SIDE = 1800;

/** Phone photos are large; shrink them so uploads are quick on mobile data. */
async function prepare(file: File): Promise<File> {
  if (file.type === 'application/pdf') {
    if (file.size > 8 * 1024 * 1024) throw new Error('This PDF is larger than 8 MB');
    return file;
  }
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error('This file cannot be read. Use a photo or a PDF.');
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.82));
  if (!blob) throw new Error('This photo cannot be read. Try again.');
  return new File([blob], 'photo.jpg', { type: 'image/jpeg' });
}

/** Camera or saved file. */
export function FilePicker({ onFile, busy = false }: { onFile: (f: File) => void; busy?: boolean }) {
  const [error, setError] = useState('');
  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setError('');
    prepare(f).then(onFile, (x: Error) => setError(x.message));
  };
  return (
    <>
      <div className="actions">
        <label className={`btn ${busy ? 'off' : ''}`}>Take photo<input className="hidden" type="file" accept="image/*" capture="environment" disabled={busy} onChange={pick} /></label>
        <label className={`btn ${busy ? 'off' : ''}`}>Choose file<input className="hidden" type="file" accept="image/*,application/pdf" disabled={busy} onChange={pick} /></label>
      </div>
      <Problem text={error} />
    </>
  );
}

export function Preview({ file }: { file: File }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return file.type === 'application/pdf' ? <p>{file.name} chosen</p> : url ? <img className="preview" src={url} alt="Chosen photo" /> : null;
}

export function ViewFile({ id, label }: { id: string; label: string }) {
  const [shown, setShown] = useState<{ url: string; mime: string } | null>(null);
  const act = useAction();
  const open = () => act.run(async () => {
    const f = await get<{ mime: string; base64: string }>(`/documents/${id}`);
    const bytes = Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0));
    setShown({ url: URL.createObjectURL(new Blob([bytes], { type: f.mime })), mime: f.mime });
  });
  return (
    <>
      <button type="button" className="btn small" disabled={act.busy} onClick={() => void open()}>{act.busy ? 'Opening…' : 'View'}</button>
      <Problem text={act.error} />
      {shown ? (
        <Sheet title={label} onClose={() => { URL.revokeObjectURL(shown.url); setShown(null); }}>
          {shown.mime === 'application/pdf' ? <a className="btn main" href={shown.url} download={`${label}.pdf`}>Save the PDF</a> : <img className="preview full" src={shown.url} alt={label} />}
        </Sheet>
      ) : null}
    </>
  );
}

export interface Doc { id: string; kind: string; mime: string; paymentId: string | null; uploadedByName: string; createdAt: string }

export function Documents({ leadId, docs, needed, canAdd, onChange }: { leadId: string; docs: Doc[]; needed: string[]; canAdd: boolean; onChange: () => void }) {
  const has = (k: string) => docs.some((d) => d.kind.toLowerCase() === k.toLowerCase());
  const missing = needed.filter((k) => !has(k));
  const kinds = [...needed, ...['Driving licence', 'GST certificate', 'Other'].filter((k) => !needed.some((n) => n.toLowerCase() === k.toLowerCase()))];
  const [chosen, setChosen] = useState('');
  const act = useAction();
  const kind = chosen || missing[0] || 'Other';
  const upload = (file: File) => act.run(async () => {
    const f = new FormData();
    f.set('kind', kind);
    f.set('file', file);
    await post(`/leads/${leadId}/documents`, f);
    setChosen('');
    onChange();
  });
  return (
    <div>
      {docs.map((d) => (
        <div className="line" key={d.id}>
          <span><b>{d.kind}</b><small>{d.uploadedByName}, {when(d.createdAt)}</small></span>
          <span className="right actions">
            <ViewFile id={d.id} label={d.kind} />
            {canAdd && !d.paymentId ? <button type="button" className="btn small" disabled={act.busy} onClick={() => { if (window.confirm(`Remove ${d.kind}?`)) void act.run(async () => { await remove(`/documents/${d.id}`); onChange(); }); }}>Remove</button> : null}
          </span>
        </div>
      ))}
      {canAdd ? (
        <>
          <p className={missing.length ? 'notice' : 'muted'}>{missing.length ? `Still needed: ${missing.join(', ')}` : needed.length ? 'All needed papers are here.' : 'Add papers here.'}</p>
          <Choice label="Which paper?" value={kind} onChange={setChosen} options={kinds.map((k) => ({ value: k, label: k, note: has(k) ? 'Added' : undefined }))} />
          <FilePicker busy={act.busy} onFile={(f) => void upload(f)} />
          {act.busy ? <p role="status">Uploading {kind}…</p> : null}
        </>
      ) : docs.length === 0 ? <p className="muted">No papers yet.</p> : null}
      <Problem text={act.error} />
    </div>
  );
}
