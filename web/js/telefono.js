// Il telefono del giocatore: si entra con il QR code, ci si fa un selfie, si pesca o ci si ferma,
// si scelgono i bersagli delle azioni e si guarda il tavolo. In più: il calcolo delle probabilità.
import { creaRete, RADICE } from './rete.js';
import { suona, sbloccaAudio } from './suoni.js';
import { nome as nomeCarta, SPIEGA, tipo, probabilita } from './regole.js';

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
      <div class="errore">${esc(errore)}</div>
    </div>
  </div>`;
  document.getElementById('scatto').addEventListener('change', (e) => scatta(e.target.files[0], disegnaIngresso));
  document.getElementById('nome').addEventListener('input', (e) => { nome = e.target.value; });
  document.getElementById('codice').addEventListener('input', (e) => { codice = e.target.value.toUpperCase(); });
  document.getElementById('entra').addEventListener('click', entra);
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

async function entra() {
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
    else if (visto) { esci('Sei stato tolto dal tavolo.'); return; }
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

function esci(msg) {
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
  let corpo = '';
  if (scheda === 'tavolo' || !g) corpo = vistaTavolo(me);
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
      <button data-scheda="prob" class="${scheda === 'prob' ? 'su' : ''}">PROBABILITA'</button>
    </nav>
    ${sovra(me)}
  </div>`;
  // si ridisegna solo se cambia qualcosa: un tocco a metà non va perso
  if (html === ultimoHtml && app.firstElementChild?.classList.contains('gioco')) return;
  ultimoHtml = html;
  app.innerHTML = html;
  app.querySelectorAll('[data-scheda]').forEach((b) => b.addEventListener('click', () => { scheda = b.dataset.scheda; disegna(); }));
  app.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', () => rispondi(b.dataset.tipo === 's' ? b.dataset.r : Number(b.dataset.r))));
  app.querySelector('#avanti')?.addEventListener('click', avanti);
}

function vistaIo(g, me, a, mio) {
  const carte = carteDi(g);
  const n = carte.length;
  const cls = n <= 2 ? 'c2' : n <= 4 ? 'c4' : n <= 6 ? 'c6' : n <= 8 ? 'c8' : 'c12';
  const compatta = mio && a.tipo !== 'turno' ? 'compatta' : '';
  let h = `<div class="mie ${cls} ${g.st} ${compatta}">${n ? carte.map((c) => img(c)).join('') : '<div class="vuoto">Non hai ancora carte</div>'}</div>`;
  if (!mio) {
    const chi = a ? stato.g[a.p] : null;
    h += `<div class="aspetta">${a && a.p === me ? 'Scelta inviata...' : chi ? `Tocca a <b>${esc(chi.n)}</b>` : 'Guarda il tabellone'}</div>`;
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
    <button class="rischio ${livello}" data-scheda="prob">Rischio di sballare: <b>${pct(pr.sballo)}</b></button>`;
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
    <div class="mazzetto">Round ${stato.round} - nel mazzo ${stato.nm} carte - scarti ${stato.ns}</div></div>`;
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
    return `<div class="sovra"><div class="foglio"><h2>${stato.vinc === me ? 'HAI VINTO!' : 'HA VINTO ' + esc((v?.n || '').toUpperCase())}</h2>${classifica(me)}<p>La rivincita si decide sul tabellone.</p></div></div>`;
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

function disegnaAttesa() {
  const l = Object.entries(posti).map(([k, v]) => `<div>${v.foto ? `<span class="avatar"><img src="${v.foto}" alt=""></span>` : `<span class="avatar" style="background:${COLORI[k % COLORI.length]}">${esc((v.name || '?')[0].toUpperCase())}</span>`}<b>${esc(v.name)}</b></div>`).join('');
  const v = stato?.cfg?.variante === 'vengeance' ? (stato.cfg.brutale ? 'With a Vengeance - Brutal' : 'With a Vengeance') : 'Flip 7';
  app.innerHTML = `
  <div class="ingresso">
    <div class="logo">FLIP 7</div>
    <div class="foglio">
      <label class="selfie">${foto ? `<img src="${foto}" alt="">` : '<span>FATTI<br>UN SELFIE</span>'}<input type="file" accept="image/*" capture="user" id="scatto" hidden></label>
      <h2>Sei dentro, ${esc(nome)}!</h2>
      <div class="piccolo">Stanza ${esc(codice)} - si gioca a ${esc(v)}${stato?.cfg ? ', si vince a ' + stato.cfg.traguardo : ''}.<br>La partita parte dal tabellone.</div>
      <div class="presenti">${l}</div>
    </div>
  </div>`;
  document.getElementById('scatto').addEventListener('change', (e) => scatta(e.target.files[0], disegna));
}

// ---------------------------------------------------------------- avvio
disegnaIngresso();
if (codice && nome && carica('flip7_stanza') === codice) entra();
