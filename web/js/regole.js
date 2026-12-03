// Le regole di Flip 7 che servono al telefono (le stesse di scripts/regole.gd) e il calcolo delle probabilità.

export const NOMI = {
  freeze: 'Congela', flip3: 'Gira Tre', seconda: 'Seconda Occasione',
  swap: 'Scambia', steal: 'Ruba', ancora1: 'Ancora Una', scarta: 'Scarta', flip4: 'Gira Quattro',
  zero: 'Lo Zero', sfortunato7: '7 Sfortunato', fortunato13: '13 Fortunato', x2: 'x2', d2: 'diviso 2',
};
export const SPIEGA = {
  freeze: 'Chi la riceve incassa i punti che ha ed esce dal round.',
  flip3: 'Chi la riceve deve girare tre carte, una alla volta.',
  seconda: 'Si tiene: se arriva un doppione si scartano lei e il doppione, senza sballare.',
  swap: 'Scambia due carte scoperte di due giocatori diversi.',
  steal: 'Ruba una carta scoperta e mettila nella tua fila.',
  ancora1: 'Chi la riceve prende una carta e poi deve fermarsi.',
  scarta: 'Fai scartare una carta a un giocatore: scegli tu quale.',
  flip4: 'Chi la riceve deve girare quattro carte, una alla volta.',
  zero: 'Il tuo round vale zero, a meno che tu non faccia Flip 7. Devi continuare a pescare.',
  sfortunato7: 'Scarti tutte le altre carte e tieni solo il 7.',
  fortunato13: 'Puoi avere un secondo 13 senza sballare.',
};

export function tipo(c) {
  if (c[0] === 'n' || c === 'zero' || c === 'sfortunato7' || c === 'fortunato13') return 'numero';
  if (c === 'x2' || c === 'd2' || /^[pm]\d+$/.test(c)) return 'mod';
  return 'azione';
}
export function valore(c) {
  if (c === 'zero') return 0;
  if (c === 'sfortunato7') return 7;
  if (c === 'fortunato13') return 13;
  return Number(c.slice(1));
}
export function nome(c) {
  if (NOMI[c]) return NOMI[c];
  if (tipo(c) === 'numero') return String(valore(c));
  if (c[0] === 'p') return '+' + c.slice(1);
  if (c[0] === 'm') return '-' + c.slice(1);
  return c;
}
export function doppione(linea, c) {
  const v = valore(c);
  let uguali = 0, fortunato = c === 'fortunato13';
  for (const x of linea) if (valore(x) === v) { uguali++; if (x === 'fortunato13') fortunato = true; }
  if (!uguali) return false;
  return !(v === 13 && fortunato && uguali === 1);
}
// g: {l: linea, m: modificatori, st: stato, f7: flip 7}
export function punteggio(g, cfg) {
  const veng = cfg.variante === 'vengeance';
  const sballato = g.st === 'sballato';
  let s = sballato ? 0 : g.l.reduce((a, c) => a + valore(c), 0);
  if (veng) {
    if (!sballato && g.l.includes('zero') && !g.f7) s = 0;
    if (g.m.includes('d2')) s = Math.floor(s / 2);
    for (const m of g.m) if (m !== 'd2') s -= Number(m.slice(1));
    if (sballato && !cfg.brutale) return 0;
    if (!cfg.brutale) s = Math.max(0, s);
  } else {
    if (sballato) return 0;
    if (g.m.includes('x2')) s *= 2;
    for (const m of g.m) if (m !== 'x2') s += Number(m.slice(1));
  }
  if (g.f7) s += 15;
  return s;
}

// Probabilità per la prossima carta. resto: {carta: quante ne restano nel mazzo}
export function probabilita(io, resto, cfg) {
  const veng = cfg.variante === 'vengeance';
  const tot = Object.values(resto).reduce((a, b) => a + b, 0);
  const ora = punteggio({ ...io, f7: false }, cfg);
  const r = { tot, ora, sballo: 0, salvo: 0, buono: 0, mod: 0, azione: 0, flip7: 0, azzera: 0, atteso: ora, numeri: [], consiglio: '' };
  if (!tot) return r;
  let somma = 0;
  for (const [c, k] of Object.entries(resto)) {
    const p = k / tot;
    const t = tipo(c);
    if (t === 'numero') {
      if (c === 'sfortunato7') {
        r.azzera += p;
        somma += p * punteggio({ l: [c], m: [], st: 'attivo', f7: false }, cfg);
      } else if (doppione(io.l, c)) {
        if (io.sec) { r.salvo += p; somma += p * ora; } else { r.sballo += p; somma += p * (veng && cfg.brutale ? punteggio({ ...io, st: 'sballato' }, cfg) : 0); }
      } else {
        const f7 = io.l.length + 1 >= 7;
        if (f7) r.flip7 += p;
        r.buono += p;
        somma += p * punteggio({ l: [...io.l, c], m: io.m, st: 'attivo', f7 }, cfg);
      }
    } else if (t === 'mod') {
      r.mod += p;
      somma += p * (veng ? ora : punteggio({ l: io.l, m: [...io.m, c], st: 'attivo', f7: false }, cfg));
    } else {
      r.azione += p;
      somma += p * ora;
    }
  }
  r.atteso = somma;
  // i numeri: quanti ne restano di ognuno, e se per me sono pericolosi
  const massimo = veng ? 13 : 12;
  for (let v = 0; v <= massimo; v++) {
    let k = 0;
    for (const [c, q] of Object.entries(resto)) if (tipo(c) === 'numero' && valore(c) === v) k += q;
    const mio = io.l.some((c) => valore(c) === v);
    r.numeri.push({ v, k, mio, p: k / tot });
  }
  if (io.sec) r.consiglio = 'pesca';
  else r.consiglio = r.atteso > ora * 0.98 + 0.01 ? 'pesca' : 'fermati';
  return r;
}
