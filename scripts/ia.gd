class_name IA
extends RefCounted
## I giocatori IA: contano le carte rimaste nel mazzo e pesano rischio e guadagno.
## La stessa logica serve per "Decidi tu" quando un umano non risponde.

const STILI := {"prudente": 1.05, "normale": 0.98, "temerario": 0.9}

static func _mazzo(m: Motore) -> Array:
	return m.mazzo if not m.mazzo.is_empty() else m.scarti

## Probabilità che la prossima carta faccia sballare il giocatore p
static func rischio(m: Motore, p: int) -> float:
	var mz := _mazzo(m)
	if mz.is_empty() or m.g[p].seconda:
		return 0.0
	var k := 0
	for c in mz:
		if Regole.tipo(c) == Regole.NUMERO and c != "sfortunato7" and Regole.doppione(m.g[p].linea, c):
			k += 1
	return float(k) / mz.size()

static func _copia(x: Dictionary) -> Dictionary:
	return {"linea": x.linea.duplicate(), "mod": x.mod.duplicate(), "seconda": x.seconda, "stato": x.stato, "flip7": x.flip7}

static func _punti(m: Motore, x: Dictionary) -> int:
	return Regole.punteggio(x, m.cfg.variante, m.cfg.brutale)

## Punti medi dopo aver pescato una carta
static func atteso(m: Motore, p: int) -> float:
	var mz := _mazzo(m)
	if mz.is_empty():
		return 0.0
	var ora := _punti(m, m.g[p])
	var tot := 0.0
	for c in mz:
		var x := _copia(m.g[p])
		match Regole.tipo(c):
			Regole.NUMERO:
				var es := Regole.arrivo(x, c)
				if es.sballa:
					x.stato = "sballato"
				x.flip7 = es.flip7
				tot += _punti(m, x)
			Regole.MODIFICATORE:
				if m.veng():
					tot += ora
				else:
					x.mod.append(c)
					tot += _punti(m, x)
			_:
				tot += ora + (2.0 if c == "seconda" else 0.0)
	return tot / mz.size()

static func decidi(m: Motore, p: int, tipo: String, dati: Dictionary) -> Variant:
	match tipo:
		"turno":
			return _turno(m, p, dati)
		"bersaglio":
			return _bersaglio(m, p, dati)
		"carta":
			return _carta(m, p, dati)
	return null

static func _turno(m: Motore, p: int, dati: Dictionary) -> String:
	if not dati.scelte.has("sto"):
		return "pesca"
	if _mazzo(m).is_empty():
		return "sto"
	var me: Dictionary = m.g[p]
	var ora := m.punti_round(p)
	if me.seconda:
		return "pesca"
	var traguardo := int(m.cfg.traguardo)
	# quanto arriva il migliore degli altri se il round finisse adesso
	var altri := -99999
	for q in m.g.size():
		if q != p:
			altri = maxi(altri, int(m.g[q].totale) + (m.punti_round(q) if m.g[q].stato != "sballato" else 0))
	var mio: int = int(me.totale) + ora
	if altri >= traguardo and mio <= altri:
		return "pesca"
	if mio >= traguardo and mio > altri and not m.veng():
		return "sto"
	var car: Dictionary = me.get("car", {})
	var soglia: float = float(car.get("soglia", STILI.get(me.get("stile", "normale"), 0.98)))
	var r := rischio(m, p)
	# chi insegue il Flip 7 ci prova quando gli mancano una o due carte
	if bool(car.get("sette", false)) and me.linea.size() >= 5 and r < 0.6:
		return "pesca"
	# oltre il proprio tetto di rischio ci si ferma comunque (se si ha qualcosa da incassare)
	if r > float(car.get("tetto", 1.0)) and ora > 0:
		return "sto"
	if atteso(m, p) > ora * soglia + 0.01:
		return "pesca"
	return "sto"

static func _bersaglio(m: Motore, p: int, dati: Dictionary) -> int:
	var posti: Array = dati.posti
	var carta: String = dati.carta
	var avversari: Array = posti.filter(func(q): return q != p)
	if avversari.is_empty():
		return p
	var meglio := p if posti.has(p) else int(avversari[0])
	var val := -1e9
	for q in posti:
		var u := _utile_bersaglio(m, p, q, carta)
		if u > val:
			val = u
			meglio = q
	return meglio

static func _utile_bersaglio(m: Motore, p: int, q: int, carta: String) -> float:
	var x: Dictionary = m.g[q]
	var punti := float(m.punti_round(q)) if x.stato != "sballato" else 0.0
	var car: Dictionary = m.g[p].get("car", {})
	# chi è avanti è il bersaglio migliore: quanto conta dipende dalla cattiveria del personaggio
	var forza := float(x.totale) / maxf(50.0, float(m.cfg.traguardo)) * float(car.get("cattiveria", 1.0))
	var capriccio := m.rng.randf() * float(car.get("caos", 0.0))
	return _utile_netto(m, p, q, carta, x, punti, forza, r_di(m, q), q == p) + capriccio

static func r_di(m: Motore, q: int) -> float:
	return rischio(m, q)

static func _utile_netto(m: Motore, p: int, q: int, carta: String, x: Dictionary, punti: float, forza: float, r: float, mio: bool) -> float:
	match carta:
		"freeze":
			if mio:
				return (punti - 18.0) * (0.5 + r * 2.0) if punti >= 18.0 else -30.0 + punti
			return 20.0 - punti + 15.0 * forza
		"flip3", "flip4":
			var n := 3 if carta == "flip3" else 4
			var sballo := 1.0 - pow(1.0 - r, n)
			if mio:
				return (1.0 - sballo) * 14.0 - sballo * (punti + 6.0)
			return sballo * (punti + 8.0 + 10.0 * forza) - (1.0 - sballo) * 9.0
		"ancora1":
			if mio:
				return (1.0 - r) * 5.0 - r * (punti + 4.0) - (6.0 if x.stato == "attivo" and punti < 15.0 else 0.0)
			return r * (punti + 6.0 + 10.0 * forza) - (1.0 - r) * 5.0 + (5.0 if x.stato == "attivo" and punti < 12.0 else 0.0)
		"seconda":
			return -float(x.totale)
		"flip7":
			# Brutal: +15 a me oppure -15 a un altro
			if mio:
				return 15.0
			return 16.0 if int(x.totale) + int(punti) > int(m.g[p].totale) + m.punti_round(p) else 8.0 * forza
	# modificatori di Vengeance (negativi): a chi fanno più male
	if Regole.tipo(carta) == Regole.MODIFICATORE:
		var y := _copia(x)
		y.mod.append(carta)
		var perdita := float(_punti(m, x) - _punti(m, y))
		if mio:
			return -perdita - 0.5
		return perdita * (0.6 + forza) + (2.0 if x.stato == "fermo" else 0.0)
	return 0.0

## Ruba, Scarta, Scambia: prova ogni scelta su una copia e tiene la migliore
static func _carta(m: Motore, p: int, dati: Dictionary) -> int:
	var scelte: Array = dati.scelte
	var meglio := 0
	var val := -1e9
	for i in scelte.size():
		var s: Dictionary = scelte[i]
		var u := 0.0
		match dati.motivo:
			"steal":
				u = _delta(m, p, [[s.p, s.c, p]])
			"scarta":
				u = _delta(m, p, [[s.p, s.c, -1]])
			"swap1":
				u = -1e9
				for b in m.scoperte(s.p):
					u = maxf(u, _delta(m, p, [[s.p, s.c, b.p], [b.p, b.c, s.p]]))
			"swap2":
				var a: Dictionary = dati.prima
				u = _delta(m, p, [[a.p, a.c, s.p], [s.p, s.c, a.p]])
		if u > val:
			val = u
			meglio = i
	return meglio

## Vantaggio per p di una serie di spostamenti [da, carta, a] (a = -1: scartata)
static func _delta(m: Motore, p: int, mosse: Array) -> float:
	var copie := {}
	for mo in mosse:
		for q in [mo[0], mo[2]]:
			if q >= 0 and not copie.has(q):
				copie[q] = _copia(m.g[q])
	for mo in mosse:
		var x: Dictionary = copie[mo[0]]
		if x.linea.has(mo[1]):
			x.linea.erase(mo[1])
		else:
			x.mod.erase(mo[1])
	for mo in mosse:
		if mo[2] < 0:
			continue
		var y: Dictionary = copie[mo[2]]
		if Regole.tipo(mo[1]) == Regole.MODIFICATORE:
			y.mod.append(mo[1])
		else:
			var es := Regole.arrivo(y, mo[1])
			if es.sballa:
				y.stato = "sballato"
			if es.flip7:
				y.flip7 = true
	var u := 0.0
	for q in copie:
		var prima := float(_punti(m, m.g[q]))
		var dopo := float(_punti(m, copie[q]))
		if q == p:
			u += dopo - prima
		else:
			var forza := float(m.g[q].totale) / maxf(50.0, float(m.cfg.traguardo))
			u -= (dopo - prima) * (0.6 + forza)
	return u
