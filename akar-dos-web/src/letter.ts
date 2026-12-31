/**
 * Reads a scheme letter (PDF) on this device: every word with its place, and the
 * borders of the tables. The server works out what the tables mean.
 */
export interface Word { s: string; x: number; y: number; w: number }
export interface LetterPage { words: Word[]; /** Horizontal borders: from x, to x, height. */ h: number[][]; /** Vertical borders: x, from height, to height. */ v: number[][] }

type Matrix = [number, number, number, number, number, number];
interface PdfPage {
  getTextContent(): Promise<{ items: unknown[] }>;
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[] }>;
}
const round = (n: number) => Math.round(n * 10) / 10;
const THIN = 2.5;

export async function readPage(page: PdfPage, OPS: Record<string, number>): Promise<LetterPage> {
  const text = await page.getTextContent();
  const words = (text.items as Array<{ str?: string; transform: number[]; width: number }>)
    .filter((i) => i.str?.trim())
    .map((i) => ({ s: i.str!.trim(), x: round(i.transform[4]), y: round(i.transform[5]), w: round(i.width) }));

  const h: number[][] = [];
  const v: number[][] = [];
  const box = (m: Matrix, x0: number, y0: number, x1: number, y1: number) => {
    const xs = [m[0] * x0 + m[2] * y0 + m[4], m[0] * x1 + m[2] * y1 + m[4]].sort((a, b) => a - b);
    const ys = [m[1] * x0 + m[3] * y0 + m[5], m[1] * x1 + m[3] * y1 + m[5]].sort((a, b) => a - b);
    const [wide, tall] = [xs[1] - xs[0], ys[1] - ys[0]];
    if (tall <= THIN && wide > THIN) h.push([round(xs[0]), round(xs[1]), round((ys[0] + ys[1]) / 2)]);
    else if (wide <= THIN && tall > THIN) v.push([round((xs[0] + xs[1]) / 2), round(ys[0]), round(ys[1])]);
  };
  const { fnArray, argsArray } = await page.getOperatorList();
  let now: Matrix = [1, 0, 0, 1, 0, 0];
  const kept: Matrix[] = [];
  fnArray.forEach((fn, i) => {
    if (fn === OPS.save) kept.push(now);
    else if (fn === OPS.restore) now = kept.pop() ?? now;
    else if (fn === OPS.transform) {
      const [a, b, c, d, e, f] = argsArray[i] as Matrix;
      const m = now;
      now = [m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d, m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5]];
    } else if (fn === OPS.paintImageXObject || fn === OPS.paintImageMaskXObject) box(now, 0, 0, 1, 1); // Some letters draw borders as tiny pictures.
    else if (fn === OPS.constructPath) {
      const [paint, , size] = argsArray[i] as [number, unknown, ArrayLike<number> | null];
      if (paint !== OPS.endPath && size) box(now, size[0], size[1], size[2], size[3]);
    }
  });
  return { words, h, v };
}

export async function readLetter(file: File): Promise<LetterPage[]> {
  const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdf.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default;
  const task = pdf.getDocument({ data: new Uint8Array(await file.arrayBuffer()), verbosity: 0 });
  try {
    const doc = await task.promise.catch(() => { throw new Error('This file cannot be opened. Choose the PDF that Tata sent.'); });
    if (doc.numPages > 60) throw new Error('This PDF has more than 60 pages. Choose the scheme letter.');
    const pages: LetterPage[] = [];
    for (let n = 1; n <= doc.numPages; n++) pages.push(await readPage(await doc.getPage(n), pdf.OPS as unknown as Record<string, number>));
    if (!pages.some((p) => p.words.length)) throw new Error('This PDF is a scan, a picture of the letter. Ask Tata for the original PDF, where the text can be selected.');
    return pages;
  } finally {
    void task.destroy();
  }
}
