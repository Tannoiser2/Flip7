#!/usr/bin/env python3
"""Ritaglia i fogli dei ritratti (5 espressioni affiancate dello stesso personaggio) in 5 ritratti rotondi.

Uso: python3 tools/ritaglia_ritratti.py <foglio.png> <chiave> [alto lato [dx]]
(alto = y del bordo superiore del ritaglio, lato = lato del quadrato, dx = spostamento orizzontale, in pixel del foglio;
senza questi numeri il ritaglio si regola da solo sulla figura)
Scrive assets/ritratti/<chiave>_<0..4>.webp (tabellone) e web/img/ritratti/<chiave>_<0..4>.webp (telefoni).
Ordine delle espressioni: 0 sereno, 1 allegro, 2 arrabbiato, 3 sconfortato, 4 sorpreso.
"""
import os, sys
import numpy as np
from PIL import Image, ImageDraw

R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')

def ritaglia(foglio, chiave, alto_fisso=None, lato_fisso=None, dx=0):
    im = Image.open(foglio).convert('RGB')
    a = np.asarray(im).astype(int)
    fondo = np.median(np.concatenate([a[:40, :40].reshape(-1, 3), a[:40, -40:].reshape(-1, 3), a[-40:, :40].reshape(-1, 3)]), axis=0)
    maschera = (np.abs(a - fondo).sum(axis=2) > 70)
    # le cinque figure: tratti di colonne "piene" separati da colonne di solo fondo
    piene = maschera.sum(axis=0) > im.height * 0.02
    tratti, inizio = [], None
    for x, p in enumerate(piene):
        if p and inizio is None: inizio = x
        if not p and inizio is not None:
            tratti.append((inizio, x)); inizio = None
    if inizio is not None: tratti.append((inizio, im.width))
    tratti = sorted(sorted(tratti, key=lambda t: t[0] - t[1])[:5])
    if len(tratti) != 5 or min(t[1] - t[0] for t in tratti) < im.width * 0.08:
        # figure che si toccano: cinque colonne uguali
        w = im.width / 5
        tratti = [(int(i * w), int((i + 1) * w)) for i in range(5)]
    os.makedirs(R + '/assets/ritratti', exist_ok=True)
    os.makedirs(R + '/web/img/ritratti', exist_ok=True)
    for i, (x0, x1) in enumerate(tratti):
        righe = np.where(maschera[:, x0:x1].sum(axis=1) > (x1 - x0) * 0.03)[0]
        alto, basso = righe.min(), righe.max()
        lato = int(min((x1 - x0) * 0.86, (basso - alto) * 0.74))
        cx = (x0 + x1) // 2 + dx
        y0 = max(0, int(alto - lato * 0.04))
        if alto_fisso is not None:
            y0, lato = alto_fisso, lato_fisso
            # centra sul viso: baricentro della figura nelle righe della testa
            testa = maschera[y0:y0 + int(lato * 0.5), x0:x1].sum(axis=0).astype(float)
            if testa.sum() > 0:
                cx = x0 + int((testa * np.arange(x1 - x0)).sum() / testa.sum()) + dx
        q = im.crop((cx - lato // 2, y0, cx - lato // 2 + lato, y0 + lato)).resize((512, 512), Image.LANCZOS)
        m = Image.new('L', (512, 512), 0)
        ImageDraw.Draw(m).ellipse((2, 2, 509, 509), fill=255)
        m = m.resize((256, 256), Image.LANCZOS)
        q = q.resize((256, 256), Image.LANCZOS).convert('RGBA'); q.putalpha(m)
        q.save(f'{R}/assets/ritratti/{chiave}_{i}.webp', quality=88)
        q.resize((128, 128), Image.LANCZOS).save(f'{R}/web/img/ritratti/{chiave}_{i}.webp', quality=82)
    print(chiave, 'ok', tratti)

if __name__ == '__main__':
    ritaglia(sys.argv[1], sys.argv[2], *[int(v) for v in sys.argv[3:6]])
