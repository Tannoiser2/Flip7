class_name Motore
extends RefCounted
## Il motore di Flip 7 (base e With a Vengeance): mazzo, round, azioni, punteggi.
## Va avanti da solo (coroutine) e si ferma quando serve una decisione di un giocatore umano
## (segnale `richiesta`, risposta con `rispondi`). I giocatori IA decidono subito con la classe IA.

signal evento(e: Dictionary)      ## qualcosa è successo (per la TV: animazioni, diario)
signal richiesta(a: Dictionary)   ## serve una decisione: {id, p, tipo, dati}
signal risposta(id: int, v: Variant)
signal salvataggio()              ## punto sicuro da cui si può riprendere la partita

var cfg := {"variante": "base", "brutale": false, "traguardo": 200}
var g: Array = []                 ## i giocatori
var mazzo: Array = []
var scarti: Array = []
var mazziere := 0
var round_n := 0
var fase := "nuovo"               ## nuovo, giro, turni, fine
var cursore := 0
var finito_round := false
var vincitore := -1
var attesa := {}
var diario: Array = []
var rng := RandomNumberGenerator.new()
var ritmo: Callable               ## facoltativo: func(e) da attendere dopo ogni evento (animazioni)
var _id := randi() % 900000 * 1000
var fermato := false              ## partita abbandonata: il motore non va più avanti
signal _mai

func veng() -> bool:
	return cfg.variante == "vengeance"

# ---------------------------------------------------------------- preparazione
func nuova_partita(giocatori: Array, config: Dictionary) -> void:
	cfg = {"variante": config.get("variante", "base"), "brutale": bool(config.get("brutale", false)) and config.get("variante", "base") == "vengeance",
		"traguardo": int(config.get("traguardo", 200))}
	g = []
	for x in giocatori:
		g.append({"nome": x.get("nome", "?"), "tipo": x.get("tipo", "ia"), "uid": x.get("uid", ""), "stile": x.get("stile", "normale"), "car": x.get("car", {}), "ritratto": x.get("ritratto", ""),
			"locale": bool(x.get("locale", false)), "totale": 0, "ultimo": 0, "linea": [], "mod": [], "seconda": false, "stato": "attivo", "flip7": false,
			"dona": false, "malus": 0})
	mazzo = Regole.mazzo(cfg.variante)
	_mescola(mazzo)
	scarti = []
	mazziere = rng.randi_range(0, g.size() - 1)
	round_n = 0
	fase = "nuovo"
	cursore = 0
	vincitore = -1
	diario = []
	attesa = {}

func stato() -> Dictionary:
	return {"cfg": cfg, "g": g, "mazzo": mazzo, "scarti": scarti, "mazziere": mazziere, "round": round_n, "fase": fase, "cursore": cursore,
		"vincitore": vincitore, "diario": diario.slice(-12)}

func carica(d: Dictionary) -> void:
	cfg = d.cfg
	cfg.traguardo = int(cfg.traguardo)
	g = d.g
	for x in g:
		for k in ["totale", "ultimo", "malus"]:
			x[k] = int(x[k])
	mazzo = d.mazzo
	scarti = d.scarti
	mazziere = int(d.mazziere)
	round_n = int(d.round)
	fase = d.fase
	cursore = int(d.cursore)
	vincitore = int(d.vincitore)
	diario = d.get("diario", [])
	finito_round = false
	attesa = {}

func _mescola(a: Array) -> void:
	for i in range(a.size() - 1, 0, -1):
		var j := rng.randi_range(0, i)
		var t = a[i]
		a[i] = a[j]
		a[j] = t

# ---------------------------------------------------------------- utilità
func attivi() -> Array:
	var r: Array = []
	for i in g.size():
		if g[i].stato == "attivo":
			r.append(i)
	return r

func non_sballati() -> Array:
	var r: Array = []
	for i in g.size():
		if g[i].stato != "sballato":
			r.append(i)
	return r

func punti_round(p: int) -> int:
	var s := Regole.punteggio(g[p], cfg.variante, cfg.brutale)
	if g[p].flip7 and g[p].dona:
		s -= 15
	return s - int(g[p].malus)

## Le carte scoperte sul tavolo (bersagli di Ruba, Scambia, Scarta): [{p, c}]
func scoperte(escluso := -1) -> Array:
	var r: Array = []
	for p in non_sballati():
		if p == escluso:
			continue
		for c in g[p].linea:
			r.append({"p": p, "c": c})
		for c in g[p].mod:
			r.append({"p": p, "c": c})
	return r

func _nota(t: String) -> void:
	diario.append(t)
	if diario.size() > 40:
		diario = diario.slice(-30)

func _ev(e: Dictionary) -> void:
	if fermato:
		await _mai
	if e.has("txt"):
		_nota(e.txt)
	evento.emit(e)
	if ritmo.is_valid():
		await ritmo.call(e)

func _n(p: int) -> String:
	return g[p].nome

# ---------------------------------------------------------------- decisioni
func _chiedi(p: int, tipo: String, dati: Dictionary) -> Variant:
	if fermato:
		await _mai
	if g[p].tipo == "ia":
		if ritmo.is_valid():
			await ritmo.call({"t": "pensa", "p": p, "tipo": tipo})
		return IA.decidi(self, p, tipo, dati)
	_id += 1
	attesa = {"id": _id, "p": p, "tipo": tipo, "dati": dati}
	richiesta.emit(attesa)
	var v = null
	while true:
		var r = await risposta
		if int(r[0]) == int(attesa.id) and _valida(tipo, dati, r[1]):
			v = r[1]
			break
	attesa = {}
	if tipo != "turno":
		v = int(v)
	return v

func _valida(tipo: String, dati: Dictionary, v: Variant) -> bool:
	match tipo:
		"turno":
			return v is String and dati.scelte.has(v)
		"bersaglio":
			return (v is int or v is float) and dati.posti.has(int(v))
		"carta":
			return (v is int or v is float) and int(v) >= 0 and int(v) < dati.scelte.size()
	return false

## Risposta di un giocatore umano alla richiesta in corso
func rispondi(id: int, v: Variant) -> void:
	if attesa.is_empty() or int(attesa.id) != id:
		return
	risposta.emit(id, v)

## L'IA decide al posto del giocatore atteso (pulsante "Decidi tu" o tempo scaduto)
func decide_ia() -> void:
	if attesa.is_empty():
		return
	rispondi(int(attesa.id), IA.decidi(self, int(attesa.p), attesa.tipo, attesa.dati))

func _bersaglio(da: int, carta: String, posti: Array) -> int:
	if posti.size() == 1:
		return posti[0]
	return int(await _chiedi(da, "bersaglio", {"carta": carta, "posti": posti}))

# ---------------------------------------------------------------- partita
func gioca() -> void:
	while fase != "fine":
		await _round()

func _round() -> void:
	var n := g.size()
	if fase == "nuovo":
		round_n += 1
		for x in g:
			x.linea = []
			x.mod = []
			x.seconda = false
			x.stato = "attivo"
			x.flip7 = false
			x.dona = false
			x.malus = 0
		fase = "giro"
		cursore = 0
		finito_round = false
		await _ev({"t": "round", "txt": "Round %d: dà le carte %s." % [round_n, _n(mazziere)]})
	finito_round = false
	var primo := (mazziere + 1) % n
	if fase == "giro":
		while cursore < n and not finito_round:
			var p := (primo + cursore) % n
			salvataggio.emit()
			cursore += 1
			if g[p].stato == "attivo":
				await _dai(p)
		fase = "turni"
		cursore = 0
	while not finito_round and attivi().size() > 0:
		var p := (primo + cursore) % n
		if g[p].stato == "attivo":
			salvataggio.emit()
			var carte: int = g[p].linea.size() + g[p].mod.size() + (1 if g[p].seconda else 0)
			var puo: bool = carte > 0 and not g[p].linea.has("zero")
			var s = await _chiedi(p, "turno", {"scelte": ["pesca", "sto"] if puo else ["pesca"]})
			if s == "sto":
				g[p].stato = "fermo"
				await _ev({"t": "ferma", "p": p, "txt": "%s si ferma con %d punti." % [_n(p), punti_round(p)]})
			else:
				await _dai(p)
		cursore = (cursore + 1) % n
	await _fine_round()

func _pesca() -> String:
	if mazzo.is_empty():
		if scarti.is_empty():
			finito_round = true
			return ""
		mazzo = scarti
		scarti = []
		_mescola(mazzo)
		await _ev({"t": "rimescola", "txt": "Il mazzo è finito: si rimescolano gli scarti."})
	return mazzo.pop_back()

func _dai(p: int) -> void:
	var c: String = await _pesca()
	if c == "":
		return
	await _ev({"t": "pesca", "p": p, "carta": c})
	await _ricevi(p, c, null)

## Il giocatore p riceve la carta c appena girata. differite: durante Gira Tre / Gira Quattro
## le azioni (e, in Vengeance, i modificatori) si mettono da parte e si risolvono alla fine.
func _ricevi(p: int, c: String, differite: Variant) -> void:
	match Regole.tipo(c):
		Regole.NUMERO:
			await _numero(p, c, "pesca")
		Regole.MODIFICATORE:
			if veng():
				if differite != null:
					differite.append(c)
				else:
					await _gioca_mod(p, c)
			else:
				g[p].mod.append(c)
				await _ev({"t": "mod", "da": p, "p": p, "carta": c, "txt": "%s prende %s." % [_n(p), Regole.nome(c)]})
		_:
			if c == "seconda":
				await _seconda(p)
			elif differite != null:
				differite.append(c)
			else:
				await _azione(p, c)

func _numero(p: int, c: String, come: String) -> void:
	var es := Regole.arrivo(g[p], c)
	scarti.append_array(es.scartate)
	if c == "sfortunato7":
		await _ev({"t": "sfortunato", "p": p, "carta": c, "txt": "7 Sfortunato! %s scarta tutte le altre carte." % _n(p)})
	elif es.seconda:
		await _ev({"t": "seconda_usata", "p": p, "carta": c, "txt": "%s pesca un altro %s ma usa la Seconda Occasione." % [_n(p), Regole.nome(c)]})
	elif es.sballa:
		g[p].stato = "sballato"
		await _ev({"t": "sballa", "p": p, "carta": c, "txt": "%s sballa con un altro %s!" % [_n(p), Regole.nome(c)]})
	elif es.flip7:
		await _flip7(p)
	elif come == "pesca":
		await _ev({"t": "numero", "p": p, "carta": c, "txt": "%s gira %s." % [_n(p), Regole.nome(c)]})

func _flip7(p: int) -> void:
	g[p].flip7 = true
	finito_round = true
	await _ev({"t": "flip7", "p": p, "txt": "FLIP 7! %s ha sette numeri diversi: il round finisce qui." % _n(p)})
	if cfg.brutale and g.size() > 1:
		var posti: Array = []
		for i in g.size():
			posti.append(i)
		var t := int(await _chiedi(p, "bersaglio", {"carta": "flip7", "posti": posti}))
		if t != p:
			g[p].dona = true
			g[t].malus += 15
			await _ev({"t": "malus", "p": t, "da": p, "txt": "%s rinuncia ai 15 punti e ne toglie 15 a %s." % [_n(p), _n(t)]})

func _seconda(p: int) -> void:
	if not g[p].seconda:
		g[p].seconda = true
		await _ev({"t": "seconda", "p": p, "carta": "seconda", "txt": "%s tiene una Seconda Occasione." % _n(p)})
		return
	var posti: Array = []
	for q in attivi():
		if q != p and not g[q].seconda:
			posti.append(q)
	if posti.is_empty():
		scarti.append("seconda")
		await _ev({"t": "scartata", "p": p, "carta": "seconda", "txt": "Seconda Occasione scartata: nessuno può riceverla."})
		return
	var t := await _bersaglio(p, "seconda", posti)
	g[t].seconda = true
	await _ev({"t": "seconda", "p": t, "da": p, "carta": "seconda", "txt": "%s regala la Seconda Occasione a %s." % [_n(p), _n(t)]})

func _gioca_mod(da: int, c: String) -> void:
	var posti: Array = non_sballati()
	if cfg.brutale:
		posti = []
		for i in g.size():
			posti.append(i)
	if posti.is_empty():
		scarti.append(c)
		return
	var t := await _bersaglio(da, c, posti)
	g[t].mod.append(c)
	var chi := "si tiene" if t == da else "dà a %s" % _n(t)
	await _ev({"t": "mod", "da": da, "p": t, "carta": c, "txt": "%s %s il modificatore %s." % [_n(da), chi, Regole.nome(c)]})

func _togli(p: int, c: String) -> void:
	if g[p].linea.has(c):
		g[p].linea.erase(c)
	else:
		g[p].mod.erase(c)

## Una carta già scoperta cambia padrone (Ruba, Scambia)
func _consegna(p: int, c: String) -> void:
	if Regole.tipo(c) == Regole.MODIFICATORE:
		g[p].mod.append(c)
	else:
		await _numero(p, c, "arriva")

func _azione(da: int, c: String) -> void:
	match c:
		"freeze":
			var posti := attivi()
			if posti.is_empty():
				scarti.append(c)
				return
			var t := await _bersaglio(da, c, posti)
			g[t].stato = "fermo"
			scarti.append(c)
			await _ev({"t": "azione", "da": da, "p": t, "carta": c, "txt": "Congela! %s è fuori dal round con %d punti." % [_n(t), punti_round(t)]})
		"flip3", "flip4":
			var quante := 3 if c == "flip3" else 4
			var posti := non_sballati() if veng() else attivi()
			if posti.is_empty():
				scarti.append(c)
				return
			var t := await _bersaglio(da, c, posti)
			scarti.append(c)
			await _ev({"t": "azione", "da": da, "p": t, "carta": c, "txt": "%s: %s deve girare %d carte." % [Regole.nome(c), _n(t), quante]})
			await _gira(t, quante)
		"ancora1":
			var posti := non_sballati()
			if posti.is_empty():
				scarti.append(c)
				return
			var t := await _bersaglio(da, c, posti)
			scarti.append(c)
			await _ev({"t": "azione", "da": da, "p": t, "carta": c, "txt": "Ancora Una: %s prende una carta e poi si ferma." % _n(t)})
			var x: String = await _pesca()
			if x != "":
				await _ev({"t": "pesca", "p": t, "carta": x})
				await _ricevi(t, x, null)
			if g[t].stato == "attivo":
				g[t].stato = "fermo"
				await _ev({"t": "ferma", "p": t, "txt": "%s è fermo." % _n(t)})
		"steal":
			scarti.append(c)
			var sc := scoperte(da)
			if sc.is_empty():
				await _ev({"t": "scartata", "p": da, "carta": c, "txt": "Ruba scartata: non c'è niente da rubare."})
				return
			var i := int(await _chiedi(da, "carta", {"carta": c, "motivo": "steal", "scelte": sc}))
			var s: Dictionary = sc[i]
			_togli(s.p, s.c)
			await _ev({"t": "ruba", "da": da, "p": s.p, "carta": s.c, "txt": "%s ruba %s a %s." % [_n(da), Regole.nome(s.c), _n(s.p)]})
			await _consegna(da, s.c)
		"scarta":
			scarti.append(c)
			var sc := scoperte()
			if sc.is_empty():
				await _ev({"t": "scartata", "p": da, "carta": c, "txt": "Scarta buttata via: non ci sono carte sul tavolo."})
				return
			var i := int(await _chiedi(da, "carta", {"carta": c, "motivo": "scarta", "scelte": sc}))
			var s: Dictionary = sc[i]
			_togli(s.p, s.c)
			scarti.append(s.c)
			await _ev({"t": "scarta", "da": da, "p": s.p, "carta": s.c, "txt": "%s fa scartare %s a %s." % [_n(da), Regole.nome(s.c), _n(s.p)]})
		"swap":
			scarti.append(c)
			var tutte := scoperte()
			var padroni := {}
			for s in tutte:
				padroni[s.p] = true
			if padroni.size() < 2:
				await _ev({"t": "scartata", "p": da, "carta": c, "txt": "Scambia scartata: servono carte di due giocatori."})
				return
			var i := int(await _chiedi(da, "carta", {"carta": c, "motivo": "swap1", "scelte": tutte}))
			var a: Dictionary = tutte[i]
			var altre := scoperte(a.p)
			var j := int(await _chiedi(da, "carta", {"carta": c, "motivo": "swap2", "prima": a, "scelte": altre}))
			var b: Dictionary = altre[j]
			_togli(a.p, a.c)
			_togli(b.p, b.c)
			await _ev({"t": "scambia", "da": da, "p": a.p, "q": b.p, "carta": a.c, "carta2": b.c,
				"txt": "%s scambia %s di %s con %s di %s." % [_n(da), Regole.nome(a.c), _n(a.p), Regole.nome(b.c), _n(b.p)]})
			await _consegna(b.p, a.c)
			await _consegna(a.p, b.c)

func _gira(t: int, quante: int) -> void:
	var differite: Array = []
	for i in quante:
		if finito_round or g[t].stato == "sballato":
			break
		var c: String = await _pesca()
		if c == "":
			break
		await _ev({"t": "pesca", "p": t, "carta": c, "giro": i + 1, "di": quante})
		await _ricevi(t, c, differite)
	for c in differite:
		if finito_round or g[t].stato == "sballato":
			scarti.append(c)
		elif Regole.tipo(c) == Regole.MODIFICATORE:
			await _gioca_mod(t, c)
		else:
			await _azione(t, c)

func _fine_round() -> void:
	var punti: Array = []
	for p in g.size():
		var s := punti_round(p)
		punti.append(s)
		g[p].ultimo = s
		g[p].totale += s
	fase = "fine_round"
	await _ev({"t": "fine_round", "punti": punti, "txt": "Fine del round %d." % round_n})
	for x in g:
		scarti.append_array(x.linea)
		scarti.append_array(x.mod)
		if x.seconda:
			scarti.append("seconda")
		x.linea = []
		x.mod = []
		x.seconda = false
		x.stato = "attivo"
		x.flip7 = false
		x.dona = false
		x.malus = 0
	mazziere = (mazziere + 1) % g.size()
	var mx := -99999
	var quanti := 0
	var chi := -1
	for p in g.size():
		if g[p].totale > mx:
			mx = g[p].totale
			quanti = 1
			chi = p
		elif g[p].totale == mx:
			quanti += 1
	if mx >= int(cfg.traguardo) and quanti == 1:
		fase = "fine"
		vincitore = chi
		salvataggio.emit()
		await _ev({"t": "fine_partita", "p": chi, "txt": "%s vince la partita con %d punti!" % [_n(chi), mx]})
	else:
		fase = "nuovo"
		cursore = 0
		salvataggio.emit()
