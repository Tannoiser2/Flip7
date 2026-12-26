// Il telefono del giocatore: si entra con il QR code, ci si fa un selfie, si pesca o ci si ferma,
// si scelgono i bersagli delle azioni e si guarda il tavolo. In più: il calcolo delle probabilità.
import { creaRete, RADICE } from './rete.js';
import { suona, sbloccaAudio } from './suoni.js';
import { nome as nomeCarta, SPIEGA, tipo, probabilita } from './regole.js';
import { Banco, apriStanza, partitaSalvata } from './banco.js';

const q = new URLSearchParams(location.search);
const app = document.getElementById('app');
const MAX = 10;
const COLORI = ['#e5412d', '#3fb8c4', '#2f9e57', '#8e44ad', '#f08a1c', '#2a6fdb', '#d63384', '#6b7a12', '#a0522d', '#1f9c9c'];

let rete = null;
let codice = (q.get('s') || '').toUpperCase();
let nome = carica('flip7_nome');
let foto = carica('flip7_foto');
let posto = -1;
let posti = {};
let stato = null;
let scheda = 'io';
let errore = '';
let stacca = [];
let ultimaRichiesta = 0;
let inviata = 0;
let occupato = false;
let ultimoHtml = '';
let banco = null;                 // se questo telefono ha aperto la stanza e fa da banco (niente tabellone)
const VEL = Number(q.get('vel')) || 1;

function carica(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
function salva(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ok */ } }
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (x) => Math.round(x * 100) + '%';
const img = (c, cls = '') => `<img class="carta ${cls}" src="img/carte/${c}.webp" alt="${esc(nomeCarta(c))}">`;

// ---------------------------------------------------------------- ingresso
function disegnaIngresso() {
  app.innerHTML = `
  <div class="ingresso">
    <div class="logo">FLIP 7</div>
    <div class="foglio">
      <label class="selfie" id="selfie">
        ${foto ? `<img src="${foto}" alt="">` : '<span>FATTI<br>UN SELFIE</span>'}
        <input type="file" accept="image/*" capture="user" id="scatto" hidden>
      </label>
      <div class="piccolo">${foto ? 'Tocca la foto per rifarla' : 'La tua faccia comparirà sul tabellone'}</div>
      <input id="nome" class="campo" maxlength="14" placeholder="Il tuo nome" value="${esc(nome)}" autocomplete="off">
      <input id="codice" class="campo codice" maxlength="4" placeholder="CODICE" value="${esc(codice)}" autocomplete="off" autocapitalize="characters">
      <button id="entra" class="bottone verde">ENTRA</button>
      <div class="oppure">non c'è un tabellone? fai tu da banco</div>
      <button id="apri" class="bottone blu">APRI UNA STANZA</button>
      ${partitaSalvata() ? '<button id="riprendi" class="bottone giallo">RIPRENDI LA PARTITA</button>' : ''}
      <div class="errore">${esc(errore)}</div>
    </div>
  </div>`;
  document.getElementById('scatto').addEventListener('change', (e) => scatta(e.target.files[0], disegnaIngresso));
  document.getElementById('nome').addEventListener('input', (e) => { nome = e.target.value; });
  document.getElementById('codice').addEventListener('input', (e) => { codice = e.target.value.toUpperCase(); });
  document.getElementById('entra').addEventListener('click', () => entra());
  document.getElementById('apri').addEventListener('click', () => apri(null));
  document.getElementById('riprendi')?.addEventListener('click', () => apri(partitaSalvata()));
}

// questo telefono apre la stanza e fa da banco; con una partita salvata la riprende nella stessa stanza
async function apri(salvata) {
  if (occupato) return;
  sbloccaAudio();
  nome = (nome || '').trim().slice(0, 14);
  if (!nome) { errore = 'Scrivi il tuo nome.'; return disegnaIngresso(); }
  occupato = true;
  errore = '';
  try {
    if (!rete) { rete = creaRete(); await rete.init(); }
    let c = '';
    if (salvata && (await rete.get(`${RADICE}/${salvata.codice}/host`)) === rete.uid) c = salvata.codice;
    if (!c) c = await apriStanza(rete);
    codice = c;
    posto = -1;
    stato = null;
    posti = {};
    banco = new Banco(rete, c, VEL);
    banco.ascolta();
    occupato = false;
    await entra();
    if (posto < 0) throw new Error(errore || 'Non riesco a entrare nella stanza.');
    if (salvata) banco.riprendi(salvata);
  } catch (e) {
    errore = String(e?.message || e);
    occupato = false;
    if (banco) { banco.chiudi(); banco = null; }
    disegnaIngresso();
  }
}

// il selfie: ritagliato quadrato e rimpicciolito (160 pixel, JPEG) per stare nella stanza
async function scatta(file, poi) {
  if (!file) return;
  try {
    const url = URL.createObjectURL(file);
    const im = new Image();
    await new Promise((ok, ko) => { im.onload = ok; im.onerror = ko; im.src = url; });
    const lato = Math.min(im.naturalWidth, im.naturalHeight);
    const c = document.createElement('canvas');
    c.width = c.height = 160;
    c.getContext('2d').drawImage(im, (im.naturalWidth - lato) / 2, (im.naturalHeight - lato) / 2, lato, lato, 0, 0, 160, 160);
    foto = c.toDataURL('image/jpeg', 0.72);
    URL.revokeObjectURL(url);
    salva('flip7_foto', foto);
    if (posto >= 0 && rete) rete.set(`${RADICE}/${codice}/seats/${posto}/foto`, foto).catch(() => {});
  } catch (e) { errore = 'Non riesco a leggere la foto.'; }
  poi();
}

// auto: rientro automatico dopo una ricarica della pagina (solo in una stanza aperta da poco)
async function entra(auto = false) {
  if (occupato) return;
  sbloccaAudio();
  nome = (nome || '').trim().slice(0, 14);
  codice = (codice || '').trim().toUpperCase();
  if (!nome) { errore = 'Scrivi il tuo nome.'; return disegnaIngresso(); }
  if (codice.length !== 4) { errore = 'Scrivi il codice di 4 lettere che vedi sul tabellone.'; return disegnaIngresso(); }
  occupato = true;
  errore = '';
  salva('flip7_nome', nome);
  try {
    if (!rete) { rete = creaRete(); await rete.init(); }
    const host = await rete.get(`${RADICE}/${codice}/host`);
    if (!host) throw new Error('Stanza non trovata: controlla il codice.');
    if (auto) {
      // una stanza di ieri non è la partita di stasera: si torna alla pagina d'ingresso
      const creata = Number(await rete.get(`${RADICE}/${codice}/created`)) || 0;
      if (Date.now() - creata > 6 * 3600 * 1000) { occupato = false; dimentica(); disegnaIngresso(); return; }
    }
    const seats = (await rete.get(`${RADICE}/${codice}/seats`)) || {};
    let mio = -1;
    for (const [k, v] of Object.entries(seats)) if (v && v.uid === rete.uid) mio = Number(k);
    const dati = { uid: rete.uid, name: nome };
    if (foto) dati.foto = foto;
    if (mio >= 0) {
      await rete.set(`${RADICE}/${codice}/seats/${mio}`, dati);
    } else {
      for (let i = 0; i < MAX && mio < 0; i++) {
        if (seats[i]) continue;
        try { await rete.set(`${RADICE}/${codice}/seats/${i}`, dati); mio = i; } catch (e) { /* posto appena preso da un altro */ }
      }
      if (mio < 0) throw new Error('Il tavolo è pieno.');
    }
    posto = mio;
    salva('flip7_stanza', codice);
    indirizzoStanza(banco ? '' : codice);
    ascolta();
    schermoAcceso();
  } catch (e) {
    errore = String(e?.message || e);
    occupato = false;
    disegnaIngresso();
    return;
  }
  occupato = false;
}

function ascolta() {
  for (const f of stacca) { try { f(); } catch (e) { /* ok */ } }
  stacca = [];
  let visto = false;
  stacca.push(rete.on(`${RADICE}/${codice}/seats`, (v) => {
    posti = v || {};
    if (posti[posto]?.uid === rete.uid) visto = true;
    else if (visto) { dimentica(); esci(v ? 'Sei stato tolto dal tavolo.' : 'La stanza è stata chiusa.'); return; }
    disegna();
  }));
  stacca.push(rete.on(`${RADICE}/${codice}/game`, (v) => {
    let s = null;
    try { s = typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { s = null; }
    const prima = stato;
    stato = s;
    avvisi(prima, s);
    disegna();
  }));
}

// l'indirizzo della pagina segue la stanza: con una ricarica si rientra in quella giusta, non in una vecchia
function indirizzoStanza(c) {
  try {
    const u = new URL(location.href);
    if (c) u.searchParams.set('s', c); else u.searchParams.delete('s');
    history.replaceState(null, '', u);
  } catch (e) { /* ok */ }
}
function dimentica() {
  codice = '';
  salva('flip7_stanza', '');
  indirizzoStanza('');
}

// esce davvero dalla stanza: libera il posto (chi fa da banco chiude la stanza per tutti)
async function lascia() {
  const c = codice, i = posto, eraBanco = !!banco;
  if (eraBanco) { try { localStorage.removeItem('flip7_banco'); } catch (e) { /* ok */ } }
  dimentica();
  esci('');
  try {
    if (eraBanco) await rete.remove(`${RADICE}/${c}`);
    else if (i >= 0) await rete.remove(`${RADICE}/${c}/seats/${i}`);
  } catch (e) { /* ok */ }
}

function esci(msg) {
  if (banco) { banco.chiudi(); banco = null; }
  for (const f of stacca) { try { f(); } catch (e) { /* ok */ } }
  stacca = [];
  posto = -1;
  stato = null;
  errore = msg || '';
  disegnaIngresso();
}

async function schermoAcceso() {
  try { if ('wakeLock' in navigator) await navigator.wakeLock.request('screen'); } catch (e) { /* ok */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && posto >= 0) schermoAcceso(); });

// ---------------------------------------------------------------- gioco
function io() { return stato?.g ? stato.g.findIndex((x) => x.s === posto) : -1; }

function avvisi(prima, s) {
  if (!s) return;
  const me = io();
  const a = s.a;
  if (a && a.p === me && a.id !== ultimaRichiesta) {
    ultimaRichiesta = a.id;
    scheda = 'io';
    suona('tocca');
    try { navigator.vibrate?.([120, 60, 120]); } catch (e) { /* ok */ }
    document.body.classList.add('lampo');
    setTimeout(() => document.body.classList.remove('lampo'), 700);
  }
  const ev = s.ev;
  if (ev && (!prima?.ev || prima.v !== s.v) && ev.p === me) {
    if (ev.t === 'sballa') suona('sballa');
    else if (ev.t === 'flip7') suona('flip7');
    else if (ev.t === 'seconda_usata') suona('salvo');
  }
  if (s.fase === 'fine' && prima?.fase !== 'fine' && s.vinc === me) suona('vittoria');
}

function rispondi(v) {
  const a = stato?.a;
  if (!a || a.p !== io() || inviata === a.id) return;
  inviata = a.id;
  suona('click');
  rete.push(`${RADICE}/${codice}/acts`, { s: posto, k: 'r', v: JSON.stringify({ id: a.id, v }) }).catch(() => { inviata = 0; });
  if (stato.banco) scheda = 'tavolo';
  disegna();
}
function avanti() {
  rete.push(`${RADICE}/${codice}/acts`, { s: posto, k: 'avanti', v: String(stato?.round || 0) }).catch(() => {});
}

function avatar(g, i, cls = '') {
  const f = posti[g.s]?.foto;
  if (f) return `<span class="avatar ${cls}"><img src="${f}" alt=""></span>`;
  if (g.r && g.t === 'ia') return `<span class="avatar ${cls}"><img src="img/ritratti/${g.r}_${g.e || 0}.webp" alt=""></span>`;
  return `<span class="avatar ${cls}" style="background:${COLORI[i % COLORI.length]}">${g.t === 'ia' ? 'IA' : esc((g.n || '?')[0].toUpperCase())}</span>`;
}
function etichetta(g) {
  if (g.f7) return '<span class="stato f7">FLIP 7!</span>';
  if (g.st === 'sballato') return '<span class="stato sballato">SBALLATO</span>';
  if (g.st === 'fermo') return '<span class="stato fermo">FERMO</span>';
  return '<span class="stato gioco">IN GIOCO</span>';
}
function carteDi(g) { return [...g.l, ...g.m, ...(g.sec ? ['seconda'] : [])]; }

function disegna() {
  if (posto < 0) return;
  if (!stato || stato.fase === 'attesa') return disegnaAttesa();
  const me = io();
  const g = me >= 0 ? stato.g[me] : null;
  const a = stato.a;
  const mio = a && a.p === me && inviata !== a.id;
  if (scheda === 'prob' && !stato.prob) scheda = 'io';   // chi apre la stanza può spegnere le probabilità
  let corpo = '';
  if (scheda === 'banco' && banco) corpo = vistaBanco();
  else if (scheda === 'tavolo' || !g) corpo = vistaTavolo(me);
  else if (scheda === 'prob') corpo = vistaProb(g);
  else corpo = vistaIo(g, me, a, mio);
  const messaggio = a ? a.txt : (stato.diario?.length ? stato.diario[stato.diario.length - 1] : '');
  const html = `
  <div class="gioco ${stato.cfg.variante}">
    <header>
      ${g ? avatar(g, me, 'grande') : ''}
      <div class="chi"><b>${esc(g ? g.n : nome)}</b><span>${g ? etichetta(g) + ` round ${g.pr >= 0 ? '+' : ''}${g.pr}` : 'guardi la partita'}</span></div>
      <div class="totale">${g ? g.tot : ''}<small>di ${stato.cfg.traguardo}</small></div>
    </header>
    <div class="messaggio ${mio ? 'mio' : ''}">${esc(messaggio)}</div>
    <main>${corpo}</main>
    <nav>
      <button data-scheda="io" class="${scheda === 'io' ? 'su' : ''}">LE MIE CARTE</button>
      <button data-scheda="tavolo" class="${scheda === 'tavolo' ? 'su' : ''}">TAVOLO</button>
      ${stato.prob ? `<button data-scheda="prob" class="${scheda === 'prob' ? 'su' : ''}">PROBABILITA'</button>` : ''}
      ${banco ? `<button data-scheda="banco" class="${scheda === 'banco' ? 'su' : ''}">BANCO</button>` : ''}
    </nav>
    ${cartaGirata(me)}
    ${sovra(me)}
  </div>`;
  // si ridisegna solo se cambia qualcosa: un tocco a metà non va perso
  if (html === ultimoHtml && app.firstElementChild?.classList.contains('gioco')) return;
  ultimoHtml = html;
  app.innerHTML = html;
  app.querySelectorAll('[data-scheda]').forEach((b) => b.addEventListener('click', () => { scheda = b.dataset.scheda; disegna(); }));
  app.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', () => rispondi(b.dataset.tipo === 's' ? b.dataset.r : Number(b.dataset.r))));
  app.querySelector('#avanti')?.addEventListener('click', avanti);
  app.querySelectorAll('[data-banco]').forEach((b) => b.addEventListener('click', () => comandoBanco(b.dataset.banco, b.dataset.v)));
  app.querySelector('[data-lascia]')?.addEventListener('click', lascia);
}

// senza tabellone: la carta appena girata compare grande per un momento su tutti i telefoni
function cartaGirata(me) {
  const ev = stato.ev;
  if (!stato.banco || !ev || ev.t !== 'pesca' || !ev.c || stato.sovra) return '';
  const chi = stato.g[ev.p];
  return `<div class="girata"><div>${img(ev.c)}<b>${esc(ev.p === me ? 'A TE' : chi?.n || '')}${ev.di ? ` - ${ev.giro} di ${ev.di}` : ''}</b></div></div>`;
}

function qrSvg(testo) {
  /* global qrcode */
  try {
    const qq = qrcode(0, 'M');
    qq.addData(testo);
    qq.make();
    return qq.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  } catch (e) { return ''; }
}
function indirizzo() {
  return location.href.split('?')[0].split('#')[0] + '?s=' + codice + (q.get('rete') === 'locale' ? '&rete=locale' : '');
}

function comandoBanco(c, v) {
  if (!banco) return;
  suona('click');
  if (c === 'inizia') banco.inizia();
  else if (c === 'ia') banco.decideIA();
  else if (c === 'rivincita') banco.rivincita();
  else if (c === 'sala') { scheda = 'io'; banco.tornaInSala(); }
  else if (c === 'caccia') banco.caccia(Number(v));
  else if (c === 'tavolo') banco.opzione('tavolo', banco.opz.tavolo + Number(v));
  else if (c === 'traguardo') banco.opzione('traguardo', Number(v));
  else if (c === 'variante') banco.opzione('variante', v);
  else if (c === 'prob') banco.opzione('prob', v === '1');
}

function vistaBanco() {
  const a = stato.a;
  const remoto = a && stato.g[a.p] && stato.g[a.p].s !== posto;
  return `<div class="banco">
    <div class="qr">${qrSvg(indirizzo())}</div>
    <div class="cod">${esc(codice)}</div>
    <div class="piccolo">Chi vuole entrare inquadra il codice o scrive le 4 lettere: prende il posto di un'IA.<br>Tieni questa pagina aperta: la partita gira sul tuo telefono.</div>
    ${remoto ? `<button class="bottone blu" data-banco="ia">DECIDE L'IA PER ${esc(stato.g[a.p].n.toUpperCase())}</button>` : ''}
    <button class="bottone giallo" data-banco="prob" data-v="${stato.prob ? 0 : 1}">${stato.prob ? 'NASCONDI' : 'MOSTRA'} LE PROBABILITA'</button>
    <button class="bottone" data-banco="sala">CHIUDI LA PARTITA</button>
  </div>`;
}

function vistaIo(g, me, a, mio) {
  const carte = carteDi(g);
  const n = carte.length;
  const cls = n <= 2 ? 'c2' : n <= 4 ? 'c4' : n <= 6 ? 'c6' : n <= 8 ? 'c8' : 'c12';
  const compatta = mio && a.tipo !== 'turno' ? 'compatta' : '';
  let h = `<div class="mie ${cls} ${g.st} ${compatta}">${n ? carte.map((c) => img(c)).join('') : '<div class="vuoto">Non hai ancora carte</div>'}</div>`;
  if (!mio) {
    const chi = a ? stato.g[a.p] : null;
    h += `<div class="aspetta">${a && a.p === me ? 'Scelta inviata...' : chi ? `Tocca a <b>${esc(chi.n)}</b>` : (stato.banco ? 'Guarda il tavolo' : 'Guarda il tabellone')}</div>`;
    return h;
  }
  const d = a.dati;
  if (a.tipo === 'turno') {
    const pr = probabilita(g, stato.resto || {}, stato.cfg);
    const livello = pr.sballo < 0.15 ? 'basso' : pr.sballo < 0.3 ? 'medio' : 'alto';
    h += `<div class="turno">
      <button class="mazzo" data-r="pesca" data-tipo="s"><img src="img/carte/${stato.cfg.variante === 'vengeance' ? 'vdorso' : 'dorso'}.webp" alt=""><b>PESCA</b></button>
      ${d.scelte.includes('sto') ? `<button class="bottone verde fermo" data-r="sto" data-tipo="s">MI FERMO<small>${g.pr} punti</small></button>` : '<div class="obbligo">Devi pescare</div>'}
    </div>
    ${stato.prob ? `<button class="rischio ${livello}" data-scheda="prob">Rischio di sballare: <b>${pct(pr.sballo)}</b></button>` : ''}`;
  } else if (a.tipo === 'bersaglio') {
    h += `<div class="scelta"><div class="incarta">${d.carta !== 'flip7' ? img(d.carta, 'media') : ''}<span>${esc(SPIEGA[d.carta] || (d.carta === 'flip7' ? 'Tocca te stesso per +15, un altro per togliergli 15 punti.' : 'Scegli chi riceve il modificatore.'))}</span></div>
      <div class="bersagli">${d.posti.map((p) => { const x = stato.g[p]; return `<button data-r="${p}">${avatar(x, p)}<b>${esc(p === me ? 'A ME' : x.n)}</b><small>round ${x.pr} - totale ${x.tot}</small></button>`; }).join('')}</div></div>`;
  } else if (a.tipo === 'carta') {
    const per = {};
    d.scelte.forEach((s, i) => { (per[s.p] = per[s.p] || []).push({ ...s, i }); });
    h += `<div class="scelta carte">${Object.entries(per).map(([p, l]) => `<div class="riga"><div class="di">${avatar(stato.g[p], Number(p))}<b>${esc(Number(p) === me ? 'Le mie' : stato.g[p].n)}</b></div><div class="lista">${l.map((s) => `<button data-r="${s.i}">${img(s.c)}</button>`).join('')}</div></div>`).join('')}</div>`;
  }
  return h;
}

function vistaTavolo(me) {
  const a = stato.a;
  // come sul tabellone: punteggio con il round in corso, e in alto chi ha più punti
  const chiuso = stato.sovra === 'round' || stato.fase === 'fine';
  const vivo = (x) => x.tot + (chiuso ? 0 : x.pr);
  const ordine = stato.g.map((x, i) => ({ x, i })).sort((u, v) => vivo(v.x) - vivo(u.x) || u.i - v.i);
  return `<div class="tavolo n${stato.g.length}">${ordine.map(({ x, i }) => `
    <div class="riga ${x.st} ${a && a.p === i ? 'tocca' : ''} ${i === me ? 'io' : ''}">
      ${avatar(x, i)}
      <div class="dati"><b>${esc(x.n)}</b><span>${etichetta(x)} ${x.pr >= 0 ? '+' : ''}${x.pr}</span></div>
      <div class="mini">${carteDi(x).map((c) => img(c)).join('')}</div>
      <div class="tot">${vivo(x)}</div>
    </div>`).join('')}
    <div class="mazzetto">Stanza ${esc(codice)} - round ${stato.round} - mazzo ${stato.nm} - scarti ${stato.ns}${banco ? '' : ' - <button data-lascia="1">ESCI</button>'}</div></div>`;
}

function vistaProb(g) {
  const pr = probabilita(g, stato.resto || {}, stato.cfg);
  if (!pr.tot) return '<div class="vuoto">Il mazzo si sta rimescolando.</div>';
  const fuori = g.st !== 'attivo';
  const barra = (et, p, cls) => `<div class="barra ${cls}"><span>${et}</span><i><u style="width:${Math.round(p * 100)}%"></u></i><b>${pct(p)}</b></div>`;
  const consiglio = fuori ? 'Sei fuori dal round: questi numeri valgono se dovessi ricevere una carta.' : pr.consiglio === 'pesca'
    ? (g.sec ? 'Hai la Seconda Occasione: pesca senza paura.' : 'I conti dicono: PESCA.') : 'I conti dicono: FERMATI.';
  return `<div class="prob">
    <div class="grande ${pr.sballo < 0.15 ? 'basso' : pr.sballo < 0.3 ? 'medio' : 'alto'}"><small>Rischio di sballare alla prossima carta</small><b>${pct(pr.sballo)}</b></div>
    ${barra('Numero buono', pr.buono, 'ok')}
    ${pr.salvo ? barra('Doppione, ma salvo', pr.salvo, 'ok') : ''}
    ${barra('Modificatore', pr.mod, 'neutro')}
    ${barra('Azione', pr.azione, 'neutro')}
    ${pr.azzera ? barra('7 Sfortunato', pr.azzera, 'male') : ''}
    ${g.l.length >= 6 ? barra('FLIP 7 subito', pr.flip7, 'ok') : ''}
    <div class="conti"><div>Se ti fermi<b>${pr.ora}</b></div><div>In media se peschi<b>${pr.atteso.toFixed(1)}</b></div></div>
    <div class="consiglio ${pr.consiglio}">${consiglio}</div>
    <div class="titolino">Numeri rimasti nel mazzo (${pr.tot} carte): in rosso quelli che ti fanno sballare</div>
    <div class="numeri">${pr.numeri.map((x) => `<div class="${x.mio ? 'mio' : ''} ${x.k ? '' : 'finito'}"><b>${x.v}</b><span>${x.k}</span></div>`).join('')}</div>
  </div>`;
}

function sovra(me) {
  if (stato.fase === 'fine') {
    const v = stato.g[stato.vinc];
    return `<div class="sovra"><div class="foglio"><h2>${stato.vinc === me ? 'HAI VINTO!' : 'HA VINTO ' + esc((v?.n || '').toUpperCase())}</h2>${classifica(me)}${banco ? '<button class="bottone verde" data-banco="rivincita">RIVINCITA</button><button class="bottone blu" data-banco="sala">SALA D\'ATTESA</button>' : `<p>La rivincita si decide ${stato.banco ? 'dal telefono che fa da banco' : 'sul tabellone'}.</p>`}</div></div>`;
  }
  if (stato.sovra === 'round') {
    return `<div class="sovra"><div class="foglio"><h2>FINE DEL ROUND ${stato.round}</h2>${classifica(me, true)}${me >= 0 ? '<button id="avanti" class="bottone verde">PROSSIMO ROUND</button>' : ''}</div></div>`;
  }
  return '';
}
function classifica(me, round = false) {
  const ord = stato.g.map((x, i) => ({ x, i })).sort((a, b) => b.x.tot - a.x.tot);
  return `<div class="classifica">${ord.map(({ x, i }) => `<div class="${i === me ? 'io' : ''}">${avatar(x, i)}<b>${esc(x.n)}</b>${round ? `<span class="${x.ult > 0 ? 'piu' : 'zero'}">${x.ult >= 0 ? '+' : ''}${x.ult}</span>` : ''}<em>${x.tot}</em></div>`).join('')}</div>`;
}

function disegnaSalaBanco() {
  const o = banco.opz;
  const gg = banco.giocatoriIniziali();
  const scelta = (et, acceso, c, v) => `<button class="${acceso ? 'su' : ''}" data-banco="${c}" data-v="${v}">${et}</button>`;
  const html = `
  <div class="ingresso sala">
    <div class="foglio">
      <div class="riga-qr"><div class="qr">${qrSvg(indirizzo())}</div><div><div class="piccolo">Stanza</div><div class="cod">${esc(codice)}</div><div class="piccolo">Gli altri inquadrano il codice<br>o scrivono le 4 lettere</div></div></div>
      <div class="presenti">${gg.map((x, i) => `<div>${x.tipo === 'ia' ? `<span class="avatar"><img src="img/ritratti/${x.ritratto}_0.webp" alt=""></span>` : (posti[x.posto]?.foto ? `<span class="avatar"><img src="${posti[x.posto].foto}" alt=""></span>` : `<span class="avatar" style="background:${COLORI[i % COLORI.length]}">${esc((x.nome || '?')[0].toUpperCase())}</span>`)}<b>${esc(x.nome)}</b>${x.tipo !== 'ia' && x.posto !== posto ? `<button class="via" data-banco="caccia" data-v="${x.posto}">X</button>` : ''}</div>`).join('')}</div>
      <div class="scelte">${scelta('FLIP 7', o.variante === 'base', 'variante', 'base')}${scelta('VENGEANCE', o.variante === 'vengeance' && !o.brutale, 'variante', 'vengeance')}${scelta('BRUTAL', o.variante === 'vengeance' && o.brutale, 'variante', 'brutal')}</div>
      <div class="scelte"><span>Si vince a</span>${[100, 200, 300].map((t) => scelta(t, o.traguardo === t, 'traguardo', t)).join('')}</div>
      <div class="scelte"><span>Posti (i vuoti all'IA)</span><button data-banco="tavolo" data-v="-1">-</button><b>${o.tavolo}</b><button data-banco="tavolo" data-v="1">+</button></div>
      <div class="scelte due"><span>Probabilità</span>${scelta('NASCOSTE', !o.prob, 'prob', 0)}${scelta('VISIBILI', o.prob, 'prob', 1)}</div>
      <button class="bottone verde" data-banco="inizia">INIZIA LA PARTITA</button>
      <div class="piccolo"><label class="cambia">Cambia il tuo selfie<input type="file" accept="image/*" capture="user" id="scatto" hidden></label> - <button class="cambia" data-lascia="1">Chiudi la stanza</button></div>
    </div>
  </div>`;
  if (html === ultimoHtml && app.firstElementChild?.classList.contains('sala')) return;
  ultimoHtml = html;
  app.innerHTML = html;
  app.querySelectorAll('[data-banco]').forEach((b) => b.addEventListener('click', () => comandoBanco(b.dataset.banco, b.dataset.v)));
  app.querySelector('[data-lascia]')?.addEventListener('click', lascia);
  document.getElementById('scatto').addEventListener('change', (e) => scatta(e.target.files[0], disegna));
}

function disegnaAttesa() {
  if (banco) return disegnaSalaBanco();
  const l = Object.entries(posti).map(([k, v]) => `<div>${v.foto ? `<span class="avatar"><img src="${v.foto}" alt=""></span>` : `<span class="avatar" style="background:${COLORI[k % COLORI.length]}">${esc((v.name || '?')[0].toUpperCase())}</span>`}<b>${esc(v.name)}</b></div>`).join('');
  const v = stato?.cfg?.variante === 'vengeance' ? (stato.cfg.brutale ? 'With a Vengeance - Brutal' : 'With a Vengeance') : 'Flip 7';
  app.innerHTML = `
  <div class="ingresso">
    <div class="logo">FLIP 7</div>
    <div class="foglio">
      <label class="selfie">${foto ? `<img src="${foto}" alt="">` : '<span>FATTI<br>UN SELFIE</span>'}<input type="file" accept="image/*" capture="user" id="scatto" hidden></label>
      <h2>Sei dentro, ${esc(nome)}!</h2>
      <div class="piccolo">Stanza ${esc(codice)} - si gioca a ${esc(v)}${stato?.cfg ? ', si vince a ' + stato.cfg.traguardo : ''}.<br>La partita parte ${stato?.banco ? 'dal telefono di chi ha aperto la stanza' : 'dal tabellone'}.</div>
      <div class="presenti">${l}</div>
      <button class="bottone blu" id="lascia">ESCI DALLA STANZA</button>
    </div>
  </div>`;
  document.getElementById('lascia').addEventListener('click', lascia);
  document.getElementById('scatto').addEventListener('change', (e) => scatta(e.target.files[0], disegna));
}

// ---------------------------------------------------------------- avvio
disegnaIngresso();
// chi faceva da banco non rientra da semplice giocatore: gli si offre di riprendere la partita
if (codice && nome && carica('flip7_stanza') === codice && partitaSalvata()?.codice !== codice) entra(true);
