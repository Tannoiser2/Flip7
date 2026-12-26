extends Control
## Il tabellone di Flip 7 (TV, iPad o computer): sala d'attesa con il QR code, tavolo con i giocatori,
## le loro foto, le carte e i punteggi. Tutto è disegnato a mano (_draw) con zone toccabili:
## niente contenitori che vanno a capo, niente barre di scorrimento.

const CREMA := Color("f3e6c4")
const CARTA := Color("fff8e6")
const BLU := Color("2a2f7a")
const ROSSO := Color("e5412d")
const GIALLO := Color("f6c22e")
const TURCHESE := Color("3fb8c4")
const VERDE := Color("2f9e57")
const GRIGIO := Color("8d8676")
const COLORI := ["e5412d", "3fb8c4", "2f9e57", "8e44ad", "f08a1c", "2a6fdb", "d63384", "6b7a12", "a0522d", "1f9c9c"]
const NOMI_IA := ["Madame Fortuna", "Capitan Rischio", "Donna Prudenza", "Mister Sette", "Lady Azzardo", "Barone Sballo", "Miss Dodici", "Conte Zero", "Zia Cautela", "Il Gran Bluff"]
const STILI_IA := ["normale", "temerario", "prudente", "normale", "temerario", "temerario", "normale", "prudente", "prudente", "normale"]
## Il carattere di ogni IA: soglia (sopra 1 = prudente: vuole un guadagno atteso più alto per pescare), tetto (rischio di sballare
## oltre il quale si ferma comunque), cattiveria (quanto mira a chi è in testa), caos (quanto sceglie a capriccio), sette (insegue il Flip 7)
const CARATTERI := [
	{"soglia": 0.98, "tetto": 0.45, "cattiveria": 1.0, "caos": 0.0, "sette": false},   # Madame Fortuna: equilibrata
	{"soglia": 0.86, "tetto": 0.60, "cattiveria": 0.8, "caos": 2.0, "sette": true},    # Capitan Rischio: non si ferma quasi mai
	{"soglia": 1.08, "tetto": 0.24, "cattiveria": 0.6, "caos": 0.0, "sette": false},   # Donna Prudenza: incassa presto
	{"soglia": 0.97, "tetto": 0.45, "cattiveria": 1.0, "caos": 0.0, "sette": true},    # Mister Sette: se è vicino al Flip 7 ci prova
	{"soglia": 0.90, "tetto": 0.52, "cattiveria": 1.2, "caos": 3.0, "sette": false},   # Lady Azzardo: rischia e punge
	{"soglia": 0.84, "tetto": 0.60, "cattiveria": 2.0, "caos": 0.0, "sette": false},   # Barone Sballo: spericolato e cattivo con il primo
	{"soglia": 1.00, "tetto": 0.38, "cattiveria": 1.4, "caos": 0.0, "sette": false},   # Miss Dodici: calcolatrice
	{"soglia": 1.03, "tetto": 0.30, "cattiveria": 1.6, "caos": 0.0, "sette": false},   # Conte Zero: cauto ma vendicativo
	{"soglia": 1.14, "tetto": 0.18, "cattiveria": 0.3, "caos": 0.0, "sette": false},   # Zia Cautela: la più prudente, buona con tutti
	{"soglia": 0.94, "tetto": 0.48, "cattiveria": 1.0, "caos": 8.0, "sette": false},   # Il Gran Bluff: imprevedibile
]
## I ritratti delle IA (assets/ritratti/<chiave>_<espressione>.webp), nello stesso ordine dei nomi.
## Espressioni: 0 sereno, 1 allegro, 2 arrabbiato, 3 sconfortato, 4 sorpreso
const RITRATTI := ["fortuna", "rischio", "prudenza", "sette", "azzardo", "sballo", "dodici", "zero", "cautela", "bluff"]
const SERENO := 0
const ALLEGRO := 1
const ARRABBIATO := 2
const TRISTE := 3
const SORPRESO := 4
const MAX_GIOCATORI := 10

var f_titolo: Font
var f_inline: Font
var f_testo: Font
var f_medio: Font
var tex := {}

var rete: Rete
var m: Motore
var schermata := "attesa"         ## attesa, gioco
var posti := {}                   ## posto del telefono -> {uid, nome, foto, tex}
var opz := {"variante": "base", "brutale": false, "traguardo": 200, "tavolo": 4, "locali": 0, "vel": 1, "prob": false}   ## prob: i telefoni mostrano rischio e probabilità
var salvata := {}                 ## partita interrotta trovata all'avvio
var zone: Array = []
var vel := 1.0
var errore := ""

# animazioni
var volo := {}                    ## carta che vola dal mazzo a un giocatore
var centro := {}                  ## carta/scritta grande al centro
var umori := {}                   ## giocatore -> {e, fino}: espressione del momento
var tex_ritratti := {}
var facce := {}                   ## giocatore -> {e, prima, t0}: per animare il cambio di espressione
var salti: Array = []             ## ritratti che in questo momento "saltano fuori", disegnati sopra a tutto
var raccogli_salti := false
const DURATA_SALTO := 1.7
var strisce := {}                 ## posto -> {txt, col, fino}
var sovra := {}                   ## riepilogo di fine round / finale
var sovra_attesa := false
var r_mazzo := Rect2()
var r_pannelli: Array = []
var qr_mod := ""
var n_stato := 0
var ultimo_ev := {}

func _ready() -> void:
	f_titolo = load("res://assets/font/Bungee-Regular.ttf")
	f_inline = load("res://assets/font/BungeeInline-Regular.ttf")
	f_testo = load("res://assets/font/BarlowCondensed-Bold.ttf")
	f_medio = load("res://assets/font/BarlowCondensed-Medium.ttf")
	set_anchors_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_STOP
	rete = Rete.new()
	add_child(rete)
	rete.evento.connect(_su_rete)
	var par := rete.parametri()
	if par.has("vel"):
		vel = float(par.vel)
	_leggi_opzioni()
	rete.avvia("")
	rete.cerca_partita()
	if par.has("prova"):
		_prova(str(par.prova))

func _process(_d: float) -> void:
	queue_redraw()

func _t(id: String) -> Texture2D:
	if not tex.has(id):
		var p := "res://assets/carte/%s.webp" % id
		tex[id] = load(p) if ResourceLoader.exists(p) else null
	return tex[id]

func _ora() -> float:
	return Time.get_ticks_msec() / 1000.0

func _aspetta(s: float) -> void:
	var d: float = s * vel * [1.5, 1.0, 0.55][int(opz.vel)]
	if d > 0.001:
		await get_tree().create_timer(d).timeout

# ---------------------------------------------------------------- opzioni e rete
func _leggi_opzioni() -> void:
	var testo := rete.carica("flip7_opzioni")
	var j = JSON.parse_string(testo) if testo != "" else null
	if j is Dictionary:
		for k in opz:
			if j.has(k):
				opz[k] = j[k]
	opz.traguardo = int(opz.traguardo)
	opz.tavolo = clampi(int(opz.tavolo), 2, MAX_GIOCATORI)
	opz.locali = clampi(int(opz.locali), 0, MAX_GIOCATORI)
	opz.vel = clampi(int(opz.vel), 0, 2)
	opz.brutale = bool(opz.brutale)
	opz.prob = bool(opz.prob)

func _salva_opzioni() -> void:
	rete.salva("flip7_opzioni", JSON.stringify(opz))

func _su_rete(e: Dictionary) -> void:
	match e.get("e"):
		"stanza":
			qr_mod = rete.qr(rete.url)
			_pubblica()
		"errore":
			errore = str(e.get("msg", ""))
		"salvata":
			var testo := str(e.get("stato", ""))
			var j = JSON.parse_string(testo) if testo != "" else null
			if j is Dictionary and j.has("motore") and j.motore.get("fase", "fine") != "fine":
				salvata = j
		"posto":
			var i := int(e.i)
			var vecchia: String = posti.get(i, {}).get("foto", "")
			var d := {"uid": e.uid, "nome": str(e.nome).strip_edges().left(24), "foto": e.foto, "tex": posti.get(i, {}).get("tex")}
			if str(e.foto) != vecchia:
				d.tex = _foto(str(e.foto))
			var nuovo := not posti.has(i)
			posti[i] = d
			if nuovo:
				rete.suono("mod")
			_posto_cambiato(i)
		"via":
			var i := int(e.i)
			posti.erase(i)
			_posto_liberato(i)
		"azione":
			_azione_telefono(int(e.s), str(e.k), str(e.v))

## Il selfie arriva come data URL (JPEG): diventa una texture rotonda
func _foto(s: String) -> Texture2D:
	var k := s.find("base64,")
	if k < 0:
		return null
	var img := Image.new()
	if img.load_jpg_from_buffer(Marshalls.base64_to_raw(s.substr(k + 7))) != OK:
		return null
	var lato := mini(img.get_width(), img.get_height())
	if lato < 8:
		return null
	img = img.get_region(Rect2i((img.get_width() - lato) / 2, (img.get_height() - lato) / 2, lato, lato))
	img.resize(192, 192, Image.INTERPOLATE_LANCZOS)
	img.convert(Image.FORMAT_RGBA8)
	for y in 192:
		for x in 192:
			var dd := Vector2(x - 95.5, y - 95.5).length()
			if dd > 94.0:
				var c := img.get_pixel(x, y)
				c.a = clampf(96.0 - dd, 0.0, 1.0) * 0.5
				img.set_pixel(x, y, c)
	return ImageTexture.create_from_image(img)

func _posto_cambiato(i: int) -> void:
	if schermata != "gioco" or m == null:
		return
	for x in m.g:
		if int(x.get("posto", -1)) == i:
			x.nome = posti[i].nome
			x.uid = posti[i].uid
			_pubblica()
			return
	# un telefono entra a partita iniziata: prende il posto di un giocatore IA
	for x in m.g:
		if x.tipo == "ia":
			x.tipo = "umano"
			x.posto = i
			x.ia_nome = x.nome
			x.nome = posti[i].nome
			x.uid = posti[i].uid
			m._nota("%s entra al posto di %s." % [x.nome, x.ia_nome])
			break
	_pubblica()

func _posto_liberato(i: int) -> void:
	if schermata != "gioco" or m == null:
		return
	for p in m.g.size():
		var x: Dictionary = m.g[p]
		if int(x.get("posto", -1)) == i:
			m._nota("%s ha lasciato il tavolo: gioca l'IA." % x.nome)
			x.tipo = "ia"
			x.posto = -1
			if x.has("ia_nome"):
				x.nome = x.ia_nome
			if not m.attesa.is_empty() and int(m.attesa.p) == p:
				m.decide_ia()
	_pubblica()

func _azione_telefono(s: int, k: String, v: String) -> void:
	if m == null or schermata != "gioco":
		return
	if k == "avanti":
		for x in m.g:
			if int(x.get("posto", -1)) == s:
				sovra_attesa = false
		return
	if k != "r" or m.attesa.is_empty():
		return
	var j = JSON.parse_string(v)
	if not (j is Dictionary) or not j.has("id"):
		return
	if int(m.g[int(m.attesa.p)].get("posto", -1)) != s:
		return
	var val = j.get("v")
	if val is float:
		val = int(val)
	m.rispondi(int(j.id), val)

# ---------------------------------------------------------------- partita
func _giocatori_iniziali() -> Array:
	var gg: Array = []
	var chiavi := posti.keys()
	chiavi.sort()
	for i in chiavi:
		if gg.size() < MAX_GIOCATORI:
			gg.append({"nome": posti[i].nome, "tipo": "umano", "uid": posti[i].uid, "posto": i})
	for i in int(opz.locali):
		if gg.size() < MAX_GIOCATORI:
			gg.append({"nome": "Giocatore %d" % (i + 1), "tipo": "umano", "locale": true, "posto": -1})
	var k := 0
	while gg.size() < int(opz.tavolo) and gg.size() < MAX_GIOCATORI:
		gg.append({"nome": NOMI_IA[k % NOMI_IA.size()], "tipo": "ia", "stile": STILI_IA[k % STILI_IA.size()], "car": CARATTERI[k % CARATTERI.size()], "ritratto": RITRATTI[k % RITRATTI.size()], "posto": -1})
		k += 1
	return gg

func _inizia() -> void:
	var gg := _giocatori_iniziali()
	if gg.size() < 2:
		return
	m = Motore.new()
	m.rng.randomize()
	m.nuova_partita(gg, opz)
	for i in gg.size():
		m.g[i].posto = int(gg[i].posto)
	_parti()

func _riprendi() -> void:
	if salvata.is_empty():
		return
	m = Motore.new()
	m.rng.randomize()
	m.carica(salvata.motore)
	opz.variante = m.cfg.variante
	opz.brutale = m.cfg.brutale
	opz.traguardo = m.cfg.traguardo
	if str(salvata.get("codice", "")) != "" and salvata.codice != rete.codice:
		posti = {}
		rete.avvia(str(salvata.codice))
	_parti()

func _parti() -> void:
	salvata = {}
	schermata = "gioco"
	sovra = {}
	strisce = {}
	umori = {}
	facce = {}
	centro = {}
	volo = {}
	m.ritmo = _ritmo
	m.richiesta.connect(_su_richiesta)
	m.salvataggio.connect(_salva_partita)
	rete.fase("gioco")
	_pubblica()
	m.gioca()

func _salva_partita() -> void:
	if m == null:
		return
	if m.fase == "fine":
		rete.salva_partita({})
	else:
		rete.salva_partita({"codice": rete.codice, "motore": m.stato()})

func _torna_in_sala() -> void:
	if m != null:
		m.fermato = true
	sovra_attesa = false
	m = null
	schermata = "attesa"
	sovra = {}
	rete.salva_partita({})
	rete.fase("attesa")
	_pubblica()

func _su_richiesta(_a: Dictionary) -> void:
	rete.suono("tocca")
	_pubblica()

func _ritmo(e: Dictionary) -> void:
	ultimo_ev = e
	if e.t != "pensa":
		_reazioni(e)
	_pubblica()
	var p := int(e.get("p", -1))
	match e.t:
		"pensa":
			await _aspetta(0.75)
		"pesca":
			rete.suono("carta")
			volo = {"carta": e.carta, "p": p, "t0": _ora(), "dur": 1.25 * vel * [1.5, 1.0, 0.55][int(opz.vel)], "giro": e.get("giro", 0), "di": e.get("di", 0)}
			await _aspetta(1.25)
			volo = {}
		"numero":
			rete.suono("numero")
			await _aspetta(0.3)
		"sballa":
			rete.suono("sballa")
			_striscia(p, "SBALLATO!", ROSSO, 1.6)
			await _aspetta(1.5)
		"seconda_usata":
			rete.suono("salvo")
			_striscia(p, "SALVO!", VERDE, 1.6)
			await _aspetta(1.5)
		"ferma":
			rete.suono("ferma")
			await _aspetta(0.7)
		"azione", "scartata":
			rete.suono("azione")
			centro = {"carta": e.carta, "txt": e.txt}
			await _aspetta(1.9)
			centro = {}
		"ruba", "scarta", "scambia", "sfortunato", "malus":
			rete.suono("azione")
			centro = {"carta": e.get("carta", ""), "carta2": e.get("carta2", ""), "txt": e.txt}
			await _aspetta(1.9)
			centro = {}
		"mod", "seconda":
			rete.suono("mod")
			await _aspetta(0.8)
		"flip7":
			rete.suono("flip7")
			centro = {"titolo": "FLIP 7!", "txt": e.txt}
			await _aspetta(2.6)
			centro = {}
		"round":
			rete.suono("round")
			centro = {"titolo": "ROUND %d" % m.round_n, "txt": "Dà le carte %s" % m.g[m.mazziere].nome}
			await _aspetta(1.4)
			centro = {}
		"rimescola":
			centro = {"titolo": "SI RIMESCOLA", "txt": e.txt}
			await _aspetta(1.3)
			centro = {}
		"fine_round":
			sovra = {"tipo": "round", "punti": e.punti, "fino": _ora() + 14.0 * maxf(vel, 0.02)}
			sovra_attesa = true
			_pubblica()
			while sovra_attesa and not sovra.is_empty() and _ora() < float(sovra.fino):
				await get_tree().process_frame
			sovra = {}
		"fine_partita":
			rete.suono("vittoria")
			sovra = {"tipo": "fine"}
	_pubblica()

func _umore(p: int, e: int, durata := 4.0) -> void:
	if p >= 0:
		umori[p] = {"e": e, "fino": _ora() + durata * maxf(vel, 0.05)}

## L'espressione di un giocatore adesso: quella del momento, altrimenti dipende da come gli va il round
func _espressione(p: int) -> int:
	if umori.has(p):
		if _ora() < float(umori[p].fino):
			return int(umori[p].e)
		umori.erase(p)
	if m == null or p >= m.g.size():
		return SERENO
	if m.g[p].flip7:
		return ALLEGRO
	if m.g[p].stato == "sballato":
		return TRISTE
	return SERENO

func _ritratto(chiave: String, e: int) -> Texture2D:
	var k := "%s_%d" % [chiave, e]
	if not tex_ritratti.has(k):
		var f := "res://assets/ritratti/%s.webp" % k
		tex_ritratti[k] = load(f) if ResourceLoader.exists(f) else null
	return tex_ritratti[k]

## Le facce reagiscono a quello che succede
func _reazioni(e: Dictionary) -> void:
	var p := int(e.get("p", -1))
	var da := int(e.get("da", -1))
	match e.t:
		"round":
			umori = {}
		"flip7":
			for q in m.g.size():
				_umore(q, ALLEGRO if q == p else SORPRESO, 9.0 if q == p else 3.5)
		"seconda_usata":
			_umore(p, SORPRESO)
		"numero":
			if m.g[p].linea.size() >= 5:
				_umore(p, ALLEGRO, 2.5)
		"ferma":
			if m.punti_round(p) >= 20:
				_umore(p, ALLEGRO, 3.0)
		"azione":
			if da != p:
				_umore(p, ARRABBIATO, 5.0)
		"ruba":
			_umore(p, ARRABBIATO, 5.0)
			_umore(da, ALLEGRO, 4.0)
		"scarta":
			if da != p:
				_umore(p, ARRABBIATO, 5.0)
		"scambia":
			_umore(p, SORPRESO)
			_umore(int(e.get("q", -1)), SORPRESO)
		"mod":
			if m.veng():
				if da != p:
					_umore(p, ARRABBIATO, 5.0)
			else:
				_umore(p, ALLEGRO, 3.0)
		"sfortunato":
			_umore(p, TRISTE, 5.0)
		"malus":
			_umore(p, ARRABBIATO, 6.0)
		"fine_round":
			var mx := 1
			for v in e.punti:
				mx = maxi(mx, int(v))
			for q in m.g.size():
				if int(e.punti[q]) >= mx:
					_umore(q, ALLEGRO, 16.0)
				elif int(e.punti[q]) <= 0:
					_umore(q, TRISTE, 16.0)
		"fine_partita":
			for q in m.g.size():
				_umore(q, ALLEGRO if q == p else TRISTE, 99999.0)

func _striscia(p: int, txt: String, col: Color, durata: float) -> void:
	strisce[p] = {"txt": txt, "col": col, "fino": _ora() + durata * maxf(vel, 0.05)}

func _domanda(a: Dictionary) -> String:
	var n: String = m.g[int(a.p)].nome
	var d: Dictionary = a.dati
	match a.tipo:
		"turno":
			return "%s: peschi o ti fermi?" % n if d.scelte.has("sto") else "%s: devi pescare." % n
		"bersaglio":
			match d.carta:
				"freeze": return "%s: chi congeli?" % n
				"flip3": return "%s: chi deve girare tre carte?" % n
				"flip4": return "%s: chi deve girare quattro carte?" % n
				"seconda": return "%s: a chi regali la Seconda Occasione?" % n
				"ancora1": return "%s: chi prende Ancora Una (e poi si ferma)?" % n
				"flip7": return "%s: +15 a te, oppure -15 a un altro?" % n
			return "%s: a chi dai il modificatore %s?" % [n, Regole.nome(d.carta)]
		"carta":
			match d.motivo:
				"steal": return "%s: quale carta rubi?" % n
				"scarta": return "%s: quale carta fai scartare?" % n
				"swap1": return "%s: scegli la prima carta da scambiare." % n
				"swap2": return "%s: scegli la seconda carta (di un altro giocatore)." % n
	return ""

## Lo stato pubblico per i telefoni (stanza su Firebase)
func _pubblica() -> void:
	if not rete.web:
		return
	n_stato += 1
	var d := {"v": n_stato, "fase": schermata, "cfg": {"variante": opz.variante, "brutale": opz.brutale, "traguardo": opz.traguardo}, "prob": opz.prob}
	if schermata == "gioco" and m != null:
		var mz: Array = m.mazzo if not m.mazzo.is_empty() else m.scarti
		var resto := {}
		for c in mz:
			resto[c] = int(resto.get(c, 0)) + 1
		var gg: Array = []
		for p in m.g.size():
			var x: Dictionary = m.g[p]
			gg.append({"n": x.nome, "t": x.tipo, "s": int(x.get("posto", -1)), "tot": x.totale, "ult": x.ultimo, "st": x.stato, "l": x.linea, "m": x.mod,
				"sec": x.seconda, "f7": x.flip7, "pr": m.punti_round(p), "loc": bool(x.get("locale", false)),
				"r": str(x.get("ritratto", "")) if x.tipo == "ia" else "", "e": _espressione(p)})
		d.merge({"cfg": m.cfg, "round": m.round_n, "mazziere": m.mazziere, "nm": m.mazzo.size(), "ns": m.scarti.size(), "resto": resto if opz.prob else {}, "g": gg,
			"diario": m.diario.slice(-5), "vinc": m.vincitore, "sovra": sovra.get("tipo", "")}, true)
		if sovra.get("tipo", "") == "fine":
			d.fase = "fine"
		if not m.attesa.is_empty():
			d.a = {"id": m.attesa.id, "p": m.attesa.p, "tipo": m.attesa.tipo, "dati": m.attesa.dati, "txt": _domanda(m.attesa)}
		if not ultimo_ev.is_empty() and ultimo_ev.t != "pensa":
			d.ev = {"t": ultimo_ev.t, "p": int(ultimo_ev.get("p", -1)), "c": ultimo_ev.get("carta", "")}
	rete.stato(d)

# ---------------------------------------------------------------- tocchi
func _gui_input(ev: InputEvent) -> void:
	if ev is InputEventMouseButton and ev.pressed and ev.button_index == MOUSE_BUTTON_LEFT:
		for i in range(zone.size() - 1, -1, -1):
			if zone[i].r.has_point(ev.position):
				rete.suono("click")
				zone[i].f.call()
				accept_event()
				return

func _zona(r: Rect2, f: Callable) -> void:
	zone.append({"r": r, "f": f})

func _rispondi_locale(v: Variant) -> void:
	if m != null and not m.attesa.is_empty():
		m.rispondi(int(m.attesa.id), v)

func _locale_atteso() -> bool:
	return m != null and not m.attesa.is_empty() and bool(m.g[int(m.attesa.p)].get("locale", false))

# ---------------------------------------------------------------- disegno: attrezzi
func _box(r: Rect2, col: Color, bordo := Color.TRANSPARENT, spess := 0, raggio := 18, ombra := false) -> void:
	var s := StyleBoxFlat.new()
	s.bg_color = col
	s.set_corner_radius_all(raggio)
	if spess > 0:
		s.border_color = bordo
		s.set_border_width_all(spess)
	if ombra:
		s.shadow_color = Color(0, 0, 0, 0.28)
		s.shadow_size = 10
		s.shadow_offset = Vector2(0, 5)
	s.anti_aliasing = true
	draw_style_box(s, r)

## Una riga di testo dentro un rettangolo: si rimpicciolisce se non ci sta (mai a capo, mai tagliata)
func _scritta(r: Rect2, txt: String, font: Font, px: int, col: Color, allinea := HORIZONTAL_ALIGNMENT_LEFT, contorno := 0, col_contorno := BLU) -> void:
	if txt == "" or r.size.x < 4:
		return
	var s := px
	var w := font.get_string_size(txt, HORIZONTAL_ALIGNMENT_LEFT, -1, s).x
	if w > r.size.x:
		s = maxi(8, int(floor(s * r.size.x / w)))
		w = font.get_string_size(txt, HORIZONTAL_ALIGNMENT_LEFT, -1, s).x
	var x := r.position.x
	if allinea == HORIZONTAL_ALIGNMENT_CENTER:
		x += (r.size.x - w) / 2.0
	elif allinea == HORIZONTAL_ALIGNMENT_RIGHT:
		x += r.size.x - w
	var y := r.position.y + (r.size.y - font.get_height(s)) / 2.0 + font.get_ascent(s)
	if contorno > 0:
		draw_string_outline(font, Vector2(x, y), txt, HORIZONTAL_ALIGNMENT_LEFT, -1, s, contorno, col_contorno)
	draw_string(font, Vector2(x, y), txt, HORIZONTAL_ALIGNMENT_LEFT, -1, s, col)

func _bottone(r: Rect2, txt: String, f: Callable, col := ROSSO, px := 40, attivo := true, col_testo := Color.WHITE) -> void:
	_box(r, col if attivo else Color(col, 0.35), BLU, 4, 16, attivo)
	_scritta(r.grow_individual(-14, 0, -14, 0), txt, f_titolo, px, col_testo if attivo else Color(1, 1, 1, 0.7), HORIZONTAL_ALIGNMENT_CENTER)
	if attivo:
		_zona(r, f)

func _scelta(r: Rect2, txt: String, acceso: bool, f: Callable, px := 30) -> void:
	_box(r, GIALLO if acceso else CARTA, BLU, 5 if acceso else 3, 14)
	_scritta(r.grow_individual(-10, 0, -10, 0), txt, f_titolo, px, BLU, HORIZONTAL_ALIGNMENT_CENTER)
	_zona(r, f)

func _disegna_carta(r: Rect2, id: String, spenta := false, evidenza := false) -> void:
	var t := _t(id)
	draw_rect(Rect2(r.position + Vector2(3, 4), r.size), Color(0, 0, 0, 0.25))
	if t:
		draw_texture_rect(t, r, false, Color(0.55, 0.55, 0.55, 0.9) if spenta else Color.WHITE)
	draw_rect(r, BLU, false, 2.0)
	if evidenza:
		var a := 0.6 + 0.4 * sin(_ora() * 7.0)
		draw_rect(r.grow(4), Color(GIALLO, a), false, 7.0)

func _avatar(c: Vector2, raggio: float, nome: String, colore: Color, t: Texture2D, ia := false) -> void:
	draw_circle(c, raggio + 5, BLU)
	if t:
		draw_circle(c, raggio, CARTA)
		draw_texture_rect(t, Rect2(c - Vector2(raggio, raggio), Vector2(raggio, raggio) * 2), false)
	else:
		draw_circle(c, raggio, colore)
		var l := "IA" if ia else nome.left(1).to_upper()
		_scritta(Rect2(c - Vector2(raggio, raggio) * 0.8, Vector2(raggio, raggio) * 1.6), l, f_titolo, int(raggio * (0.8 if ia else 1.1)), Color.WHITE, HORIZONTAL_ALIGNMENT_CENTER)

func _avatar_giocatore(c: Vector2, raggio: float, p: int) -> void:
	var x: Dictionary = m.g[p]
	var t: Texture2D = null
	var s := int(x.get("posto", -1))
	if posti.has(s):
		t = posti[s].tex
	elif x.tipo == "ia" and str(x.get("ritratto", "")) != "":
		var e := _espressione(p)
		if not facce.has(p):
			facce[p] = {"e": e, "prima": e, "t0": -100.0}
		elif int(facce[p].e) != e:
			facce[p] = {"e": e, "prima": int(facce[p].e), "t0": _ora()}
		t = _ritratto(x.ritratto, e)
		var k := (_ora() - float(facce[p].t0)) / DURATA_SALTO
		if raccogli_salti and k < 1.0:
			# cambio di espressione: la faccia nuova salta fuori ingrandita e poi torna al suo posto
			_avatar(c, raggio, x.nome, Color(COLORI[p % COLORI.size()]), _ritratto(x.ritratto, int(facce[p].prima)), true)
			salti.append({"c": c, "r": raggio, "k": k, "prima": _ritratto(x.ritratto, int(facce[p].prima)), "dopo": t, "e": e})
			return
	_avatar(c, raggio, x.nome, Color(COLORI[p % COLORI.size()]), t, x.tipo == "ia")

## Le facce che stanno cambiando espressione: si gonfiano con un rimbalzo, sfumano dalla vecchia alla nuova
## (quelle arrabbiate tremano, quelle allegre dondolano) e si sgonfiano tornando al loro posto
func _disegna_salti() -> void:
	for f in salti:
		var k: float = f.k
		var scala := 1.0
		if k < 0.18:
			scala = 1.0 + 1.25 * ease(k / 0.18, 0.4)
		elif k < 0.72:
			scala = 2.25 + 0.08 * sin((k - 0.18) * 40.0) * (1.0 - (k - 0.18) / 0.54)
		else:
			scala = 1.0 + 1.25 * (1.0 - ease((k - 0.72) / 0.28, 2.0))
		var rr: float = float(f.r) * scala
		var c: Vector2 = f.c
		# non esce dallo schermo
		c.x = clampf(c.x, rr + 8.0, size.x - rr - 8.0)
		c.y = clampf(c.y, rr + 8.0, size.y - rr - 8.0)
		var vivo := clampf((k - 0.1) / 0.6, 0.0, 1.0) * (1.0 - clampf((k - 0.72) / 0.28, 0.0, 1.0))
		var angolo := 0.0
		match int(f.e):
			ARRABBIATO:
				c += Vector2(sin(_ora() * 70.0), cos(_ora() * 57.0)) * 5.0 * vivo
			ALLEGRO:
				angolo = sin(_ora() * 11.0) * 0.12 * vivo
			TRISTE:
				c.y += 6.0 * vivo
			SORPRESO:
				c.y -= absf(sin(_ora() * 16.0)) * 10.0 * vivo
		draw_circle(c + Vector2(0, 8), rr + 7.0, Color(0, 0, 0, 0.25))
		draw_circle(c, rr + 7.0, BLU)
		draw_circle(c, rr + 2.0, GIALLO)
		draw_circle(c, rr, CARTA)
		draw_set_transform(c, angolo, Vector2.ONE)
		var q := Rect2(-rr, -rr, rr * 2.0, rr * 2.0)
		var misto := clampf(k / 0.16, 0.0, 1.0)
		if misto < 1.0 and f.prima:
			draw_texture_rect(f.prima, q, false, Color(1, 1, 1, 1.0 - misto))
		if f.dopo:
			draw_texture_rect(f.dopo, q, false, Color(1, 1, 1, misto))
		draw_set_transform(Vector2.ZERO, 0.0, Vector2.ONE)

func _qr(r: Rect2) -> void:
	_box(r, Color.WHITE, BLU, 5, 12)
	if qr_mod == "":
		_scritta(r, "codice", f_testo, 30, GRIGIO, HORIZONTAL_ALIGNMENT_CENTER)
		return
	var n := int(sqrt(float(qr_mod.length())))
	var lato := (minf(r.size.x, r.size.y) - 24.0) / n
	var o := r.position + (r.size - Vector2(lato, lato) * n) / 2.0
	for y in n:
		for x in n:
			if qr_mod[y * n + x] == "1":
				draw_rect(Rect2(o + Vector2(x, y) * lato, Vector2(lato + 0.6, lato + 0.6)), Color.BLACK)

func _logo(r: Rect2) -> void:
	var veng: bool = opz.variante == "vengeance"
	var alto := r.size.y * (0.7 if veng else 1.0)
	_scritta(Rect2(r.position, Vector2(r.size.x, alto)), "FLIP 7", f_inline, int(alto * 0.95), GIALLO, HORIZONTAL_ALIGNMENT_LEFT, int(alto * 0.14), BLU)
	if veng:
		var rr := Rect2(r.position + Vector2(0, alto), Vector2(r.size.x, r.size.y - alto))
		_box(rr, ROSSO, BLU, 3, 6)
		_scritta(rr.grow_individual(-8, 0, -8, 0), "WITH A VENGEANCE" + ("  -  BRUTAL" if opz.brutale else ""), f_titolo, int(rr.size.y * 0.62), Color.WHITE, HORIZONTAL_ALIGNMENT_CENTER)

func _sfondo() -> void:
	draw_rect(Rect2(Vector2.ZERO, size), CREMA)
	# raggi da tendone, molto tenui
	var c := Vector2(size.x / 2.0, size.y * 1.15)
	for i in 14:
		if i % 2 == 0:
			var a0 := PI + PI * i / 14.0
			var a1 := PI + PI * (i + 1) / 14.0
			draw_colored_polygon(PackedVector2Array([c, c + Vector2(cos(a0), sin(a0)) * size.length() * 1.4, c + Vector2(cos(a1), sin(a1)) * size.length() * 1.4]), Color(GIALLO, 0.13))

# ---------------------------------------------------------------- disegno
func _draw() -> void:
	zone = []
	_sfondo()
	if schermata == "attesa":
		_disegna_sala()
	else:
		_disegna_tavolo()

func _disegna_sala() -> void:
	var W := size.x
	var H := size.y
	var mg := 40.0
	_logo(Rect2(mg, 22, 620, 150))
	_bottone(Rect2(W - mg - 330, 34, 330, 70), "SCHERMO INTERO", rete.schermo_intero, BLU, 28)
	# colonna del QR
	var alto := H - 200.0 - mg
	var lq := minf(W * 0.30, alto - 190.0)
	var rq := Rect2(mg, 196, lq, alto)
	_box(rq, CARTA, BLU, 5, 26, true)
	if rete.web:
		_scritta(Rect2(rq.position.x + 20, rq.position.y + 12, lq - 40, 52), "INQUADRA E GIOCA DAL TELEFONO", f_titolo, 34, BLU, HORIZONTAL_ALIGNMENT_CENTER)
		var lato := minf(lq - 60.0, alto - 250.0)
		_qr(Rect2(rq.position.x + (lq - lato) / 2.0, rq.position.y + 74, lato, lato))
		var y := rq.position.y + 84 + lato
		_scritta(Rect2(rq.position.x + 20, y, lq - 40, 36), "oppure scrivi il codice della stanza", f_medio, 30, BLU, HORIZONTAL_ALIGNMENT_CENTER)
		_scritta(Rect2(rq.position.x + 20, y + 34, lq - 40, 96), rete.codice if rete.codice != "" else "....", f_inline, 96, ROSSO, HORIZONTAL_ALIGNMENT_CENTER)
		_scritta(Rect2(rq.position.x + 20, rq.end.y - 44, lq - 40, 32), rete.url.split("?")[0].trim_prefix("https://") if errore == "" else "Rete: " + errore, f_medio, 24, GRIGIO if errore == "" else ROSSO, HORIZONTAL_ALIGNMENT_CENTER)
	else:
		_scritta(Rect2(rq.position.x + 20, rq.position.y + 30, lq - 40, 60), "SENZA RETE", f_titolo, 44, BLU, HORIZONTAL_ALIGNMENT_CENTER)
		_scritta(Rect2(rq.position.x + 20, rq.position.y + 100, lq - 40, 40), "Si gioca su questo schermo, contro l'IA.", f_medio, 30, BLU, HORIZONTAL_ALIGNMENT_CENTER)
		_scritta(Rect2(rq.position.x + 20, rq.position.y + 140, lq - 40, 40), "Telefoni e QR code: nella versione web.", f_medio, 30, GRIGIO, HORIZONTAL_ALIGNMENT_CENTER)
		var td := _t("dorso" if opz.variante == "base" else "vdorso")
		if td:
			var hh := minf(alto - 240.0, 520.0)
			_disegna_carta(Rect2(rq.position.x + (lq - hh * 0.7) / 2.0, rq.position.y + 210, hh * 0.7, hh), "dorso" if opz.variante == "base" else "vdorso")
	# colonna dei giocatori e delle regole
	var x0 := mg + lq + 30.0
	var wd := W - x0 - mg
	var gg := _giocatori_iniziali()
	var umani := posti.size() + int(opz.locali)
	_scritta(Rect2(x0, 190, wd * 0.5, 50), "AL TAVOLO: %d" % gg.size(), f_titolo, 40, BLU)
	# opzioni (in basso), giocatori (in mezzo)
	var y_opz := H - mg - 96.0 - 4 * 76.0 - 16.0
	var area := Rect2(x0, 246, wd, y_opz - 246.0 - 14.0)
	var righe := 5
	var cw := (area.size.x - 16.0) / 2.0
	var ch := (area.size.y - (righe - 1) * 10.0) / righe
	for i in MAX_GIOCATORI:
		var r := Rect2(area.position.x + (i % 2) * (cw + 16.0), area.position.y + (i / 2) * (ch + 10.0), cw, ch)
		if i >= gg.size():
			_box(r, Color(CARTA, 0.45), Color(BLU, 0.25), 2, 16)
			_scritta(r, "posto libero", f_medio, int(minf(30.0, ch * 0.4)), Color(BLU, 0.35), HORIZONTAL_ALIGNMENT_CENTER)
			continue
		var x: Dictionary = gg[i]
		_box(r, CARTA, BLU, 3, 16)
		var rg := minf(ch * 0.4, 44.0)
		var t: Texture2D = posti[x.posto].tex if posti.has(x.posto) else null
		if x.tipo == "ia":
			t = _ritratto(x.ritratto, SERENO)
		_avatar(Vector2(r.position.x + rg + 16, r.position.y + ch / 2.0), rg, x.nome, Color(COLORI[i % COLORI.size()]), t, x.tipo == "ia")
		var tx := r.position.x + rg * 2 + 36
		var sotto := "gioca l'IA (%s)" % x.get("stile", "") if x.tipo == "ia" else ("su questo schermo" if x.get("locale", false) else "dal telefono")
		_scritta(Rect2(tx, r.position.y + ch * 0.08, r.end.x - tx - 70, ch * 0.5), x.nome, f_titolo, int(minf(34.0, ch * 0.42)), BLU)
		_scritta(Rect2(tx, r.position.y + ch * 0.54, r.end.x - tx - 70, ch * 0.36), sotto, f_medio, int(minf(26.0, ch * 0.32)), GRIGIO)
		if x.tipo == "umano" and not x.get("locale", false):
			var posto := int(x.posto)
			var rb := Rect2(r.end.x - 62, r.position.y + (ch - 48) / 2.0, 48, 48)
			_box(rb, ROSSO, BLU, 3, 24)
			_scritta(rb, "X", f_titolo, 24, Color.WHITE, HORIZONTAL_ALIGNMENT_CENTER)
			_zona(rb, func(): rete.caccia(posto))
	# opzioni: quattro righe
	var et := 250.0
	var ry := y_opz
	_scritta(Rect2(x0, ry, et, 64), "GIOCO", f_titolo, 30, BLU)
	var bw := (wd - et - 20.0) / 3.0
	_scelta(Rect2(x0 + et, ry, bw, 64), "FLIP 7", opz.variante == "base", func(): _opzione("variante", "base"))
	_scelta(Rect2(x0 + et + bw + 10, ry, bw, 64), "VENGEANCE", opz.variante == "vengeance" and not opz.brutale, func(): _opzione("variante", "vengeance"))
	_scelta(Rect2(x0 + et + (bw + 10) * 2, ry, bw, 64), "BRUTAL", opz.variante == "vengeance" and opz.brutale, func(): _opzione("variante", "brutal"))
	ry += 76
	_scritta(Rect2(x0, ry, et, 64), "SI VINCE A", f_titolo, 30, BLU)
	var k := 0
	var bq := (wd - et - 20.0 - 30.0) / 6.0
	for tr in [100, 200, 300]:
		_scelta(Rect2(x0 + et + k * (bq + 6), ry, bq, 64), str(tr), int(opz.traguardo) == tr, func(): _opzione("traguardo", tr))
		k += 1
	var xv := x0 + et + 3 * (bq + 6) + 12
	k = 0
	for nome in ["LENTO", "NORMALE", "VELOCE"]:
		var kk := k
		_scelta(Rect2(xv + k * (bq + 6), ry, bq, 64), nome, int(opz.vel) == k, func(): _opzione("vel", kk), 24)
		k += 1
	ry += 76
	_scritta(Rect2(x0, ry, et, 64), "POSTI", f_titolo, 30, BLU)
	var meta := (wd - et - 30.0) / 2.0
	_contatore(Rect2(x0 + et, ry, meta, 64), "%d (i vuoti all'IA)" % int(opz.tavolo), func(): _opzione("tavolo", maxi(maxi(2, umani), int(opz.tavolo) - 1)), func(): _opzione("tavolo", mini(MAX_GIOCATORI, int(opz.tavolo) + 1)))
	_contatore(Rect2(x0 + et + meta + 30, ry, meta, 64), "%d su questo schermo" % int(opz.locali), func(): _opzione("locali", maxi(0, int(opz.locali) - 1)), func(): _opzione("locali", mini(MAX_GIOCATORI - posti.size(), int(opz.locali) + 1)))
	ry += 76
	_scritta(Rect2(x0, ry, et - 14, 64), "PROBABILITA'", f_titolo, 30, BLU)
	_scelta(Rect2(x0 + et, ry, meta, 64), "NASCOSTE", not opz.prob, func(): _opzione("prob", false))
	_scelta(Rect2(x0 + et + meta + 30, ry, meta, 64), "SUI TELEFONI", opz.prob, func(): _opzione("prob", true))
	# pulsanti
	var by := H - mg - 96.0
	var bx := x0
	var wb := wd
	if not salvata.is_empty():
		_bottone(Rect2(bx, by, wd * 0.42, 96), "RIPRENDI LA PARTITA", _riprendi, BLU, 34)
		bx += wd * 0.42 + 20
		wb -= wd * 0.42 + 20
	_bottone(Rect2(bx, by, wb, 96), "INIZIA LA PARTITA", _inizia, VERDE, 52, gg.size() >= 2)

func _contatore(r: Rect2, txt: String, meno: Callable, piu: Callable) -> void:
	var b := r.size.y
	_bottone(Rect2(r.position, Vector2(b, b)), "-", meno, BLU, 40)
	_bottone(Rect2(r.end.x - b, r.position.y, b, b), "+", piu, BLU, 40)
	var rc := Rect2(r.position.x + b + 8, r.position.y, r.size.x - 2 * b - 16, b)
	_box(rc, CARTA, BLU, 3, 14)
	_scritta(rc.grow_individual(-10, 0, -10, 0), txt, f_testo, 34, BLU, HORIZONTAL_ALIGNMENT_CENTER)

func _opzione(k: String, v: Variant) -> void:
	if k == "variante":
		opz.brutale = v == "brutal"
		opz.variante = "base" if v == "base" else "vengeance"
	else:
		opz[k] = v
	if posti.size() + int(opz.locali) > int(opz.tavolo):
		opz.tavolo = mini(MAX_GIOCATORI, posti.size() + int(opz.locali))
	_salva_opzioni()
	_pubblica()

# ---------------------------------------------------------------- disegno: tavolo
## I giocatori stanno in righe orizzontali (ritratto, fila di carte, punteggio): una colonna fino a 6,
## due colonne da 7 a 10. L'altezza delle righe si adatta per farli stare tutti nella finestra.
func _griglia(n: int) -> Vector2i:
	var colonne := 1 if n <= 6 else 2
	return Vector2i(colonne, int(ceil(float(n) / colonne)))

func _disegna_tavolo() -> void:
	if m == null:
		return
	var W := size.x
	var H := size.y
	var mg := 22.0
	var alto := 148.0
	var a: Dictionary = m.attesa
	# ---- barra in alto
	_logo(Rect2(mg, 14, 400, alto - 22))
	var x := mg + 430.0
	for coppia in [["ROUND", str(m.round_n)], ["SI VINCE A", str(m.cfg.traguardo)]]:
		var r := Rect2(x, 20, 190, alto - 34)
		_box(r, CARTA, BLU, 4, 16)
		_scritta(Rect2(r.position.x + 8, r.position.y + 6, r.size.x - 16, 34), coppia[0], f_titolo, 24, BLU, HORIZONTAL_ALIGNMENT_CENTER)
		_scritta(Rect2(r.position.x + 8, r.position.y + 36, r.size.x - 16, r.size.y - 40), coppia[1], f_inline, 66, ROSSO, HORIZONTAL_ALIGNMENT_CENTER)
		x += 204
	# mazzo (è anche il comando PESCA) e scarti
	var hc := alto - 26.0
	r_mazzo = Rect2(x + 12, 14, hc * 0.7, hc)
	var pesca_locale: bool = _locale_atteso() and a.tipo == "turno"
	_disegna_carta(r_mazzo, "dorso" if m.cfg.variante == "base" else "vdorso", false, pesca_locale)
	if pesca_locale:
		_zona(r_mazzo, func(): _rispondi_locale("pesca"))
	var rt := Rect2(r_mazzo.end.x + 14, 20, 210, alto - 34)
	_scritta(Rect2(rt.position, Vector2(rt.size.x, 34)), "NEL MAZZO", f_titolo, 22, BLU)
	_scritta(Rect2(rt.position + Vector2(0, 28), Vector2(110, 60)), str(m.mazzo.size()), f_inline, 60, BLU)
	_scritta(Rect2(rt.position + Vector2(0, 88), Vector2(rt.size.x, 30)), "scarti: %d" % m.scarti.size(), f_medio, 28, GRIGIO)
	# carta in gioco (quella per cui si aspetta una scelta)
	if not a.is_empty() and a.dati.has("carta") and a.dati.carta != "flip7":
		var rcg := Rect2(rt.end.x - 20, 14, hc * 0.7, hc)
		_disegna_carta(rcg, a.dati.carta)
	# a destra: QR, codice, pulsanti
	var xd := W - mg
	_bottone(Rect2(xd - 210, 20, 210, 54), "SCHERMO", rete.schermo_intero, BLU, 24)
	_bottone(Rect2(xd - 210, 82, 210, 54), "ESCI", _torna_in_sala, GRIGIO, 24)
	xd -= 226
	if rete.web and rete.codice != "":
		var lq := alto - 26.0
		_qr(Rect2(xd - lq, 14, lq, lq))
		xd -= lq + 14
		_scritta(Rect2(xd - 230, 22, 230, 30), "ENTRA DAL TELEFONO", f_titolo, 20, BLU, HORIZONTAL_ALIGNMENT_RIGHT)
		_scritta(Rect2(xd - 230, 50, 230, 80), rete.codice, f_inline, 72, ROSSO, HORIZONTAL_ALIGNMENT_RIGHT)
	# ---- barra in basso: domanda o diario
	var basso := 70.0
	var rb := Rect2(mg, H - basso - 12, W - 2 * mg, basso)
	var domanda := "" if a.is_empty() else _domanda(a)
	_box(rb, GIALLO if domanda != "" else BLU, BLU, 4, 16)
	var msg: String = domanda if domanda != "" else (m.diario[-1] if not m.diario.is_empty() else "")
	var remoto: bool = not a.is_empty() and not _locale_atteso()
	_scritta(Rect2(rb.position.x + 24, rb.position.y, rb.size.x - 48 - (330 if remoto else 0), basso), msg, f_testo, 44, BLU if domanda != "" else Color.WHITE)
	if remoto:
		_bottone(Rect2(rb.end.x - 320, rb.position.y + 8, 310, basso - 16), "DECIDE L'IA", m.decide_ia, BLU, 26)
	# ---- pannelli dei giocatori
	var n := m.g.size()
	var gr := _griglia(n)
	var area := Rect2(mg, alto + 4, W - 2 * mg, H - alto - basso - 28)
	var gap := 10.0
	var pw := (area.size.x - (gr.x - 1) * gap) / gr.x
	var ph := minf((area.size.y - (gr.y - 1) * gap) / gr.y, 250.0)
	# in alto chi ha più punti (totale più round in corso); le schede scivolano al nuovo posto
	var chiuso: bool = m.fase == "fine_round" or m.fase == "fine"
	var ordine: Array = range(n)
	var vivi: Array = []
	for p in n:
		vivi.append(int(m.g[p].totale) + (0 if chiuso else m.punti_round(p)))
	ordine.sort_custom(func(a1, b1): return vivi[a1] > vivi[b1] if vivi[a1] != vivi[b1] else a1 < b1)
	var libero := area.size.y - (gr.y * ph + (gr.y - 1) * gap)
	if r_pannelli.size() != n:
		r_pannelli.resize(n)
		for p in n:
			r_pannelli[p] = Rect2()
	var passo := clampf(get_process_delta_time() * 7.0, 0.0, 1.0)
	for k in n:
		var p: int = ordine[k]
		# due colonne: si riempie prima la colonna di sinistra, dall'alto
		var col := k / gr.y
		var riga := k % gr.y
		var meta := Rect2(area.position.x + col * (pw + gap), area.position.y + libero / 2.0 + riga * (ph + gap), pw, ph)
		var ora: Rect2 = r_pannelli[p]
		if ora.size.x < 1.0 or absf(ora.size.x - pw) > 1.0 or absf(ora.size.y - ph) > 1.0:
			ora = meta
		else:
			ora.position = ora.position.lerp(meta.position, passo)
		r_pannelli[p] = ora
	salti = []
	raccogli_salti = true
	# prima le schede ferme, poi quelle in movimento (passano sopra)
	for giro in 2:
		for k in n:
			var p: int = ordine[n - 1 - k]
			var fermo_li: bool = r_pannelli[p].position.distance_to(Rect2(area.position.x + ((n - 1 - k) / gr.y) * (pw + gap), area.position.y + libero / 2.0 + ((n - 1 - k) % gr.y) * (ph + gap), pw, ph).position) < 2.0
			if fermo_li == (giro == 0):
				_pannello(p, r_pannelli[p])
	raccogli_salti = false
	_disegna_salti()
	_disegna_volo()
	_disegna_centro()
	if not sovra.is_empty():
		_disegna_sovra()

func _pannello(p: int, r: Rect2) -> void:
	var x: Dictionary = m.g[p]
	var a: Dictionary = m.attesa
	var tocca: bool = not a.is_empty() and int(a.p) == p
	var locale: bool = tocca and bool(x.get("locale", false))
	var sballato: bool = x.stato == "sballato"
	var fermo: bool = x.stato == "fermo"
	var fondo := CARTA
	if sballato:
		fondo = Color("d9d2c2")
	elif fermo:
		fondo = Color("dff1ee")
	if tocca:
		fondo = Color("fff3b8")
	_box(r, fondo, GIALLO if tocca else BLU, 8 if tocca else 4, 20, true)
	if tocca:
		draw_rect(r.grow(3), Color(ROSSO, 0.5 + 0.5 * sin(_ora() * 6.0)), false, 4.0)
	var bersaglio: bool = _locale_atteso() and a.tipo == "bersaglio" and a.dati.posti.has(p)
	var h := r.size.y
	var cy := r.get_center().y
	# ---- a sinistra il ritratto; sopra le carte una sola riga con nome, stato e punti del round
	var rg := minf(h * 0.5 + 5.0, 140.0)    # il ritratto è grande quanto la riga, e sporge un po'
	_avatar_giocatore(Vector2(r.position.x + rg + 14, cy), rg, p)
	var tx := r.position.x + rg * 2 + 28
	var hh := clampf(h * 0.24, 24.0, 42.0)
	var y0 := r.position.y + 7
	var pr := m.punti_round(p)
	var chiuso: bool = m.fase == "fine_round" or m.fase == "fine"   # il round è già stato sommato al totale
	var vivo: int = int(x.totale) + (0 if chiuso else pr)
	var stato_txt := "in gioco"
	var stato_col := VERDE
	if x.flip7:
		stato_txt = "FLIP 7!"
		stato_col = GIALLO
	elif sballato:
		stato_txt = "SBALLATO"
		stato_col = ROSSO
	elif fermo:
		stato_txt = "FERMO"
		stato_col = Color("2a6fdb")
	# ---- a destra: il punteggio (totale più il round in corso), con la barra verso il traguardo
	var wt := clampf(h * 1.25, 130.0, 230.0)
	var rtot := Rect2(r.end.x - wt - 16, r.position.y + 6, wt, h - 26)
	_scritta(rtot, str(vivo), f_inline, int(minf(h * 0.62, 110.0)), BLU, HORIZONTAL_ALIGNMENT_RIGHT)
	var rbar := Rect2(rtot.position.x, r.end.y - 20, wt, 8)
	draw_rect(rbar, Color(BLU, 0.18))
	draw_rect(Rect2(rbar.position, Vector2(rbar.size.x * clampf(float(vivo) / float(m.cfg.traguardo), 0.0, 1.0), rbar.size.y)), Color(COLORI[p % COLORI.size()]))
	var fine := rtot.position.x - 14
	# la riga del nome
	var px_n := int(hh * 0.78)
	var wn := minf(f_titolo.get_string_size(x.nome, HORIZONTAL_ALIGNMENT_LEFT, -1, px_n).x + 4.0, (fine - tx) * 0.45)
	_scritta(Rect2(tx, y0, wn, hh), x.nome, f_titolo, px_n, BLU)
	var rs := Rect2(tx + wn + 14, y0 + 2, hh * 3.6, hh - 4)
	_box(rs, stato_col, BLU, 2, 8)
	_scritta(rs.grow_individual(-6, 0, -6, 0), stato_txt, f_titolo, int(hh * 0.5), BLU if x.flip7 else Color.WHITE, HORIZONTAL_ALIGNMENT_CENTER)
	var segno := "+" if pr >= 0 else ""
	var txt_r := "round %s%d" % [segno, pr] + ("   -   totale prima %d" % int(x.totale) if not chiuso and pr != 0 and r.size.x > 1200.0 else "")
	_scritta(Rect2(rs.end.x + 14, y0, maxf(fine - rs.end.x - 20, 10.0), hh), txt_r, f_testo, int(hh * 0.82), ROSSO if sballato else BLU)
	if p == m.mazziere:
		var rm := Rect2(r.position.x + 14 + rg - 62, r.end.y - 22, 124, 22)
		_box(rm, BLU, GIALLO, 2, 8)
		_scritta(rm, "MAZZIERE", f_titolo, 14, GIALLO, HORIZONTAL_ALIGNMENT_CENTER)
	# ---- sotto: la fila di carte (e i pulsanti del turno per chi gioca su questo schermo)
	var x_carte := tx
	if locale and a.tipo == "turno":
		var wb := clampf(r.size.x * 0.16, 190.0, 300.0)
		var puo: bool = a.dati.scelte.has("sto")
		var rb := Rect2(fine - wb, r.position.y + 12, wb, h - 24)
		var hb := (rb.size.y - 8) / 2.0 if puo else rb.size.y
		_bottone(Rect2(rb.position, Vector2(wb, hb)), "PESCA", func(): _rispondi_locale("pesca"), ROSSO, int(minf(hb * 0.5, 40.0)))
		if puo:
			_bottone(Rect2(rb.position.x, rb.position.y + hb + 8, wb, hb), "MI FERMO: %d" % pr, func(): _rispondi_locale("sto"), VERDE, int(minf(hb * 0.5, 40.0)))
		fine = rb.position.x - 14
	var rc := Rect2(x_carte, y0 + hh + 6, fine - x_carte, r.end.y - 9 - (y0 + hh + 6))
	var carte: Array = []
	carte.append_array(x.linea)
	carte.append_array(x.mod)
	if x.seconda:
		carte.append("seconda")
	if not carte.is_empty():
		var lay := _disponi(rc, carte.size(), x.linea.size())
		var scelte: Array = a.dati.scelte if (not a.is_empty() and a.tipo == "carta" and _locale_atteso()) else []
		var usate := {}
		for i in carte.size():
			var rr: Rect2 = lay[i]
			var idx := -1
			for k in scelte.size():
				if not usate.has(k) and int(scelte[k].p) == p and scelte[k].c == carte[i]:
					idx = k
					usate[k] = true
					break
			_disegna_carta(rr, carte[i], sballato, idx >= 0)
			if idx >= 0:
				var scelta := idx
				_zona(rr, func(): _rispondi_locale(scelta))
	else:
		_scritta(rc, "nessuna carta", f_medio, int(minf(30.0, h * 0.3)), Color(BLU, 0.3))
	if bersaglio:
		draw_rect(r.grow(2), Color(ROSSO, 0.55 + 0.45 * sin(_ora() * 7.0)), false, 9.0)
		var re := Rect2(rc.end.x - 260, cy - minf(h * 0.3, 30.0), 250, minf(h * 0.6, 60.0))
		_box(re, ROSSO, BLU, 3, 12)
		_scritta(re, "TOCCA QUI", f_titolo, int(re.size.y * 0.5), Color.WHITE, HORIZONTAL_ALIGNMENT_CENTER)
		_zona(r, func(): _rispondi_locale(p))
	# striscia temporanea (SBALLATO!, SALVO!)
	if strisce.has(p):
		var s: Dictionary = strisce[p]
		if _ora() > float(s.fino):
			strisce.erase(p)
		else:
			var rr2 := Rect2(rc.position.x, r.position.y + h * 0.18, rc.size.x, h * 0.64)
			_box(rr2, s.col, BLU, 5, 10, true)
			_scritta(rr2.grow_individual(-20, 0, -20, 0), s.txt, f_inline, int(rr2.size.y * 0.72), Color.WHITE, HORIZONTAL_ALIGNMENT_CENTER)

## Dispone n carte su una sola fila, da sinistra, senza sovrapporle: se non ci stanno si rimpiccioliscono.
## Dopo i numeri (i primi `numeri`) c'è un piccolo stacco prima di modificatori e Seconda Occasione.
func _disponi(r: Rect2, n: int, numeri := -1) -> Array:
	var prop := 0.7
	var gap := 8.0
	var stacco := 22.0 if (numeri > 0 and numeri < n) else 0.0
	var h := minf(r.size.y, (r.size.x - (n - 1) * gap - stacco) / n / prop)
	var w := h * prop
	var out: Array = []
	var y := r.position.y + (r.size.y - h) / 2.0
	var x := r.position.x
	for i in n:
		if i == numeri and stacco > 0:
			x += stacco
		out.append(Rect2(x, y, w, h))
		x += w + gap
	return out

func _disegna_volo() -> void:
	if volo.is_empty():
		return
	var k := clampf((_ora() - float(volo.t0)) / maxf(float(volo.dur), 0.001), 0.0, 1.0)
	var hc := minf(size.y * 0.5, 540.0)
	var grande := Rect2(size.x / 2.0 - hc * 0.35, size.y / 2.0 - hc / 2.0, hc * 0.7, hc)
	var p := int(volo.p)
	var arrivo: Rect2 = r_pannelli[p] if p < r_pannelli.size() else grande
	var meta := Rect2(arrivo.get_center() - Vector2(49, 70), Vector2(98, 140))
	var r := grande
	var faccia := true
	var sx := 1.0
	if k < 0.28:
		var u := k / 0.28
		r = Rect2(r_mazzo.position.lerp(grande.position, u), r_mazzo.size.lerp(grande.size, u))
		faccia = u > 0.5
		sx = absf(cos(u * PI))
	elif k > 0.78:
		var u := ease((k - 0.78) / 0.22, 2.0)
		r = Rect2(grande.position.lerp(meta.position, u), grande.size.lerp(meta.size, u))
	var rr := Rect2(r.position.x + r.size.x * (1.0 - sx) / 2.0, r.position.y, r.size.x * sx, r.size.y)
	if rr.size.x > 2:
		_disegna_carta(rr, str(volo.carta) if faccia else ("dorso" if m.cfg.variante == "base" else "vdorso"))
	if k >= 0.28 and k <= 0.78:
		var re := Rect2(grande.position.x - 160, grande.end.y + 10, grande.size.x + 320, 60)
		_box(re, BLU, GIALLO, 4, 14, true)
		var t: String = m.g[p].nome
		if int(volo.di) > 0:
			t += "  -  carta %d di %d" % [int(volo.giro), int(volo.di)]
		_scritta(re.grow_individual(-16, 0, -16, 0), t, f_titolo, 34, Color.WHITE, HORIZONTAL_ALIGNMENT_CENTER)

func _disegna_centro() -> void:
	if centro.is_empty():
		return
	var hc := minf(size.y * 0.42, 460.0)
	var w := minf(size.x * 0.7, 1300.0)
	var ha := 0.0
	if centro.get("carta", "") != "":
		ha = hc + 20
	var ht := 130.0 if centro.has("titolo") else 0.0
	var alt := ha + ht + 90.0
	var r := Rect2((size.x - w) / 2.0, (size.y - alt) / 2.0, w, alt)
	draw_rect(Rect2(Vector2.ZERO, size), Color(0, 0, 0, 0.25))
	_box(r, CARTA, BLU, 6, 26, true)
	var y := r.position.y + 14
	if ht > 0:
		_scritta(Rect2(r.position.x + 30, y, w - 60, ht), centro.titolo, f_inline, 120, GIALLO, HORIZONTAL_ALIGNMENT_CENTER, 16, BLU)
		y += ht
	if ha > 0:
		var due: bool = centro.get("carta2", "") != ""
		var wc := hc * 0.7
		var xc := r.position.x + (w - (wc * 2 + 60 if due else wc)) / 2.0
		_disegna_carta(Rect2(xc, y, wc, hc), centro.carta)
		if due:
			_disegna_carta(Rect2(xc + wc + 60, y, wc, hc), centro.carta2)
		y += ha
	_scritta(Rect2(r.position.x + 30, y, w - 60, 70), centro.get("txt", ""), f_testo, 46, BLU, HORIZONTAL_ALIGNMENT_CENTER)

func _disegna_sovra() -> void:
	draw_rect(Rect2(Vector2.ZERO, size), Color(0.08, 0.09, 0.25, 0.72))
	var n := m.g.size()
	var w := minf(size.x - 120.0, 1500.0)
	var riga := minf(78.0, (size.y - 330.0) / n)
	var alt := 150.0 + n * riga + 130.0
	var r := Rect2((size.x - w) / 2.0, (size.y - alt) / 2.0, w, alt)
	_box(r, CARTA, BLU, 6, 28, true)
	var fine: bool = sovra.tipo == "fine"
	var titolo := "FINE DEL ROUND %d" % m.round_n
	if fine:
		titolo = "HA VINTO %s!" % str(m.g[m.vincitore].nome).to_upper()
	_scritta(Rect2(r.position.x + 40, r.position.y + 16, w - 80, 110), titolo, f_inline, 88, GIALLO if fine else ROSSO, HORIZONTAL_ALIGNMENT_CENTER, 12 if fine else 0, BLU)
	var ordine: Array = range(n)
	ordine.sort_custom(func(a, b): return m.g[a].totale > m.g[b].totale)
	var y := r.position.y + 136
	var punti: Array = sovra.get("punti", [])
	for p in ordine:
		var x: Dictionary = m.g[p]
		var rr := Rect2(r.position.x + 40, y, w - 80, riga - 8)
		_box(rr, Color("fff3b8") if (fine and p == m.vincitore) else Color.WHITE, BLU, 3, 14)
		var rg := (riga - 18) / 2.0
		_avatar_giocatore(Vector2(rr.position.x + rg + 12, rr.get_center().y), rg, p)
		_scritta(Rect2(rr.position.x + rg * 2 + 30, rr.position.y, w * 0.3, rr.size.y), x.nome, f_titolo, int(riga * 0.42), BLU)
		var xb := rr.position.x + rg * 2 + 40 + w * 0.3
		var wb := rr.end.x - xb - 330
		draw_rect(Rect2(xb, rr.get_center().y - 9, wb, 18), Color(BLU, 0.15))
		draw_rect(Rect2(xb, rr.get_center().y - 9, wb * clampf(float(x.totale) / float(m.cfg.traguardo), 0.0, 1.0), 18), Color(COLORI[p % COLORI.size()]))
		if not fine and p < punti.size():
			var pt := int(punti[p])
			_scritta(Rect2(rr.end.x - 320, rr.position.y, 150, rr.size.y), ("+%d" % pt) if pt >= 0 else str(pt), f_titolo, int(riga * 0.44), VERDE if pt > 0 else ROSSO, HORIZONTAL_ALIGNMENT_RIGHT)
		_scritta(Rect2(rr.end.x - 160, rr.position.y, 140, rr.size.y), str(x.totale), f_inline, int(riga * 0.6), BLU, HORIZONTAL_ALIGNMENT_RIGHT)
		y += riga
	var by := r.end.y - 112
	if fine:
		_bottone(Rect2(r.position.x + 40, by, w / 2.0 - 60, 86), "RIVINCITA", _rivincita, VERDE, 44)
		_bottone(Rect2(r.position.x + w / 2.0 + 20, by, w / 2.0 - 60, 86), "SALA D'ATTESA", _torna_in_sala, BLU, 44)
	else:
		var resta := maxi(0, int(ceil(float(sovra.fino) - _ora())))
		_bottone(Rect2(r.position.x + w * 0.25, by, w * 0.5, 86), "PROSSIMO ROUND (%d)" % resta, func(): sovra_attesa = false, VERDE, 40)

func _rivincita() -> void:
	var vecchi: Array = m.g
	m.fermato = true
	var gg: Array = []
	for x in vecchi:
		gg.append({"nome": x.nome, "tipo": x.tipo, "uid": x.uid, "stile": x.stile, "car": x.get("car", {}), "ritratto": x.get("ritratto", ""), "locale": x.get("locale", false), "posto": int(x.get("posto", -1))})
	m = Motore.new()
	m.rng.randomize()
	m.nuova_partita(gg, opz)
	for i in gg.size():
		m.g[i].posto = int(gg[i].posto)
		if vecchi[i].has("ia_nome"):
			m.g[i].ia_nome = vecchi[i].ia_nome
	_parti()

# ---------------------------------------------------------------- prove (solo per test e schermate)
func _prova(quale: String) -> void:
	await get_tree().process_frame
	var nn := 6
	if quale.is_valid_int():
		nn = int(quale)
		quale = "gioco"
	opz.tavolo = nn
	if quale == "sala":
		return
	seed(7)
	m = Motore.new()
	m.rng.seed = 11
	var gg := _giocatori_iniziali()
	if gg.size() > 0 and gg[0].tipo == "ia" and quale == "locale":
		gg[0] = {"nome": "Stefano", "tipo": "umano", "locale": true, "posto": -1}
	m.nuova_partita(gg, opz)
	for i in gg.size():
		m.g[i].posto = int(gg[i].posto)
	_parti()
