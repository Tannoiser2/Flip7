extends SceneTree
## Partite automatiche fra IA per controllare le regole: godot --headless -s tests/sim.gd
## Controlla a ogni evento che le carte siano sempre tutte (nessuna persa o duplicata).

var errori := 0
var conta := {}

func _init() -> void:
	_mazzi()
	_regole()
	for variante in ["base", "vengeance", "brutale"]:
		for n in [2, 3, 5, 8, 10]:
			for i in (8 if OS.get_cmdline_user_args().has("corto") else 60):
				await _partita(variante, n, i * 7 + n)
	print("Eventi visti: ", conta)
	print("ERRORI: %d" % errori)
	quit(1 if errori > 0 else 0)

func _ok(c: bool, msg: String) -> void:
	if not c:
		errori += 1
		if errori < 30:
			print("ERRORE: ", msg)

func _mazzi() -> void:
	_ok(Regole.mazzo("base").size() == 94, "mazzo base 94")
	_ok(Regole.mazzo("vengeance").size() == 108, "mazzo vengeance 108")
	_ok(Regole.mazzo("vengeance").count("n13") == 12 and Regole.mazzo("vengeance").count("n7") == 6, "13 e 7 di vengeance")

func _g(linea: Array, mod: Array = [], stato := "fermo", flip7 := false) -> Dictionary:
	return {"linea": linea, "mod": mod, "seconda": false, "stato": stato, "flip7": flip7}

func _regole() -> void:
	# esempi del regolamento
	_ok(Regole.punteggio(_g(["n11", "n5", "n12"], ["p4"]), "base", false) == 32, "esempio 32")
	_ok(Regole.punteggio(_g(["n12", "n10", "n8", "n6"], ["x2"]), "base", false) == 72, "esempio x2")
	_ok(Regole.punteggio(_g(["n12", "n10", "n8", "n6"], ["x2", "p10"]), "base", false) == 82, "x2 poi +10")
	_ok(Regole.punteggio(_g(["n12", "n10", "n8", "n6"], [], "sballato"), "base", false) == 0, "sballato 0")
	_ok(Regole.punteggio(_g(["n13", "n12", "n11", "n12"], ["d2", "m4"]), "vengeance", false) == 20, "esempio vengeance 48/2-4")
	_ok(Regole.punteggio(_g(["n3"], ["m10"]), "vengeance", false) == 0, "non sotto zero")
	_ok(Regole.punteggio(_g(["n3"], ["m10"]), "vengeance", true) == -7, "brutal sotto zero")
	_ok(Regole.punteggio(_g(["zero", "n12"]), "vengeance", false) == 0, "zero azzera")
	_ok(Regole.punteggio(_g(["zero", "n1", "n2", "n3", "n4", "n5", "n6"], [], "fermo", true), "vengeance", false) == 36, "zero con flip 7")
	_ok(not Regole.doppione(["fortunato13"], "n13") and not Regole.doppione(["n13"], "fortunato13"), "13 fortunato")
	_ok(Regole.doppione(["fortunato13", "n13"], "n13") and Regole.doppione(["n13"], "n13"), "terzo 13")
	_ok(Regole.doppione(["sfortunato7"], "n7"), "7 dopo il 7 sfortunato")
	var x := _g(["n7", "n3"], ["m2"], "attivo")
	var es := Regole.arrivo(x, "sfortunato7")
	_ok(x.linea == ["sfortunato7"] and x.mod.is_empty() and es.scartate.size() == 3 and not es.sballa, "7 sfortunato scarta tutto")
	var y := _g(["n5"], [], "attivo")
	y.seconda = true
	es = Regole.arrivo(y, "n5")
	_ok(es.seconda and not y.seconda and y.linea == ["n5"], "seconda occasione")

func _partita(variante: String, n: int, seme: int) -> void:
	var m := Motore.new()
	m.rng.seed = seme
	var gg: Array = []
	for i in n:
		gg.append({"nome": "IA%d" % i, "tipo": "ia", "stile": ["prudente", "normale", "temerario"][i % 3]})
	m.nuova_partita(gg, {"variante": "vengeance" if variante == "brutale" else variante, "brutale": variante == "brutale", "traguardo": 200})
	var totale: int = Regole.mazzo(m.cfg.variante).size()
	m.evento.connect(func(e):
		conta[e.t] = conta.get(e.t, 0) + 1
		_controlla(m, totale, e))
	var passi := [0]
	m.salvataggio.connect(func(): passi[0] += 1)
	await m.gioca()
	_ok(m.fase == "fine" and m.vincitore >= 0, "partita non finita")
	_ok(m.g[m.vincitore].totale >= 200, "vincitore sotto 200")
	_ok(m.round_n < 200, "troppi round: %d" % m.round_n)
	# salvataggio e ripresa: lo stato passa per JSON senza perdersi
	var copia = JSON.parse_string(JSON.stringify(m.stato()))
	var m2 := Motore.new()
	m2.carica(copia)
	_ok(m2.g.size() == n and m2.vincitore == m.vincitore, "ripresa")

func _controlla(m: Motore, totale: int, e: Dictionary) -> void:
	# durante Gira Tre/Quattro le carte messe da parte e quella appena girata non sono in nessun mazzetto:
	# il conto esatto si fa a fine round, prima si controlla solo che non ce ne siano troppe
	var k := m.mazzo.size() + m.scarti.size()
	for x in m.g:
		k += x.linea.size() + x.mod.size() + (1 if x.seconda else 0)
		if x.stato != "sballato":
			_ok(not Regole.linea_sballata(x.linea), "linea con doppione non sballata: %s" % str(x.linea))
			_ok(x.linea.size() <= 7, "più di 7 numeri")
		_ok(x.linea.size() < 7 or x.flip7 or x.stato == "sballato", "7 numeri senza flip7 %s" % str(x.linea))
	_ok(k <= totale, "carte in più: %d" % k)
	if e.t == "fine_round" or e.t == "round":
		_ok(k == totale, "carte perse a %s: %d su %d" % [e.t, k, totale])
