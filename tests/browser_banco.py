#!/usr/bin/env python3
"""Prova nel browser della partita senza tabellone: un telefono apre la stanza e fa da banco, altri due entrano.
Uso: python3 tests/browser_banco.py [base|vengeance]   (serve build/web; rete di prova "locale")"""
import os, random, sys, threading, http.server, functools
from playwright.sync_api import sync_playwright

R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
FOTO = os.path.join(R, 'build', 'foto'); os.makedirs(FOTO, exist_ok=True)
variante = sys.argv[1] if len(sys.argv) > 1 else 'base'
PORTA = 8791
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORTA), functools.partial(H, directory=os.path.join(R, 'build', 'web')))
threading.Thread(target=srv.serve_forever, daemon=True).start()
B = f'http://127.0.0.1:{PORTA}/'
errori = []; viste = set()
def foto(pag, nome):
    if nome in viste: return
    viste.add(nome); pag.screenshot(path=os.path.join(FOTO, nome + '.png'))
with sync_playwright() as pw:
    br = pw.chromium.launch()
    ctx = br.new_context(viewport={'width': 390, 'height': 760})
    def nuovo(nome, url):
        t = ctx.new_page()
        t.on('console', lambda m: errori.append(nome + ': ' + m.text) if m.type == 'error' else None)
        t.on('pageerror', lambda e: errori.append(nome + ': ' + str(e)))
        t.add_init_script("if (!sessionStorage.getItem('pulito')) { for (const k of ['flip7_stanza','flip7_foto','flip7_nome','flip7_banco','flip7_banco_opz']) localStorage.removeItem(k); sessionStorage.setItem('pulito','1'); }")
        t.goto(B + url); t.fill('#nome', nome); return t
    banco = nuovo('Stefano', 'telefono.html?rete=locale&vel=0.1')
    foto(banco, f'banco_{variante}_ingresso')
    banco.click('#apri'); banco.wait_for_selector('.sala .cod')
    codice = banco.locator('.cod').inner_text().strip(); print('stanza', codice)
    telefoni = [('Stefano', banco)]
    for nome in ['Marta', 'Zio Pino']:
        t = nuovo(nome, f'telefono.html?s={codice}&rete=locale'); t.click('#entra'); t.wait_for_selector('.presenti'); telefoni.append((nome, t))
    banco.wait_for_timeout(600)
    if variante != 'base': banco.click('[data-banco=variante][data-v=vengeance]')
    banco.click('[data-banco=tavolo][data-v="1"]'); banco.wait_for_timeout(300)
    prob = variante != 'base'
    if prob: banco.click('[data-banco=prob][data-v="1"]'); banco.wait_for_timeout(200)
    foto(banco, f'banco_{variante}_sala'); foto(telefoni[1][1], f'banco_{variante}_ospite')
    banco.click('[data-banco=inizia]')
    random.seed(5); passi = 0; finita = False; ricaricato = False
    while passi < 1500 and not finita:
        passi += 1; banco.wait_for_timeout(120)
        if passi == 150 and not ricaricato:
            # il banco ricarica la pagina a metà partita e la riprende
            ricaricato = True
            banco.goto(B + 'telefono.html?rete=locale&vel=0.1'); banco.wait_for_selector('#riprendi'); foto(banco, f'banco_{variante}_riprendi')
            banco.click('#riprendi'); banco.wait_for_selector('.gioco', timeout=15000)
        for nome, t in telefoni:
            try:
                if t.locator('.girata').count(): foto(t, f'banco_{variante}_girata')
                if t.locator('.sovra h2').count():
                    testo = t.locator('.sovra h2').inner_text(timeout=600)
                    if 'VINTO' in testo: finita = True; foto(banco, f'banco_{variante}_fine'); break
                    foto(t, f'banco_{variante}_round')
                    if t.locator('#avanti').count(): t.click('#avanti', timeout=600)
                    continue
                b = t.locator('main [data-r]'); n = b.count()
                if n == 0: continue
                if t.locator('.turno').count():
                    foto(t, f'banco_{variante}_turno')
                    if nome == 'Stefano' and passi > 20 and f'banco_{variante}_scheda' not in viste:
                        t.click('[data-scheda=banco]'); foto(t, f'banco_{variante}_scheda'); t.click('[data-scheda=io]')
                    if bool(t.locator('.rischio').count()) != prob: errori.append('probabilità: atteso ' + str(prob))
                    r = float(t.locator('.rischio b').inner_text(timeout=600).strip('%')) / 100 if prob else (0.5 if t.locator('.mie img').count() >= 4 else 0)
                    if t.locator('[data-r=sto]').count() and r > 0.28: t.click('[data-r=sto]', timeout=600)
                    else: t.click('[data-r=pesca]', timeout=600)
                    if passi > 20: foto(t, f'banco_{variante}_tavolo')
                else:
                    b.nth(random.randrange(n)).click(timeout=600)
            except Exception: pass
    # uscita: un ospite esce dalla stanza, poi il banco la chiude e l'altro ospite torna all'ingresso
    ospite = telefoni[1][1]; ultimo = telefoni[2][1]
    banco.click('[data-banco=sala]'); ospite.wait_for_selector('#lascia', timeout=8000)
    ospite.click('#lascia'); ospite.wait_for_selector('#apri')
    uscita = 's=' not in ospite.url
    banco.wait_for_selector('.sala'); banco.click('[data-lascia]'); banco.wait_for_selector('#apri')
    ultimo.wait_for_selector('#apri', timeout=8000); chiusa = 'chiusa' in ultimo.locator('.errore').inner_text()
    # e chi apre una stanza nuova partendo da un indirizzo con un codice vecchio entra in quella nuova
    banco.goto(B + f'telefono.html?s={codice}&rete=locale'); banco.fill('#nome', 'Stefano'); banco.click('#apri'); banco.wait_for_selector('.sala .cod')
    nuova = banco.locator('.cod').inner_text().strip()
    print('uscita ospite', uscita, '| stanza chiusa', chiusa, '| stanza nuova', nuova, nuova != codice)
    if not (uscita and chiusa and nuova != codice): errori.append('uscita o riapertura non riuscita')
    print('passi', passi, 'finita', finita, 'ricaricato', ricaricato)
    br.close()
for e in errori[:15]: print('ERRORE', e)
sys.exit(1 if errori or not finita else 0)
