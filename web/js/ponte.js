// Ponte tra il tabellone (Godot, versione web) e il resto: stanza su Firebase, telefoni, suoni, QR code.
// Godot lo usa con JavaScriptBridge.get_interface("FR"). Tutto passa come testo JSON.
// Stanza (regola comune della ludoteca): flip7/rooms/<CODICE> con host, created, status, game (lo stato
// pubblico, scritto solo dal tabellone), seats/<n> (uid, name, foto: il selfie) e acts/<chiave> (le scelte
// dei telefoni: s = posto, k = tipo, v = JSON). La partita in corso si salva in flip7/salvataggi/<uid>.
import { creaRete, nuovoCodice, RADICE, SALVATAGGI } from './rete.js';
import { suona } from './suoni.js';

const coda = [];
const q = new URLSearchParams(location.search);
let rete = null;
let codice = '';
let stacca = [];
let salvato = '';

function base() {
  return location.href.split('?')[0].split('#')[0].replace(/index\.html$/, '');
}
let avvio = null;
// una sola inizializzazione, anche se la chiedono in due nello stesso momento
function pronta() {
  if (!avvio) { const r = creaRete(); avvio = r.init().then(() => { rete = r; return r; }); }
  return avvio;
}

window.FR = {
  codice() { return codice; },
  parametri() { return JSON.stringify(Object.fromEntries(q)); },
  preleva() {
    if (!coda.length) return '[]';
    const s = JSON.stringify(coda);
    coda.length = 0;
    return s;
  },
  // apre la stanza; riprendi = codice di una stanza già nostra (partita interrotta)
  async avvia(riprendi) {
    try {
      await pronta();
      for (const f of stacca) { try { f(); } catch (e) { /* ok */ } }
      stacca = [];
      let c = '';
      if (riprendi) {
        const h = await rete.get(`${RADICE}/${riprendi}/host`);
        if (h === rete.uid) c = riprendi;
      }
      if (!c) {
        for (let i = 0; i < 30 && !c; i++) {
          const k = nuovoCodice();
          const h = await rete.get(`${RADICE}/${k}/host`);
          if (!h) c = k;
        }
        await rete.set(`${RADICE}/${c}/host`, rete.uid);
        await rete.set(`${RADICE}/${c}/created`, Date.now());
        await rete.set(`${RADICE}/${c}/status`, 'attesa');
      }
      codice = c;
      const url = base() + 'telefono.html?s=' + c + (q.get('rete') === 'locale' ? '&rete=locale' : '');
      coda.push({ e: 'stanza', codice: c, url });
      const posto = (k, v) => coda.push({ e: 'posto', i: Number(k), uid: v?.uid || '', nome: v?.name || '', foto: v?.foto || '' });
      stacca.push(rete.onFigli(`${RADICE}/${c}/seats`, {
        aggiunto: posto, cambiato: posto,
        tolto: (k) => coda.push({ e: 'via', i: Number(k) }),
      }));
      stacca.push(rete.onFigli(`${RADICE}/${c}/acts`, {
        aggiunto: (k, v) => { if (v && v.k) coda.push({ e: 'azione', s: Number(v.s), k: v.k, v: v.v || '' }); },
      }));
    } catch (e) {
      console.error(e);
      coda.push({ e: 'errore', msg: String(e?.message || e) });
    }
  },
  stato(j) { if (rete && codice) rete.set(`${RADICE}/${codice}/game`, j).catch((e) => console.warn(e)); },
  fase(s) { if (rete && codice) rete.set(`${RADICE}/${codice}/status`, s).catch((e) => console.warn(e)); },
  caccia(i) { if (rete && codice) rete.remove(`${RADICE}/${codice}/seats/${i}`).catch((e) => console.warn(e)); },
  // salvataggio della partita (su Firebase e, come copia, nel browser)
  salvaPartita(j) {
    try { if (j) localStorage.setItem('flip7_partita', j); else localStorage.removeItem('flip7_partita'); } catch (e) { /* ok */ }
    if (!rete) return;
    const p = `${SALVATAGGI}/${rete.uid}`;
    (j ? rete.set(p, { stato: j }) : rete.remove(p)).catch((e) => console.warn(e));
  },
  // cerca una partita interrotta: risponde con l'evento {e:'salvata', stato}
  async cercaPartita() {
    let j = '';
    try {
      await pronta();
      const v = await rete.get(`${SALVATAGGI}/${rete.uid}`);
      j = v?.stato || '';
    } catch (e) { console.warn(e); }
    if (!j) { try { j = localStorage.getItem('flip7_partita') || ''; } catch (e) { /* ok */ } }
    salvato = j;
    coda.push({ e: 'salvata', stato: j });
  },
  suono(n) { suona(n); },
  schermoIntero() {
    const d = document.documentElement;
    try {
      if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else (d.requestFullscreen || d.webkitRequestFullscreen).call(d);
    } catch (e) { /* ok */ }
  },
  qr(testo) {
    /* global qrcode */
    try {
      const qq = qrcode(0, 'M');
      qq.addData(testo);
      qq.make();
      const n = qq.getModuleCount();
      let s = '';
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) s += qq.isDark(y, x) ? '1' : '0';
      return s;
    } catch (e) { return ''; }
  },
  salva(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { /* ok */ } },
  carica(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } },
};
