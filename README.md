# Flip 7 (con With a Vengeance)

Versione digitale del gioco di carte *Flip 7* e della sua variante *Flip 7 With a Vengeance*, pensata per la serata
in compagnia:

- **il tabellone** (TV, iPad o computer; fatto con Godot) mostra tutti i giocatori con la loro **foto**, le carte che
  hanno davanti, i punti del round e il totale;
- **ogni giocatore** inquadra il **QR code** con il telefono (pagina HTML leggera, niente da installare), scrive il
  nome, si fa un **selfie** ed è al tavolo: pesca toccando il mazzo, si ferma, sceglie i bersagli delle azioni;
- il telefono può avere anche la scheda **Probabilità** (si accende dalla sala d'attesa): rischio di sballare alla prossima carta, punti medi se si pesca,
  consiglio e conto dei numeri rimasti nel mazzo;
- i posti non occupati li gioca l'**IA**: dieci personaggi, ognuno con il suo carattere (da Zia Cautela, che incassa
  presto, a Capitan Rischio, che non si ferma quasi mai); contano le carte anche loro. `tests/stili.gd` misura come giocano;
- chi è lontano entra con lo stesso indirizzo e codice: sul telefono c'è la scheda **Tavolo** con le carte di tutti.

Si gioca qui: **https://tannoiser2.github.io/Flip7/** (sul tabellone: *Apri il tavolo*).
I telefoni aprono `telefono.html` dal QR code, oppure scrivono il codice di 4 lettere.

## Senza tabellone: solo telefoni

Se non c'è una TV, un telefono può fare da **banco**: nella pagina dei telefoni si scrive il nome e si tocca
**Apri una stanza**. Compaiono il codice e il QR da far inquadrare agli altri, le scelte (gioco, traguardo, posti: i vuoti
vanno all'IA) e **Inizia la partita**. La partita gira sul telefono che ha aperto la stanza (`web/js/motore.js`, lo stesso
motore del tabellone riscritto in JavaScript, e `web/js/banco.js`): quel telefono deve restare con la pagina aperta. Se si
ricarica o si chiude, riaprendo la pagina compare **Riprendi la partita**. Tutti vedono la carta appena girata comparire
grande sul proprio telefono e seguono il resto dalla scheda *Tavolo*; chi fa da banco ha in più la scheda *Banco* (codice
per chi arriva dopo, *Decide l'IA*, *Chiudi la partita*).

## La sala d'attesa

- **Gioco**: Flip 7, With a Vengeance, oppure Vengeance in *Brutal mode*.
- **Si vince a** 100, 200 (regolamento) o 300 punti. **Velocità** delle animazioni: lenta, normale, veloce.
- **Posti al tavolo** (da 2 a 10): quelli non presi da un telefono o da un giocatore *su questo schermo* vanno all'IA.
- **Su questo schermo**: giocatori che usano direttamente il tabellone (si tocca il mazzo per pescare, il pulsante
  nel proprio riquadro per fermarsi, i giocatori e le carte per le azioni). Serve per giocare da soli contro l'IA o in compagnia
  senza telefoni.
- **Probabilità**: *nascoste* (di partenza) o *sui telefoni*. Se sono nascoste i telefoni non mostrano né la scheda
  Probabilità né il rischio di sballare, e il conto delle carte rimaste non viene nemmeno inviato.
- La **X** accanto a un giocatore lo toglie dal tavolo.

Un telefono che entra a partita iniziata prende il posto di un giocatore IA (con i suoi punti); se un telefono lascia
il tavolo, al suo posto torna l'IA. Se qualcuno si è addormentato, **Decide l'IA** in basso a destra sceglie per lui.

## Le regole, in breve

Nel mazzo ci sono dodici 12, undici 11... fino a un 1 e uno 0. Al proprio turno si **pesca** o ci **si ferma**. Chi gira
un numero che ha già **sballa** e nel round fa zero. Chi arriva a **7 numeri diversi** fa *Flip 7*: il round finisce
subito e prende 15 punti in più. A fine round si sommano i numeri, si applica il x2 e poi i +2...+10. Vince chi ha più
punti quando qualcuno arriva al traguardo (in caso di parità in testa si gioca un altro round).

| Carta | Effetto |
|---|---|
| Congela (Freeze) | chi la riceve incassa i punti ed esce dal round |
| Gira Tre (Flip Three) | chi la riceve gira tre carte; Congela e Gira Tre usciti nel frattempo si risolvono dopo |
| Seconda Occasione | se arriva un doppione si scartano lei e il doppione; la seconda si regala a un altro |

**With a Vengeance** (108 carte, numeri fino al 13, modificatori negativi che si danno a chi si vuole):

| Carta | Effetto |
|---|---|
| Lo Zero | il round vale zero, a meno di fare Flip 7; chi ce l'ha deve continuare a pescare |
| 7 Sfortunato | si scartano tutte le altre carte e si tiene solo il 7 |
| 13 Fortunato | si può avere un secondo 13 senza sballare |
| Ancora Una (Just One More) | chi la riceve prende una carta e poi è fermo |
| Scambia, Ruba, Scarta | due carte scoperte cambiano padrone, una si ruba, una si butta |
| Gira Quattro | come Gira Tre con quattro carte; azioni e modificatori si risolvono dopo |
| -2 ... -10, diviso 2 | prima si divide (per difetto), poi si sottrae; mai sotto zero |

*Brutal mode*: il round può andare sotto zero, i modificatori si possono dare anche a chi ha sballato, chi fa Flip 7
sceglie fra +15 a sé e -15 a un altro.

**Scelte fatte dove il regolamento non lo dice** (in `scripts/motore.gd` e `scripts/regole.gd`):
- in Vengeance, chi riceve con Ruba o Scambia un numero che ha già **sballa**, come se lo avesse girato;
- il 7 Sfortunato fa scartare le altre carte anche quando arriva con Ruba o Scambia;
- le carte dei giocatori che hanno sballato sono coperte: non si possono rubare, scambiare o scartare;
- ci si può fermare solo con almeno una carta davanti.

## Come è fatto

- `scripts/regole.gd` le carte e i conti; `scripts/motore.gd` la partita; `scripts/ia.gd` i giocatori IA;
  `scripts/main.gd` il tabellone (disegnato a mano, senza barre di scorrimento); `scripts/rete.gd` il ponte con la pagina.
- `web/` la pagina dei telefoni (`telefono.html`, `js/telefono.js`, `js/regole.js` con le probabilità) e il ponte
  `js/ponte.js` fra Godot e Firebase.
- Online: progetto Firebase della ludoteca, radice `flip7` con la **regola comune** (niente regole da aggiungere):
  `flip7/rooms/<CODICE>` con `game` (lo stato pubblico, scritto solo dal tabellone), `seats/<n>` (`uid`, `name`, `foto`:
  il selfie rimpicciolito a 160 pixel) e `acts` (le scelte dei telefoni). La partita in corso è salvata in
  `flip7/salvataggi/<uid>`: se il tabellone si ricarica, nella sala d'attesa compare **Riprendi la partita**.
- I ritratti delle IA (cinque espressioni per personaggio: sereno, allegro, arrabbiato, sconfortato, sorpreso) sono
  generati con Kling AI come fogli da cinque facce (`materiale/ritratti`, con i prompt) e ritagliati con
  `tools/ritaglia_ritratti.py`; la faccia cambia secondo quello che succede al giocatore.
- Le carte sono quelle del modulo di Tabletop Simulator, ritagliate in `assets/carte` e `web/img/carte`.

## Prove

```
godot --headless --path . -s tests/sim.gd          # 900 partite fra IA, con i controlli sulle regole
node tests/sim_js.mjs                              # lo stesso con il motore JavaScript (telefono che fa da banco)
python3 tools/controlla_glifi.py                   # nessun carattere mancante nei font
tools/costruisci_web.sh godot                      # versione web in build/web
python3 tests/browser.py base                      # tabellone + 3 telefoni nel browser (anche: vengeance, brutal)
python3 tests/browser_banco.py base                # tre telefoni senza tabellone, con ricarica e ripresa del banco
```

La pubblicazione su GitHub Pages parte a mano (Actions → Pubblica → Run workflow) o con un commit che contiene
`[pubblica]`.
