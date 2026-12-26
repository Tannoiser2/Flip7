// Il banco su un telefono: quando non c'è il tabellone, il telefono di chi apre la stanza fa girare la partita
// (motore.js), ascolta i posti e le scelte degli altri telefoni e scrive lo stato pubblico della stanza,
// nello stesso formato che scrive il tabellone (scripts/main.gd, _pubblica), più banco: true.
import { RADICE, SALVATAGGI, nuovoCodice } from './rete.js';
import { Motore, NOMI_IA, RITRATTI, CARATTERI } from './motore.js';
import { nome as nomeCarta } from './regole.js';

const MAX = 10;
const SERENO = 0, ALLEGRO = 1, ARRABBIATO = 2, TRISTE = 3, SORPRESO = 4;
const PAUSE = { pensa: 900, pesca: 1100, numero: 350, sballa: 1600, seconda_usata: 1600, ferma: 700, azione: 1900, scartata: 1900, ruba: 1900,
  scarta: 1900, scambia: 1900, sfortunato: 1900, malus: 1900, mod: 800, seconda: 800, flip7: 2800, round: 1300, rimescola: 1200 };
const aspetta = (ms) => new Promise((ok) => setTimeout(ok, ms));

// apre una stanza nuova (regola comune della ludoteca: host, created, status) e ne restituisce il codice
export async function apriStanza(rete) {
  let c = '';
  for (let i = 0; i < 30 && !c; i++) {
    const k = nuovoCodice();
    if (!(await rete.get(`${RADICE}/${k}/host`))) c = k;
  }
  if (!c) throw new Error('Non riesco ad aprire una stanza: riprova.');
  await rete.set(`${RADICE}/${c}/host`, rete.uid);
  await rete.set(`${RADICE}/${c}/created`, Date.now());
  await rete.set(`${RADICE}/${c}/status`, 'attesa');
  return c;
}

export function partitaSalvata() {
  try {
    const j = JSON.parse(localStorage.getItem('flip7_banco') || 'null');
    return j && j.codice && j.motore && j.motore.fase !== 'fine' ? j : null;
  } catch (e) { return null; }
}

export class Banco {
  constructor(rete, codice, velocita = 1) {
    this.rete = rete;
    this.codice = codice;
    this.vel = velocita;
    this.opz = { variante: 'base', brutale: false, traguardo: 200, tavolo: 4, prob: false };   // prob: i telefoni mostrano rischio e probabilità
    try { Object.assign(this.opz, JSON.parse(localStorage.getItem('flip7_banco_opz') || '{}')); } catch (e) { /* ok */ }
    this.posti = {};
    this.m = null;
    this.fase = 'attesa';
    this.sovra = '';
    this.sovraAttesa = false;
    this.umori = {};
    this.ev = null;
    this.v = 0;
    this.stacca = [];
  }

  ascolta() {
    const p = `${RADICE}/${this.codice}`;
    const posto = (k, v) => {
      const i = Number(k);
      const nuovo = !this.posti[i];
      this.posti[i] = { uid: v?.uid || '', nome: String(v?.name || '').trim().slice(0, 24) };
      this._postoCambiato(i, nuovo);
    };
    this.stacca.push(this.rete.onFigli(`${p}/seats`, { aggiunto: posto, cambiato: posto, tolto: (k) => { delete this.posti[Number(k)]; this._postoLiberato(Number(k)); } }));
    this.stacca.push(this.rete.onFigli(`${p}/acts`, { aggiunto: (k, v) => { if (v && v.k) this._azione(Number(v.s), v.k, v.v || ''); } }));
    this.pubblica();
  }

  chiudi() {
    for (const f of this.stacca) { try { f(); } catch (e) { /* ok */ } }
    this.stacca = [];
    if (this.m) this.m.fermato = true;
  }

  opzione(k, v) {
    if (k === 'variante') {
      this.opz.brutale = v === 'brutal';
      this.opz.variante = v === 'base' ? 'base' : 'vengeance';
    } else this.opz[k] = v;
    const umani = Object.keys(this.posti).length;
    this.opz.tavolo = Math.max(2, umani, Math.min(MAX, this.opz.tavolo));
    try { localStorage.setItem('flip7_banco_opz', JSON.stringify(this.opz)); } catch (e) { /* ok */ }
    this.pubblica();
  }

  giocatoriIniziali() {
    const gg = Object.keys(this.posti).map(Number).sort((a, b) => a - b).slice(0, MAX)
      .map((i) => ({ nome: this.posti[i].nome, tipo: 'umano', uid: this.posti[i].uid, posto: i }));
    for (let k = 0; gg.length < this.opz.tavolo && gg.length < MAX; k++) {
      gg.push({ nome: NOMI_IA[k % 10], tipo: 'ia', car: CARATTERI[k % 10], ritratto: RITRATTI[k % 10], posto: -1 });
    }
    return gg;
  }

  // ---------------------------------------------------------------- partita
  inizia(giocatori = null) {
    const gg = giocatori || this.giocatoriIniziali();
    if (gg.length < 2) return;
    if (this.m) this.m.fermato = true;
    this.m = new Motore();
    this.m.nuovaPartita(gg, this.opz);
    this._parti();
  }

  riprendi(salvata) {
    this.opz = { ...this.opz, ...salvata.opz };
    this.m = new Motore();
    this.m.carica(salvata.motore);
    this._parti();
  }

  rivincita() {
    this.inizia(this.m.g.map((x) => ({ nome: x.nome, tipo: x.tipo, uid: x.uid, car: x.car, ritratto: x.ritratto, posto: x.posto, iaNome: x.iaNome })));
  }

  tornaInSala() {
    if (this.m) this.m.fermato = true;
    this.m = null;
    this.fase = 'attesa';
    this.sovra = '';
    this.sovraAttesa = false;
    this._salva(true);
    this.rete.set(`${RADICE}/${this.codice}/status`, 'attesa').catch(() => {});
    this.pubblica();
  }

  decideIA() { this.m?.decideIA(); }

  _parti() {
    const m = this.m;
    this.fase = 'gioco';
    this.sovra = '';
    this.umori = {};
    this.ev = null;
    m.ritmo = (e) => this._ritmo(m, e);
    m.suRichiesta = () => this.pubblica();
    m.suSalvataggio = () => this._salva(m.fase === 'fine');
    this.rete.set(`${RADICE}/${this.codice}/status`, 'gioco').catch(() => {});
    this.pubblica();
    m.gioca();
  }

  _salva(cancella) {
    const j = cancella || !this.m ? '' : JSON.stringify({ codice: this.codice, opz: this.opz, motore: this.m.stato() });
    try { if (j) localStorage.setItem('flip7_banco', j); else localStorage.removeItem('flip7_banco'); } catch (e) { /* ok */ }
    const p = `${SALVATAGGI}/${this.rete.uid}`;
    (j ? this.rete.set(p, { stato: j }) : this.rete.remove(p)).catch(() => {});
  }

  async _ritmo(m, e) {
    if (m !== this.m) return;
    if (e.t !== 'pensa') { this.ev = e; this._reazioni(e); }
    this.pubblica();
    if (e.t === 'fine_round') {
      this.sovra = 'round';
      this.sovraAttesa = true;
      this.pubblica();
      const fino = Date.now() + 14000 * this.vel;
      while (this.sovraAttesa && Date.now() < fino && m === this.m) await aspetta(120);
      if (m !== this.m) return;
      this.sovra = '';
    } else if (e.t === 'fine_partita') {
      this.sovra = 'fine';
    } else {
      await aspetta((PAUSE[e.t] || 600) * this.vel);
    }
    if (m === this.m) this.pubblica();
  }

  _umore(p, e, durata = 4000) { if (p >= 0) this.umori[p] = { e, fino: Date.now() + durata }; }

  _espressione(p) {
    const u = this.umori[p];
    if (u && Date.now() < u.fino) return u.e;
    const x = this.m.g[p];
    return x.flip7 ? ALLEGRO : x.stato === 'sballato' ? TRISTE : SERENO;
  }

  // le facce delle IA reagiscono a quello che succede (come sul tabellone)
  _reazioni(e) {
    const m = this.m;
    const p = e.p ?? -1;
    const da = e.da ?? -1;
    if (e.t === 'round') this.umori = {};
    else if (e.t === 'flip7') m.g.forEach((x, q) => this._umore(q, q === p ? ALLEGRO : SORPRESO, q === p ? 9000 : 3500));
    else if (e.t === 'seconda_usata') this._umore(p, SORPRESO);
    else if (e.t === 'numero') { if (m.g[p].linea.length >= 5) this._umore(p, ALLEGRO, 2500); }
    else if (e.t === 'ferma') { if (m.puntiRound(p) >= 20) this._umore(p, ALLEGRO, 3000); }
    else if (e.t === 'azione' || e.t === 'scarta') { if (da !== p) this._umore(p, ARRABBIATO, 5000); }
    else if (e.t === 'ruba') { this._umore(p, ARRABBIATO, 5000); this._umore(da, ALLEGRO); }
    else if (e.t === 'scambia') { this._umore(p, SORPRESO); this._umore(e.q ?? -1, SORPRESO); }
    else if (e.t === 'mod') { if (m.veng) { if (da !== p) this._umore(p, ARRABBIATO, 5000); } else this._umore(p, ALLEGRO, 3000); }
    else if (e.t === 'sfortunato') this._umore(p, TRISTE, 5000);
    else if (e.t === 'malus') this._umore(p, ARRABBIATO, 6000);
    else if (e.t === 'fine_round') {
      const mx = Math.max(1, ...e.punti);
      e.punti.forEach((v, q) => { if (v >= mx) this._umore(q, ALLEGRO, 16000); else if (v <= 0) this._umore(q, TRISTE, 16000); });
    } else if (e.t === 'fine_partita') m.g.forEach((x, q) => this._umore(q, q === p ? ALLEGRO : TRISTE, 9e9));
  }

  // ---------------------------------------------------------------- telefoni
  _postoCambiato(i, nuovo) {
    const m = this.m;
    if (this.fase !== 'gioco' || !m) { if (nuovo) this.opzione('tavolo', this.opz.tavolo); else this.pubblica(); return; }
    const x = m.g.find((y) => y.posto === i);
    if (x) {
      x.nome = this.posti[i].nome;
      x.uid = this.posti[i].uid;
    } else {
      // un telefono entra a partita iniziata: prende il posto di un giocatore IA
      const ia = m.g.find((y) => y.tipo === 'ia');
      if (ia) {
        Object.assign(ia, { tipo: 'umano', posto: i, iaNome: ia.nome, nome: this.posti[i].nome, uid: this.posti[i].uid });
        m.nota(`${ia.nome} entra al posto di ${ia.iaNome}.`);
      }
    }
    this.pubblica();
  }

  _postoLiberato(i) {
    const m = this.m;
    if (this.fase === 'gioco' && m) {
      const p = m.g.findIndex((y) => y.posto === i);
      if (p >= 0) {
        const x = m.g[p];
        m.nota(`${x.nome} ha lasciato il tavolo: gioca l'IA.`);
        Object.assign(x, { tipo: 'ia', posto: -1, nome: x.iaNome || x.nome });
        if (!x.car || !Object.keys(x.car).length) Object.assign(x, { car: CARATTERI[p % 10], ritratto: RITRATTI[p % 10], nome: x.iaNome || NOMI_IA[p % 10] });
        if (m.attesa && m.attesa.p === p) m.decideIA();
      }
    }
    this.pubblica();
  }

  _azione(s, k, v) {
    const m = this.m;
    if (!m || this.fase !== 'gioco') return;
    if (k === 'avanti') { if (m.g.some((x) => x.posto === s)) this.sovraAttesa = false; return; }
    if (k !== 'r' || !m.attesa) return;
    let j = null;
    try { j = JSON.parse(v); } catch (e) { return; }
    if (!j || j.id === undefined || m.g[m.attesa.p].posto !== s) return;
    m.rispondi(j.id, j.v);
  }

  caccia(i) { this.rete.remove(`${RADICE}/${this.codice}/seats/${i}`).catch(() => {}); }

  domanda(a) {
    const n = this.m.g[a.p].nome;
    const d = a.dati;
    if (a.tipo === 'turno') return d.scelte.includes('sto') ? `${n}: peschi o ti fermi?` : `${n}: devi pescare.`;
    if (a.tipo === 'bersaglio') {
      const t = { freeze: 'chi congeli?', flip3: 'chi deve girare tre carte?', flip4: 'chi deve girare quattro carte?', seconda: 'a chi regali la Seconda Occasione?',
        ancora1: 'chi prende Ancora Una (e poi si ferma)?', flip7: '+15 a te, oppure -15 a un altro?' }[d.carta];
      return `${n}: ${t || `a chi dai il modificatore ${nomeCarta(d.carta)}?`}`;
    }
    const t = { steal: 'quale carta rubi?', scarta: 'quale carta fai scartare?', swap1: 'scegli la prima carta da scambiare.', swap2: 'scegli la seconda carta (di un altro giocatore).' }[d.motivo];
    return `${n}: ${t || ''}`;
  }

  // lo stato pubblico per i telefoni: come quello del tabellone, più banco: true
  pubblica() {
    this.v += 1;
    const d = { v: this.v, banco: true, fase: this.fase, cfg: { variante: this.opz.variante, brutale: this.opz.brutale, traguardo: this.opz.traguardo }, tavolo: this.opz.tavolo, prob: !!this.opz.prob };
    const m = this.m;
    if (this.fase === 'gioco' && m) {
      const mz = m.mazzo.length ? m.mazzo : m.scarti;
      const resto = {};
      for (const c of mz) resto[c] = (resto[c] || 0) + 1;
      Object.assign(d, {
        cfg: m.cfg, round: m.round, mazziere: m.mazziere, nm: m.mazzo.length, ns: m.scarti.length, resto: this.opz.prob ? resto : {},
        g: m.g.map((x, p) => ({ n: x.nome, t: x.tipo, s: x.posto, tot: x.totale, ult: x.ultimo, st: x.stato, l: x.linea, m: x.mod, sec: x.seconda, f7: x.flip7,
          pr: m.puntiRound(p), r: x.tipo === 'ia' ? x.ritratto : '', e: this._espressione(p) })),
        diario: m.diario.slice(-5), vinc: m.vincitore, sovra: this.sovra,
      });
      if (this.sovra === 'fine') d.fase = 'fine';
      if (m.attesa) d.a = { id: m.attesa.id, p: m.attesa.p, tipo: m.attesa.tipo, dati: m.attesa.dati, txt: this.domanda(m.attesa) };
      if (this.ev) d.ev = { t: this.ev.t, p: this.ev.p ?? -1, c: this.ev.carta || '', giro: this.ev.giro || 0, di: this.ev.di || 0 };
    }
    this.rete.set(`${RADICE}/${this.codice}/game`, JSON.stringify(d)).catch((e) => console.warn(e));
  }
}
