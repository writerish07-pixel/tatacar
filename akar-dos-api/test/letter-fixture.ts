import type { LetterPage } from '../src/showroom/letter.reader';

/** Builds pages like those of a scheme letter, with made-up cars and amounts. */
export class LetterMaker {
  private y = 800;
  readonly page: LetterPage = { words: [], h: [], v: [] };

  text(s: string): this {
    this.page.words.push({ s, x: 40, y: this.y, w: s.length * 4 });
    this.y -= 14;
    return this;
  }

  /** Rows of cells. A cell with | has several lines. An empty first cell joins the one above, as Word does. */
  table(rows: string[][], widths: number[]): this {
    const edges = widths.reduce((all, w) => [...all, all[all.length - 1] + w], [40]);
    const top = this.y;
    rows.forEach((row, r) => {
      const high = 14 * Math.max(...row.map((c) => c.split('|').length)) + 4;
      row.forEach((cell, c) => {
        if (r === 0 || cell !== '' || c > 0) this.page.h.push([edges[c], edges[c + 1], this.y]);
        cell.split('|').forEach((s, i) => { if (s) this.page.words.push({ s, x: edges[c] + 3, y: this.y - 12 - 14 * i, w: Math.min(s.length * 2, widths[c] - 8) }); });
      });
      this.y -= high;
    });
    this.page.h.push([40, edges[edges.length - 1], this.y]);
    for (const x of edges) this.page.v.push([x, this.y, top]);
    this.y -= 20;
    return this;
  }
}

const st = (d: Date) => `${d.getUTCDate()}${['th', 'st', 'nd', 'rd'][d.getUTCDate() % 10 > 3 || Math.floor(d.getUTCDate() / 10) === 1 ? 0 : d.getUTCDate() % 10]} ${d.toLocaleString('en', { month: 'short', timeZone: 'UTC' })}`;
export function madeUpLetter(o: { model: string; year: number; from: Date; to: Date; till: Date; rows: string[][] }): LetterPage[] {
  const head = [`PPL|MY${o.year % 100}`, 'Fuel PLs', 'Consumer|Offer', 'Intervention|Offer', 'Exchange|**', 'Scrappage|**', `National Exchange Carnival|(Valid till ${st(o.till)})|Additional|Exchange**`, `National Exchange Carnival|(Valid till ${st(o.till)})|Additional|Scrappage**`, 'Loyalty', 'Max offer'];
  const maker = new LetterMaker()
    .text(`DISCOUNT SCHEMES FROM ${st(o.from)} to ${st(o.to)} ${o.to.getUTCFullYear()}`)
    .text('Valid for: Z9')
    .table([head, ...o.rows], [50, 100, 45, 45, 45, 45, 50, 50, 40, 45])
    .text('Shop Share Smile Offers')
    .table([['Model', 'Fuel', 'Shop Share Smile Tata Group|Corporate Discount', 'TML Share', 'Dealer share'], [o.model, 'All', '5,000', '3,500', '1,500']], [80, 60, 120, 60, 60]);
  return [maker.page];
}
