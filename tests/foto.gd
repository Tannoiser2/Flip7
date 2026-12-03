extends SceneTree
## Schermate del tabellone per controllare l'impaginazione:
## xvfb-run godot --path . --resolution 1920x1080 -s tests/foto.gd -- prova=6 vel=0.3 foto=build/foto/a.png dopo=6 [opz=variante:vengeance]
func _init() -> void:
	var par := {}
	for a in OS.get_cmdline_user_args():
		var kv := a.split("=")
		par[kv[0]] = kv[1] if kv.size() > 1 else ""
	var scena = load("res://scenes/main.tscn").instantiate()
	root.add_child(scena)
	await create_timer(0.2).timeout
	if par.has("opz"):
		for c in str(par.opz).split(","):
			var kv := c.split(":")
			scena._opzione(kv[0], int(kv[1]) if kv[1].is_valid_int() else kv[1])
	var quante := int(par.get("quante", 1))
	for i in quante:
		await create_timer(float(par.get("dopo", 3))).timeout
		await RenderingServer.frame_post_draw
		var f: String = par.get("foto", "build/foto/foto.png")
		if quante > 1:
			f = f.replace(".png", "_%d.png" % i)
		DirAccess.make_dir_recursive_absolute(f.get_base_dir())
		root.get_texture().get_image().save_png(f)
		print("salvata ", f)
	quit()
