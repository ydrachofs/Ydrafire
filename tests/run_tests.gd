extends SceneTree

func _init() -> void:
	var scene: PackedScene = load("res://scenes/main.tscn")
	var game = scene.instantiate()
	root.add_child(game)
	await process_frame
	await process_frame
	var failures: Array[String] = []
	if game.enemies.size() < 10: failures.append("inimigos+chefao")
	if game.pickups.size() < 39: failures.append("colecionaveis")
	if game.WORLDS.size() != 5: failures.append("5 mundos")
	if game.moving_platforms.size() < 2: failures.append("plataformas moveis")
	game._save_progress()
	game.total_coins = 999
	game._load_progress()
	if game.total_coins == 999: failures.append("save/load")
	game._menu_action("creditos")
	if game.overlay == null: failures.append("overlay creditos")
	game._show_world_select()
	if game.overlay == null: failures.append("selecao de mundo")
	game.state = "playing"
	game._end_game(true)
	if game.state != "win": failures.append("vitoria")
	if game.unlocked_worlds < 2: failures.append("desbloqueio")
	if failures.is_empty():
		print("TESTES OK: inimigos=", game.enemies.size(), " itens=", game.pickups.size(), " mundos=5")
	else:
		printerr("TESTES FALHARAM: ", failures)
	quit(0 if failures.is_empty() else 1)
