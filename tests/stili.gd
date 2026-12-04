extends SceneTree
## Come gioca davvero ogni personaggio IA: godot --headless --path . -s tests/stili.gd
const Main = preload("res://scripts/main.gd")
func _init() -> void:
	for variante in ["base", "vengeance"]:
		var st := {}
		for n in Main.NOMI_IA:
			st[n] = {"round": 0, "sballa": 0, "punti": 0, "vinte": 0, "flip7": 0, "carte": 0}
		var partite := 500
		for i in partite:
			var m := Motore.new()
			m.rng.seed = i + 1
			var gg: Array = []
			for k in 10:
				var j := (k + i) % 10
				gg.append({"nome": Main.NOMI_IA[j], "tipo": "ia", "stile": Main.STILI_IA[j], "car": Main.CARATTERI[j]})
			m.nuova_partita(gg, {"variante": variante})
			m.evento.connect(func(e):
				if e.t == "sballa": st[m.g[e.p].nome].sballa += 1
				elif e.t == "flip7": st[m.g[e.p].nome].flip7 += 1
				elif e.t == "fine_round":
					for p in m.g.size():
						var s: Dictionary = st[m.g[p].nome]
						s.round += 1
						s.punti += e.punti[p]
						s.carte += m.g[p].linea.size())
			await m.gioca()
			st[m.g[m.vincitore].nome].vinte += 1
		print("== ", variante)
		for s in st:
			var d: Dictionary = st[s]
			print("%-16s sballa %4.1f%%  punti/round %5.2f  numeri/round %4.2f  flip7 %4.2f%%  vittorie %4.1f%%" % [s, 100.0 * d.sballa / d.round, float(d.punti) / d.round, float(d.carte) / d.round, 100.0 * d.flip7 / d.round, 100.0 * d.vinte / partite])
	quit()
