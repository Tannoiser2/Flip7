class_name Rete
extends Node
## Ponte tra Godot e la pagina web (web/js/ponte.js): stanza su Firebase, telefoni, salvataggi e suoni.
## Fuori dal browser (editor di Godot, test) non fa nulla: si gioca sullo schermo e con l'IA.

signal evento(e: Dictionary)

var web := false
var fr = null
var codice := ""
var url := ""

func _ready() -> void:
	web = OS.has_feature("web")
	if web:
		fr = JavaScriptBridge.get_interface("FR")
		if fr == null:
			web = false

func _process(_d: float) -> void:
	if fr == null:
		return
	var s = fr.preleva()
	if s == null or str(s) == "" or str(s) == "[]":
		return
	var l = JSON.parse_string(str(s))
	if l is Array:
		for e in l:
			if e is Dictionary:
				if e.get("e") == "stanza":
					codice = e.get("codice", "")
					url = e.get("url", "")
				evento.emit(e)

func parametri() -> Dictionary:
	if fr == null:
		# fuori dal browser: parametri dopo "--" sulla riga di comando (prova=6 vel=0.1)
		var d := {}
		for a in OS.get_cmdline_user_args():
			var kv := a.split("=")
			d[kv[0]] = kv[1] if kv.size() > 1 else ""
		return d
	var p = JSON.parse_string(str(fr.parametri()))
	return p if p is Dictionary else {}

func avvia(riprendi := "") -> void:
	if fr:
		fr.avvia(riprendi)

func stato(d: Dictionary) -> void:
	if fr:
		fr.stato(JSON.stringify(d))

func fase(s: String) -> void:
	if fr:
		fr.fase(s)

func caccia(i: int) -> void:
	if fr:
		fr.caccia(i)

func salva_partita(d: Dictionary) -> void:
	if fr:
		fr.salvaPartita("" if d.is_empty() else JSON.stringify(d))

func cerca_partita() -> void:
	if fr:
		fr.cercaPartita()
	else:
		evento.emit.call_deferred({"e": "salvata", "stato": ""})

func suono(n: String) -> void:
	if fr:
		fr.suono(n)

func schermo_intero() -> void:
	if fr:
		fr.schermoIntero()
	else:
		var w := get_window()
		w.mode = Window.MODE_WINDOWED if w.mode == Window.MODE_FULLSCREEN else Window.MODE_FULLSCREEN

func qr(testo: String) -> String:
	if fr:
		return str(fr.qr(testo))
	return ""

func salva(k: String, v: String) -> void:
	if fr:
		fr.salva(k, v)

func carica(k: String) -> String:
	if fr:
		var s = fr.carica(k)
		return "" if s == null else str(s)
	return ""
