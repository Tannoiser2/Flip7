// Partite automatiche fra IA con il motore JavaScript (quello del telefono che fa da banco):
// node tests/sim_js.mjs   Controlla che le carte siano sempre tutte e che le partite finiscano.
import { Motore, mazzoNuovo, NOMI_IA, CARATTERI } from '../web/js/motore.js';
import { doppione } from '../web/js/regole.js';

let errori = 0;
const conta = {};
const ok = (c, msg) => { if (!c) { errori++; if (errori < 20) console.log('ERRORE:', msg); } };
ok(mazzoNuovo('base').length === 94 && mazzoNuovo('vengeance').length === 108, 'mazzi');

function sballata(l) { return l.some((c, i) => doppione(l.slice(0, i), c)); }

for (const variante of ['base', 'vengeance', 'brutale']) {
  let round = 0, partite = 0;
  for (const n of [2, 3, 5, 8, 10]) {
    for (let i = 0; i < 40; i++) {
      const m = new Motore();
      const gg = [];
      for (let k = 0; k < n; k++) gg.push({ nome: NOMI_IA[k], tipo: 'ia', car: CARATTERI[(k + i) % 10] });
      m.nuovaPartita(gg, { variante: variante === 'brutale' ? 'vengeance' : variante, brutale: variante === 'brutale', traguardo: 200 });
      const totale = mazzoNuovo(m.cfg.variante).length;
      m.ritmo = async (e) => {
        conta[e.t] = (conta[e.t] || 0) + 1;
        let k = m.mazzo.length + m.scarti.length;
        for (const x of m.g) {
          k += x.linea.length + x.mod.length + (x.seconda ? 1 : 0);
          if (x.stato !== 'sballato') ok(!sballata(x.linea) && x.linea.length <= 7, 'linea ' + x.linea);
          ok(x.linea.length < 7 || x.flip7 || x.stato === 'sballato', '7 senza flip7');
        }
        ok(k <= totale, 'carte in più');
        if (e.t === 'fine_round' || e.t === 'round') ok(k === totale, `carte perse a ${e.t}: ${k}/${totale}`);
      };
      await m.gioca();
      ok(m.fase === 'fine' && m.vincitore >= 0 && m.g[m.vincitore].totale >= 200, 'partita non finita');
      ok(m.round < 300, 'troppi round ' + m.round);
      const m2 = new Motore(); m2.carica(JSON.parse(JSON.stringify(m.stato())));
      ok(m2.g.length === n, 'ripresa');
      round += m.round; partite++;
    }
  }
  console.log(variante, 'round medi per partita', (round / partite).toFixed(1));
}
console.log('Eventi:', JSON.stringify(conta));
console.log('ERRORI:', errori);
process.exit(errori ? 1 : 0);
