class_name Regole
extends RefCounted
## Le carte di Flip 7 e di Flip 7 With a Vengeance e le regole "pure" (senza stato di partita):
## mazzi, valori, doppioni, punteggio del round. Le usano il motore, l'IA e i test.

const NUMERO := 0
const MODIFICATORE := 1
const AZIONE := 2

## Nomi italiani delle carte speciali (per il diario e i telefoni)
const NOMI := {
	"freeze": "Congela", "flip3": "Gira Tre", "seconda": "Seconda Occasione",
	"swap": "Scambia", "steal": "Ruba", "ancora1": "Ancora Una", "scarta": "Scarta", "flip4": "Gira Quattro",
	"zero": "Lo Zero", "sfortunato7": "7 Sfortunato", "fortunato13": "13 Fortunato",
	"x2": "x2", "d2": "diviso 2",
}

static func tipo(c: String) -> int:
	if c.begins_with("n") or c == "zero" or c == "sfortunato7" or c == "fortunato13":
		return NUMERO
	if c == "x2" or c == "d2" or ((c.begins_with("p") or c.begins_with("m")) and c.substr(1).is_valid_int()):
		return MODIFICATORE
	return AZIONE

## Valore di una carta Numero
static func valore(c: String) -> int:
	match c:
		"zero": return 0
		"sfortunato7": return 7
		"fortunato13": return 13
	return int(c.substr(1))

static func nome(c: String) -> String:
	if NOMI.has(c):
		return NOMI[c]
	if tipo(c) == NUMERO:
		return str(valore(c))
	if c.begins_with("p"):
		return "+" + c.substr(1)
	if c.begins_with("m"):
		return "-" + c.substr(1)
	return c

static func mazzo(variante: String) -> Array:
	var m: Array = []
	if variante == "vengeance":
		# tredici 13 (uno è il 13 Fortunato), dodici 12 ... un 1; il 7 Sfortunato è uno dei sette 7
		for v in range(1, 14):
			var quanti := v
			if v == 13 or v == 7:
				quanti -= 1
			for i in quanti:
				m.append("n%d" % v)
		m.append_array(["zero", "sfortunato7", "fortunato13", "m2", "m4", "m6", "m8", "m10", "d2"])
		for a in ["swap", "steal", "ancora1", "scarta", "flip4"]:
			m.append(a)
			m.append(a)
	else:
		m.append("n0")
		for v in range(1, 13):
			for i in v:
				m.append("n%d" % v)
		m.append_array(["p2", "p4", "p6", "p8", "p10", "x2"])
		for a in ["freeze", "flip3", "seconda"]:
			for i in 3:
				m.append(a)
	return m

## La carta c, aggiunta alla linea, sarebbe un doppione (cioè fa sballare)?
static func doppione(linea: Array, c: String) -> bool:
	var v := valore(c)
	var uguali := 0
	var fortunato := c == "fortunato13"
	for x in linea:
		if valore(x) == v:
			uguali += 1
			if x == "fortunato13":
				fortunato = true
	if uguali == 0:
		return false
	if v == 13 and fortunato and uguali == 1:
		return false
	return true

## La linea contiene già un doppione (dopo uno scambio o un furto)?
static func linea_sballata(linea: Array) -> bool:
	for i in linea.size():
		var prima: Array = linea.slice(0, i)
		if doppione(prima, linea[i]):
			return true
	return false

static func somma_numeri(linea: Array) -> int:
	var s := 0
	for c in linea:
		s += valore(c)
	return s

## Punteggio del round di un giocatore (dizionario con linea, mod, stato, flip7)
static func punteggio(g: Dictionary, variante: String, brutale: bool) -> int:
	var sballato: bool = g.stato == "sballato"
	var s := 0 if sballato else somma_numeri(g.linea)
	if variante == "vengeance":
		if not sballato and g.linea.has("zero") and not g.flip7:
			s = 0
		if g.mod.has("d2"):
			s = s / 2
		for m in g.mod:
			if m != "d2":
				s -= int(m.substr(1))
		if sballato and not brutale:
			return 0
		if not brutale:
			s = maxi(0, s)
	else:
		if sballato:
			return 0
		if g.mod.has("x2"):
			s *= 2
		for m in g.mod:
			if m != "x2":
				s += int(m.substr(1))
	if g.flip7:
		s += 15
	return s

## Una carta Numero arriva nella linea di g (pescata, rubata o scambiata).
## Cambia g e restituisce {scartate: [...], sballa: bool, seconda: bool, flip7: bool}
static func arrivo(g: Dictionary, c: String) -> Dictionary:
	var esito := {"scartate": [], "sballa": false, "seconda": false, "flip7": false}
	if c == "sfortunato7":
		esito.scartate.append_array(g.linea)
		esito.scartate.append_array(g.mod)
		g.linea = [c]
		g.mod = []
		return esito
	if doppione(g.linea, c):
		if g.seconda:
			g.seconda = false
			esito.seconda = true
			esito.scartate = [c, "seconda"]
			return esito
		g.linea.append(c)
		esito.sballa = true
		return esito
	g.linea.append(c)
	if g.linea.size() >= 7:
		esito.flip7 = true
	return esito
