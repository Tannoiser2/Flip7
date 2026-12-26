#!/usr/bin/env python3
"""Prova completa nel browser: tabellone (Godot web) + telefoni nella stessa finestra del browser
(rete di prova "locale", senza Firebase). Uso: python3 tests/browser.py [vengeance]
Serve build/web (tools/costruisci_web.sh). Salva le schermate in build/foto/."""
import io, os, random, sys, threading, http.server, functools
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
FOTO = os.path.join(R, 'build', 'foto')
os.makedirs(FOTO, exist_ok=True)
variante = sys.argv[1] if len(sys.argv) > 1 else 'base'
tv_dim = (int(sys.argv[2]), int(sys.argv[3])) if len(sys.argv) > 3 else (1920, 1080)
PORTA = 8765 + (1 if variante != 'base' else 0)

class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORTA), functools.partial(H, directory=os.path.join(R, 'build', 'web')))
threading.Thread(target=srv.serve_forever, daemon=True).start()
B = f'http://127.0.0.1:{PORTA}/'

def selfie(colore, nome):
    im = Image.new('RGB', (480, 640), colore)
    d = ImageDraw.Draw(im)
    d.ellipse((140, 180, 340, 420), fill=(250, 215, 180)); d.ellipse((190, 260, 215, 285), fill=0); d.ellipse((265, 260, 290, 285), fill=0)
    d.arc((200, 300, 280, 370), 20, 160, fill=(150, 30, 30), width=8)
    p = os.path.join(FOTO, f'_selfie_{nome}.jpg'); im.save(p, quality=85); return p

errori = []
with sync_playwright() as pw:
    br = pw.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    ctx = br.new_context(viewport={'width': tv_dim[0], 'height': tv_dim[1]})
    tv = ctx.new_page()
    tv.on('console', lambda m: errori.append('TV: ' + m.text) if m.type == 'error' else None)
    tv.on('pageerror', lambda e: errori.append('TV: ' + str(e)))
    tv.goto(B + 'index.html?auto&rete=locale&vel=0.12')
    tv.wait_for_function('window.FR && window.FR.codice() !== ""', timeout=120000)
    codice = tv.evaluate('window.FR.codice()')
    print('stanza', codice)
    telefoni = []
    for nome, col in [('Stefano', (60, 120, 200)), ('Marta', (200, 80, 120)), ('Zio Pino', (80, 160, 90))]:
        t = ctx.new_page(); t.set_viewport_size({'width': 390, 'height': 760})
        t.on('console', lambda m, n=nome: errori.append(n + ': ' + m.text) if m.type == 'error' else None)
        t.on('pageerror', lambda e, n=nome: errori.append(n + ': ' + str(e)))
        t.add_init_script("localStorage.removeItem('flip7_stanza'); localStorage.removeItem('flip7_foto'); localStorage.removeItem('flip7_nome')")
        t.goto(B + f'telefono.html?s={codice}&rete=locale')
        t.fill('#nome', nome)
        t.set_input_files('#scatto', selfie(col, nome))
        t.wait_for_selector('.selfie img')
        if nome == 'Stefano': t.screenshot(path=os.path.join(FOTO, f'tel_{variante}_ingresso.png'))
        t.click('#entra')
        t.wait_for_selector('.presenti')
        telefoni.append((nome, t))
    tv.wait_for_timeout(1500)
    telefoni[0][1].screenshot(path=os.path.join(FOTO, f'tel_{variante}_attesa.png'))
    W, Hh = tv_dim
    def tocca(x, y): tv.mouse.click(x, y)
    # opzioni: 6 posti (i vuoti all'IA) e la variante; i pulsanti si trovano con le stesse formule di main.gd
    mg = 40; alto = Hh - 200 - mg; lq = min(W * 0.30, alto - 190); x0 = mg + lq + 30; wd = W - x0 - mg
    y_opz = Hh - mg - 96 - 4 * 76 - 16; et = 250; bw = (wd - et - 20) / 3; meta = (wd - et - 30) / 2
    if variante != 'base':
        tocca(x0 + et + (bw + 10) * (2 if variante == 'brutal' else 1) + bw / 2, y_opz + 32)
    for _ in range(3): tocca(x0 + et + meta - 32, y_opz + 152 + 32); tv.wait_for_timeout(120)
    prob = variante != 'base'   # nel base le probabilità restano nascoste, negli altri si accendono
    if prob: tocca(x0 + et + meta + 30 + meta / 2, y_opz + 228 + 32)
    tv.wait_for_timeout(600)
    tv.screenshot(path=os.path.join(FOTO, f'tv_{variante}_sala.png'))
    tocca(x0 + wd / 2, Hh - mg - 48)
    viste = set()
    def foto(pag, nome):
        if nome in viste: return
        viste.add(nome); pag.screenshot(path=os.path.join(FOTO, nome + '.png'))
    random.seed(3)
    passi = 0; finita = False
    while passi < 900 and not finita:
        passi += 1
        tv.wait_for_timeout(180)
        if passi in (40, 120): tv.screenshot(path=os.path.join(FOTO, f'tv_{variante}_gioco{passi}.png'))
        for nome, t in telefoni:
            if t.locator('.sovra h2').count():
                try: testo = t.locator('.sovra h2').inner_text(timeout=800)
                except Exception: continue
                if 'VINTO' in testo:
                    finita = True; foto(t, f'tel_{variante}_fine'); break
                foto(t, f'tel_{variante}_round'); foto(tv, f'tv_{variante}_round')
                try:
                    if t.locator('#avanti').count(): t.click('#avanti', timeout=800)
                except Exception: pass
                continue
            b = t.locator('main [data-r]')
            n = b.count()
            if n == 0: continue
            if t.locator('.turno').count():
                foto(t, f'tel_{variante}_turno')
                if bool(t.locator('[data-scheda=prob]').count()) != prob: errori.append('probabilità: atteso ' + str(prob))
                if passi > 30 and prob:
                    t.click('[data-scheda=prob]'); foto(t, f'tel_{variante}_prob')
                    t.click('[data-scheda=tavolo]'); foto(t, f'tel_{variante}_tavolo'); t.click('[data-scheda=io]')
                    foto(tv, f'tv_{variante}_turno')
                r = float(t.locator('.rischio b').inner_text().strip('%')) / 100 if prob else (0.5 if t.locator('.mie img').count() >= 4 else 0)
                sto = t.locator('[data-r=sto]')
                try:
                    if sto.count() and r > 0.28: sto.click(timeout=800)
                    else: t.click('[data-r=pesca]', timeout=800)
                except Exception: pass
            else:
                foto(t, f'tel_{variante}_scelta_' + ('carta' if t.locator('.scelta.carte').count() else 'bersaglio'))
                try: b.nth(random.randrange(n)).click(timeout=800)
                except Exception: pass
    tv.wait_for_timeout(800)
    tv.screenshot(path=os.path.join(FOTO, f'tv_{variante}_fine.png'))
    for i, (nome, t) in enumerate(telefoni):
        if i < 2: t.screenshot(path=os.path.join(FOTO, f'tel_{variante}_fine{i}.png'))
    print('passi', passi, 'finita', finita)
    br.close()
for e in errori[:20]: print('ERRORE', e)
sys.exit(1 if errori or not finita else 0)
