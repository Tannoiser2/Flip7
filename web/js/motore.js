// Il motore di Flip 7 in JavaScript: lo stesso di scripts/motore.gd e scripts/ia.gd (tabellone in Godot),
// per quando a fare da banco è un telefono e il tabellone non c'è. Se cambi una regola, cambiala in tutti e due.
import { tipo, valore, nome as nomeCarta, doppione, punteggio as puntiTelefono } from './regole.js';

export const NOMI_IA = ['Madame Fortuna', 'Capitan Rischio', 'Donna Prudenza', 'Mister Sette', 'Lady Azzardo', 'Barone Sballo', 'Miss Dodici', 'Conte Zero', 'Zia Cautela', 'Il Gran Bluff'];
export const RITRATTI = ['fortuna', 'rischio', 'prudenza', 'sette', 'azzardo', 'sballo', 'dodici', 'zero', 'cautela', 'bluff'];
// il carattere di ogni IA: vedi CARATTERI in scripts/main.gd
export const CARATTERI = [
  { soglia: 0.98, tetto: 0.45, cattiveria: 1.0, caos: 0, sette: false },
  { soglia: 0.86, tetto: 0.60, cattiveria: 0.8, caos: 2, sette: true },
  { soglia: 1.08, tetto: 0.24, cattiveria: 0.6, caos: 0, sette: false },
  { soglia: 0.97, tetto: 0.45, cattiveria: 1.0, caos: 0, sette: true },
  { soglia: 0.90, tetto: 0.52, cattiveria: 1.2, caos: 3, sette: false },
  { soglia: 0.84, tetto: 0.60, cattiveria: 2.0, caos: 0, sette: false },
  { soglia: 1.00, tetto: 0.38, cattiveria: 1.4, caos: 0, sette: false },
  { soglia: 1.03, tetto: 0.30, cattiveria: 1.6, caos: 0, sette: false },
  { soglia: 1.14, tetto: 0.18, cattiveria: 0.3, caos: 0, sette: false },
  { soglia: 0.94, tetto: 0.48, cattiveria: 1.0, caos: 8, sette: false },
];

export function mazzoNuovo(variante) {
  const m = [];
  if (variante === 'vengeance') {
    for (let v = 1; v <= 13; v++) {
      const quanti = v === 13 || v === 7 ? v - 1 : v;
      for (let i = 0; i < quanti; i++) m.push('n' + v);
    }
    m.push('zero', 'sfortunato7', 'fortunato13', 'm2', 'm4', 'm6', 'm8', 'm10', 'd2');
    for (const a of ['swap', 'steal', 'ancora1', 'scarta', 'flip4']) m.push(a, a);
  } else {
    m.push('n0');
    for (let v = 1; v <= 12; v++) for (let i = 0; i < v; i++) m.push('n' + v);
    m.push('p2', 'p4', 'p6', 'p8', 'p10', 'x2');
    for (const a of ['freeze', 'flip3', 'seconda']) m.push(a, a, a);
  }
  return m;
}

// punteggio di un giocatore del motore (linea, mod, stato, flip7)
export function punteggio(x, cfg) {
  return puntiTelefono({ l: x.linea, m: x.mod, st: x.stato, f7: x.flip7 }, cfg);
}

// Una carta Numero arriva nella linea di x: cambia x e dice che cosa è successo
export function arrivo(x, c) {
  const es = { scartate: [], sballa: false, seconda: false, flip7: false };
  if (c === 'sfortunato7') {
    es.scartate.push(...x.linea, ...x.mod);
    x.linea = [c];
    x.mod = [];
    return es;
  }
  if (doppione(x.linea, c)) {
    if (x.seconda) {
      x.seconda = false;
      es.seconda = true;
      es.scartate = [c, 'seconda'];
      return es;
    }
    x.linea.push(c);
    es.sballa = true;
    return es;
  }
  x.linea.push(c);
  if (x.linea.length >= 7) es.flip7 = true;
  return es;
}

const MAI = new Promise(() => {});
const togli = (a, v) => { const i = a.indexOf(v); if (i >= 0) a.splice(i, 1); return i >= 0; };

export class Motore {
  constructor() {
    this.cfg = { variante: 'base', brutale: false, traguardo: 200 };
    this.g = [];
    this.mazzo = [];
    this.scarti = [];
    this.mazziere = 0;
    this.round = 0;
    this.fase = 'nuovo';
    this.cursore = 0;
    this.finitoRound = false;
    this.vincitore = -1;
    this.attesa = null;
    this.diario = [];
    this.fermato = false;
    this.ritmo = null;        // async (e) => {}: pausa dopo ogni evento
    this.suRichiesta = null;  // (attesa) => {}
    this.suSalvataggio = null;
    this._id = Math.floor(Math.random() * 900000) * 1000;
    this._risolvi = null;
  }

  get veng() { return this.cfg.variante === 'vengeance'; }

  nuovaPartita(giocatori, config) {
    const variante = config.variante === 'vengeance' ? 'vengeance' : 'base';
    this.cfg = { variante, brutale: !!config.brutale && variante === 'vengeance', traguardo: Number(config.traguardo) || 200 };
    this.g = giocatori.map((x) => ({
      nome: x.nome || '?', tipo: x.tipo || 'ia', uid: x.uid || '', car: x.car || {}, ritratto: x.ritratto || '', posto: x.posto ?? -1,
      totale: 0, ultimo: 0, linea: [], mod: [], seconda: false, stato: 'attivo', flip7: false, dona: false, malus: 0,
    }));
    this.mazzo = mazzoNuovo(variante);
    this._mescola(this.mazzo);
    this.scarti = [];
    this.mazziere = Math.floor(Math.random() * this.g.length);
    this.round = 0;
    this.fase = 'nuovo';
    this.cursore = 0;
    this.vincitore = -1;
    this.diario = [];
    this.attesa = null;
  }

  stato() {
    return { cfg: this.cfg, g: this.g, mazzo: this.mazzo, scarti: this.scarti, mazziere: this.mazziere, round: this.round, fase: this.fase,
      cursore: this.cursore, vincitore: this.vincitore, diario: this.diario.slice(-12) };
  }

  carica(d) {
    Object.assign(this, { cfg: d.cfg, g: d.g, mazzo: d.mazzo, scarti: d.scarti, mazziere: d.mazziere, round: d.round, fase: d.fase,
      cursore: d.cursore, vincitore: d.vincitore, diario: d.diario || [] });
    this.finitoRound = false;
    this.attesa = null;
  }

  _mescola(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
  }

  attivi() { return this.g.map((x, i) => (x.stato === 'attivo' ? i : -1)).filter((i) => i >= 0); }
  nonSballati() { return this.g.map((x, i) => (x.stato !== 'sballato' ? i : -1)).filter((i) => i >= 0); }
  tutti() { return this.g.map((x, i) => i); }

  puntiRound(p) {
    const x = this.g[p];
    let s = punteggio(x, this.cfg);
    if (x.flip7 && x.dona) s -= 15;
    return s - x.malus;
  }

  // le carte scoperte sul tavolo (bersagli di Ruba, Scambia, Scarta)
  scoperte(escluso = -1) {
    const r = [];
    for (const p of this.nonSballati()) {
      if (p === escluso) continue;
      for (const c of this.g[p].linea) r.push({ p, c });
      for (const c of this.g[p].mod) r.push({ p, c });
    }
    return r;
  }

  nota(t) {
    this.diario.push(t);
    if (this.diario.length > 40) this.diario = this.diario.slice(-30);
  }

  async _ev(e) {
    if (this.fermato) await MAI;
    if (e.txt) this.nota(e.txt);
    if (this.ritmo) await this.ritmo(e);
    if (this.fermato) await MAI;
  }

  _n(p) { return this.g[p].nome; }

  // ---------------------------------------------------------------- decisioni
  async _chiedi(p, tipoRichiesta, dati) {
    if (this.fermato) await MAI;
    if (this.g[p].tipo === 'ia') {
      if (this.ritmo) await this.ritmo({ t: 'pensa', p, tipo: tipoRichiesta });
      if (this.fermato) await MAI;
      return decidi(this, p, tipoRichiesta, dati);
    }
    this._id += 1;
    this.attesa = { id: this._id, p, tipo: tipoRichiesta, dati };
    if (this.suRichiesta) this.suRichiesta(this.attesa);
    let v;
    for (;;) {
      v = await new Promise((ok) => { this._risolvi = ok; });
      if (this.fermato) await MAI;
      if (this._valida(tipoRichiesta, dati, v)) break;
    }
    this._risolvi = null;
    this.attesa = null;
    return tipoRichiesta === 'turno' ? v : Number(v);
  }

  _valida(t, dati, v) {
    if (t === 'turno') return typeof v === 'string' && dati.scelte.includes(v);
    if (t === 'bersaglio') return Number.isInteger(Number(v)) && dati.posti.includes(Number(v));
    if (t === 'carta') return Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) < dati.scelte.length;
    return false;
  }

  rispondi(id, v) {
    if (!this.attesa || this.attesa.id !== Number(id) || !this._risolvi) return;
    this._risolvi(v);
  }

  decideIA() {
    if (!this.attesa) return;
    this.rispondi(this.attesa.id, decidi(this, this.attesa.p, this.attesa.tipo, this.attesa.dati));
  }

  async _bersaglio(da, carta, posti) {
    if (posti.length === 1) return posti[0];
    return Number(await this._chiedi(da, 'bersaglio', { carta, posti }));
  }

  // ---------------------------------------------------------------- partita
  async gioca() {
    while (this.fase !== 'fine') await this._round();
  }

  async _round() {
    const g = this.g;
    const n = g.length;
    if (this.fase === 'nuovo') {
      this.round += 1;
      for (const x of g) Object.assign(x, { linea: [], mod: [], seconda: false, stato: 'attivo', flip7: false, dona: false, malus: 0 });
      this.fase = 'giro';
      this.cursore = 0;
      this.finitoRound = false;
      await this._ev({ t: 'round', txt: `Round ${this.round}: dà le carte ${this._n(this.mazziere)}.` });
    }
    this.finitoRound = false;
    const primo = (this.mazziere + 1) % n;
    if (this.fase === 'giro') {
      while (this.cursore < n && !this.finitoRound) {
        const p = (primo + this.cursore) % n;
        this.suSalvataggio?.();
        this.cursore += 1;
        if (g[p].stato === 'attivo') await this._dai(p);
      }
      this.fase = 'turni';
      this.cursore = 0;
    }
    while (!this.finitoRound && this.attivi().length > 0) {
      const p = (primo + this.cursore) % n;
      if (g[p].stato === 'attivo') {
        this.suSalvataggio?.();
        const carte = g[p].linea.length + g[p].mod.length + (g[p].seconda ? 1 : 0);
        const puo = carte > 0 && !g[p].linea.includes('zero');
        const s = await this._chiedi(p, 'turno', { scelte: puo ? ['pesca', 'sto'] : ['pesca'] });
        if (s === 'sto') {
          g[p].stato = 'fermo';
          await this._ev({ t: 'ferma', p, txt: `${this._n(p)} si ferma con ${this.puntiRound(p)} punti.` });
        } else {
          await this._dai(p);
        }
      }
      this.cursore = (this.cursore + 1) % n;
    }
    await this._fineRound();
  }

  async _pesca() {
    if (!this.mazzo.length) {
      if (!this.scarti.length) { this.finitoRound = true; return ''; }
      this.mazzo = this.scarti;
      this.scarti = [];
      this._mescola(this.mazzo);
      await this._ev({ t: 'rimescola', txt: 'Il mazzo è finito: si rimescolano gli scarti.' });
    }
    return this.mazzo.pop();
  }

  async _dai(p) {
    const c = await this._pesca();
    if (!c) return;
    await this._ev({ t: 'pesca', p, carta: c });
    await this._ricevi(p, c, null);
  }

  // differite: durante Gira Tre / Gira Quattro le azioni (e in Vengeance i modificatori) si risolvono alla fine
  async _ricevi(p, c, differite) {
    const t = tipo(c);
    if (t === 'numero') return this._numero(p, c, 'pesca');
    if (t === 'mod') {
      if (this.veng) {
        if (differite) differite.push(c); else await this._giocaMod(p, c);
      } else {
        this.g[p].mod.push(c);
        await this._ev({ t: 'mod', da: p, p, carta: c, txt: `${this._n(p)} prende ${nomeCarta(c)}.` });
      }
      return undefined;
    }
    if (c === 'seconda') return this._seconda(p);
    if (differite) { differite.push(c); return undefined; }
    return this._azione(p, c);
  }

  async _numero(p, c, come) {
    const es = arrivo(this.g[p], c);
    this.scarti.push(...es.scartate);
    if (c === 'sfortunato7') {
      await this._ev({ t: 'sfortunato', p, carta: c, txt: `7 Sfortunato! ${this._n(p)} scarta tutte le altre carte.` });
    } else if (es.seconda) {
      await this._ev({ t: 'seconda_usata', p, carta: c, txt: `${this._n(p)} pesca un altro ${nomeCarta(c)} ma usa la Seconda Occasione.` });
    } else if (es.sballa) {
      this.g[p].stato = 'sballato';
      await this._ev({ t: 'sballa', p, carta: c, txt: `${this._n(p)} sballa con un altro ${nomeCarta(c)}!` });
    } else if (es.flip7) {
      await this._flip7(p);
    } else if (come === 'pesca') {
      await this._ev({ t: 'numero', p, carta: c, txt: `${this._n(p)} gira ${nomeCarta(c)}.` });
    }
  }

  async _flip7(p) {
    this.g[p].flip7 = true;
    this.finitoRound = true;
    await this._ev({ t: 'flip7', p, txt: `FLIP 7! ${this._n(p)} ha sette numeri diversi: il round finisce qui.` });
    if (this.cfg.brutale && this.g.length > 1) {
      const t = Number(await this._chiedi(p, 'bersaglio', { carta: 'flip7', posti: this.tutti() }));
      if (t !== p) {
        this.g[p].dona = true;
        this.g[t].malus += 15;
        await this._ev({ t: 'malus', p: t, da: p, txt: `${this._n(p)} rinuncia ai 15 punti e ne toglie 15 a ${this._n(t)}.` });
      }
    }
  }

  async _seconda(p) {
    if (!this.g[p].seconda) {
      this.g[p].seconda = true;
      await this._ev({ t: 'seconda', p, carta: 'seconda', txt: `${this._n(p)} tiene una Seconda Occasione.` });
      return;
    }
    const posti = this.attivi().filter((q) => q !== p && !this.g[q].seconda);
    if (!posti.length) {
      this.scarti.push('seconda');
      await this._ev({ t: 'scartata', p, carta: 'seconda', txt: 'Seconda Occasione scartata: nessuno può riceverla.' });
      return;
    }
    const t = await this._bersaglio(p, 'seconda', posti);
    this.g[t].seconda = true;
    await this._ev({ t: 'seconda', p: t, da: p, carta: 'seconda', txt: `${this._n(p)} regala la Seconda Occasione a ${this._n(t)}.` });
  }

  async _giocaMod(da, c) {
    const posti = this.cfg.brutale ? this.tutti() : this.nonSballati();
    if (!posti.length) { this.scarti.push(c); return; }
    const t = await this._bersaglio(da, c, posti);
    this.g[t].mod.push(c);
    const chi = t === da ? 'si tiene' : `dà a ${this._n(t)}`;
    await this._ev({ t: 'mod', da, p: t, carta: c, txt: `${this._n(da)} ${chi} il modificatore ${nomeCarta(c)}.` });
  }

  _togli(p, c) { if (!togli(this.g[p].linea, c)) togli(this.g[p].mod, c); }

  async _consegna(p, c) {
    if (tipo(c) === 'mod') this.g[p].mod.push(c); else await this._numero(p, c, 'arriva');
  }

  async _azione(da, c) {
    const g = this.g;
    if (c === 'freeze') {
      const posti = this.attivi();
      if (!posti.length) { this.scarti.push(c); return; }
      const t = await this._bersaglio(da, c, posti);
      g[t].stato = 'fermo';
      this.scarti.push(c);
      await this._ev({ t: 'azione', da, p: t, carta: c, txt: `Congela! ${this._n(t)} è fuori dal round con ${this.puntiRound(t)} punti.` });
    } else if (c === 'flip3' || c === 'flip4') {
      const quante = c === 'flip3' ? 3 : 4;
      const posti = this.veng ? this.nonSballati() : this.attivi();
      if (!posti.length) { this.scarti.push(c); return; }
      const t = await this._bersaglio(da, c, posti);
      this.scarti.push(c);
      await this._ev({ t: 'azione', da, p: t, carta: c, txt: `${nomeCarta(c)}: ${this._n(t)} deve girare ${quante} carte.` });
      await this._gira(t, quante);
    } else if (c === 'ancora1') {
      const posti = this.nonSballati();
      if (!posti.length) { this.scarti.push(c); return; }
      const t = await this._bersaglio(da, c, posti);
      this.scarti.push(c);
      await this._ev({ t: 'azione', da, p: t, carta: c, txt: `Ancora Una: ${this._n(t)} prende una carta e poi si ferma.` });
      const x = await this._pesca();
      if (x) {
        await this._ev({ t: 'pesca', p: t, carta: x });
        await this._ricevi(t, x, null);
      }
      if (g[t].stato === 'attivo') {
        g[t].stato = 'fermo';
        await this._ev({ t: 'ferma', p: t, txt: `${this._n(t)} è fermo.` });
      }
    } else if (c === 'steal') {
      this.scarti.push(c);
      const sc = this.scoperte(da);
      if (!sc.length) { await this._ev({ t: 'scartata', p: da, carta: c, txt: "Ruba scartata: non c'è niente da rubare." }); return; }
      const s = sc[Number(await this._chiedi(da, 'carta', { carta: c, motivo: 'steal', scelte: sc }))];
      this._togli(s.p, s.c);
      await this._ev({ t: 'ruba', da, p: s.p, carta: s.c, txt: `${this._n(da)} ruba ${nomeCarta(s.c)} a ${this._n(s.p)}.` });
      await this._consegna(da, s.c);
    } else if (c === 'scarta') {
      this.scarti.push(c);
      const sc = this.scoperte();
      if (!sc.length) { await this._ev({ t: 'scartata', p: da, carta: c, txt: 'Scarta buttata via: non ci sono carte sul tavolo.' }); return; }
      const s = sc[Number(await this._chiedi(da, 'carta', { carta: c, motivo: 'scarta', scelte: sc }))];
      this._togli(s.p, s.c);
      this.scarti.push(s.c);
      await this._ev({ t: 'scarta', da, p: s.p, carta: s.c, txt: `${this._n(da)} fa scartare ${nomeCarta(s.c)} a ${this._n(s.p)}.` });
    } else if (c === 'swap') {
      this.scarti.push(c);
      const tutte = this.scoperte();
      if (new Set(tutte.map((s) => s.p)).size < 2) {
        await this._ev({ t: 'scartata', p: da, carta: c, txt: 'Scambia scartata: servono carte di due giocatori.' });
        return;
      }
      const a = tutte[Number(await this._chiedi(da, 'carta', { carta: c, motivo: 'swap1', scelte: tutte }))];
      const altre = this.scoperte(a.p);
      const b = altre[Number(await this._chiedi(da, 'carta', { carta: c, motivo: 'swap2', prima: a, scelte: altre }))];
      this._togli(a.p, a.c);
      this._togli(b.p, b.c);
      await this._ev({ t: 'scambia', da, p: a.p, q: b.p, carta: a.c, carta2: b.c,
        txt: `${this._n(da)} scambia ${nomeCarta(a.c)} di ${this._n(a.p)} con ${nomeCarta(b.c)} di ${this._n(b.p)}.` });
      await this._consegna(b.p, a.c);
      await this._consegna(a.p, b.c);
    }
  }

  async _gira(t, quante) {
    const differite = [];
    for (let i = 0; i < quante; i++) {
      if (this.finitoRound || this.g[t].stato === 'sballato') break;
      const c = await this._pesca();
      if (!c) break;
      await this._ev({ t: 'pesca', p: t, carta: c, giro: i + 1, di: quante });
      await this._ricevi(t, c, differite);
    }
    for (const c of differite) {
      if (this.finitoRound || this.g[t].stato === 'sballato') this.scarti.push(c);
      else if (tipo(c) === 'mod') await this._giocaMod(t, c);
      else await this._azione(t, c);
    }
  }

  async _fineRound() {
    const g = this.g;
    const punti = g.map((x, p) => this.puntiRound(p));
    g.forEach((x, p) => { x.ultimo = punti[p]; x.totale += punti[p]; });
    this.fase = 'fine_round';
    await this._ev({ t: 'fine_round', punti, txt: `Fine del round ${this.round}.` });
    for (const x of g) {
      this.scarti.push(...x.linea, ...x.mod);
      if (x.seconda) this.scarti.push('seconda');
      Object.assign(x, { linea: [], mod: [], seconda: false, stato: 'attivo', flip7: false, dona: false, malus: 0 });
    }
    this.mazziere = (this.mazziere + 1) % g.length;
    const mx = Math.max(...g.map((x) => x.totale));
    const primi = g.filter((x) => x.totale === mx).length;
    if (mx >= this.cfg.traguardo && primi === 1) {
      this.fase = 'fine';
      this.vincitore = g.findIndex((x) => x.totale === mx);
      this.suSalvataggio?.();
      await this._ev({ t: 'fine_partita', p: this.vincitore, txt: `${this._n(this.vincitore)} vince la partita con ${mx} punti!` });
    } else {
      this.fase = 'nuovo';
      this.cursore = 0;
      this.suSalvataggio?.();
    }
  }
}

// ==================================================================== IA
const mazzoDi = (m) => (m.mazzo.length ? m.mazzo : m.scarti);
const copia = (x) => ({ linea: [...x.linea], mod: [...x.mod], seconda: x.seconda, stato: x.stato, flip7: x.flip7 });

export function rischio(m, p) {
  const mz = mazzoDi(m);
  if (!mz.length || m.g[p].seconda) return 0;
  let k = 0;
  for (const c of mz) if (tipo(c) === 'numero' && c !== 'sfortunato7' && doppione(m.g[p].linea, c)) k++;
  return k / mz.length;
}

function atteso(m, p) {
  const mz = mazzoDi(m);
  if (!mz.length) return 0;
  const ora = punteggio(m.g[p], m.cfg);
  let tot = 0;
  for (const c of mz) {
    const x = copia(m.g[p]);
    const t = tipo(c);
    if (t === 'numero') {
      const es = arrivo(x, c);
      if (es.sballa) x.stato = 'sballato';
      x.flip7 = es.flip7;
      tot += punteggio(x, m.cfg);
    } else if (t === 'mod') {
      if (m.veng) tot += ora; else { x.mod.push(c); tot += punteggio(x, m.cfg); }
    } else {
      tot += ora + (c === 'seconda' ? 2 : 0);
    }
  }
  return tot / mz.length;
}

export function decidi(m, p, t, dati) {
  if (t === 'turno') return turno(m, p, dati);
  if (t === 'bersaglio') return bersaglio(m, p, dati);
  if (t === 'carta') return carta(m, p, dati);
  return null;
}

function turno(m, p, dati) {
  if (!dati.scelte.includes('sto')) return 'pesca';
  if (!mazzoDi(m).length) return 'sto';
  const me = m.g[p];
  const ora = m.puntiRound(p);
  if (me.seconda) return 'pesca';
  const traguardo = m.cfg.traguardo;
  let altri = -99999;
  m.g.forEach((x, q) => { if (q !== p) altri = Math.max(altri, x.totale + (x.stato !== 'sballato' ? m.puntiRound(q) : 0)); });
  const mio = me.totale + ora;
  if (altri >= traguardo && mio <= altri) return 'pesca';
  if (mio >= traguardo && mio > altri && !m.veng) return 'sto';
  const car = me.car || {};
  const soglia = car.soglia ?? 0.98;
  const r = rischio(m, p);
  if (car.sette && me.linea.length >= 5 && r < 0.6) return 'pesca';
  if (r > (car.tetto ?? 1) && ora > 0) return 'sto';
  return atteso(m, p) > ora * soglia + 0.01 ? 'pesca' : 'sto';
}

function bersaglio(m, p, dati) {
  const avversari = dati.posti.filter((q) => q !== p);
  if (!avversari.length) return p;
  let meglio = dati.posti.includes(p) ? p : avversari[0];
  let val = -1e9;
  for (const q of dati.posti) {
    const u = utileBersaglio(m, p, q, dati.carta);
    if (u > val) { val = u; meglio = q; }
  }
  return meglio;
}

function utileBersaglio(m, p, q, c) {
  const x = m.g[q];
  const punti = x.stato !== 'sballato' ? m.puntiRound(q) : 0;
  const car = m.g[p].car || {};
  const forza = (x.totale / Math.max(50, m.cfg.traguardo)) * (car.cattiveria ?? 1);
  const capriccio = Math.random() * (car.caos ?? 0);
  const r = rischio(m, q);
  const mio = q === p;
  let u = 0;
  if (c === 'freeze') {
    u = mio ? (punti >= 18 ? (punti - 18) * (0.5 + r * 2) : -30 + punti) : 20 - punti + 15 * forza;
  } else if (c === 'flip3' || c === 'flip4') {
    const sballo = 1 - (1 - r) ** (c === 'flip3' ? 3 : 4);
    u = mio ? (1 - sballo) * 14 - sballo * (punti + 6) : sballo * (punti + 8 + 10 * forza) - (1 - sballo) * 9;
  } else if (c === 'ancora1') {
    u = mio ? (1 - r) * 5 - r * (punti + 4) - (x.stato === 'attivo' && punti < 15 ? 6 : 0)
      : r * (punti + 6 + 10 * forza) - (1 - r) * 5 + (x.stato === 'attivo' && punti < 12 ? 5 : 0);
  } else if (c === 'seconda') {
    u = -x.totale;
  } else if (c === 'flip7') {
    u = mio ? 15 : (x.totale + punti > m.g[p].totale + m.puntiRound(p) ? 16 : 8 * forza);
  } else if (tipo(c) === 'mod') {
    const y = copia(x);
    y.mod.push(c);
    const perdita = punteggio(x, m.cfg) - punteggio(y, m.cfg);
    u = mio ? -perdita - 0.5 : perdita * (0.6 + forza) + (x.stato === 'fermo' ? 2 : 0);
  }
  return u + capriccio;
}

function carta(m, p, dati) {
  let meglio = 0;
  let val = -1e9;
  dati.scelte.forEach((s, i) => {
    let u = 0;
    if (dati.motivo === 'steal') u = delta(m, p, [[s.p, s.c, p]]);
    else if (dati.motivo === 'scarta') u = delta(m, p, [[s.p, s.c, -1]]);
    else if (dati.motivo === 'swap1') {
      u = -1e9;
      for (const b of m.scoperte(s.p)) u = Math.max(u, delta(m, p, [[s.p, s.c, b.p], [b.p, b.c, s.p]]));
    } else if (dati.motivo === 'swap2') {
      const a = dati.prima;
      u = delta(m, p, [[a.p, a.c, s.p], [s.p, s.c, a.p]]);
    }
    if (u > val) { val = u; meglio = i; }
  });
  return meglio;
}

// vantaggio per p di una serie di spostamenti [da, carta, a] (a = -1: scartata)
function delta(m, p, mosse) {
  const copie = new Map();
  for (const mo of mosse) for (const q of [mo[0], mo[2]]) if (q >= 0 && !copie.has(q)) copie.set(q, copia(m.g[q]));
  for (const mo of mosse) { const x = copie.get(mo[0]); if (!togli(x.linea, mo[1])) togli(x.mod, mo[1]); }
  for (const mo of mosse) {
    if (mo[2] < 0) continue;
    const y = copie.get(mo[2]);
    if (tipo(mo[1]) === 'mod') y.mod.push(mo[1]);
    else {
      const es = arrivo(y, mo[1]);
      if (es.sballa) y.stato = 'sballato';
      if (es.flip7) y.flip7 = true;
    }
  }
  let u = 0;
  for (const [q, y] of copie) {
    const d = punteggio(y, m.cfg) - punteggio(m.g[q], m.cfg);
    if (q === p) u += d;
    else u -= d * (0.6 + m.g[q].totale / Math.max(50, m.cfg.traguardo));
  }
  return u;
}
