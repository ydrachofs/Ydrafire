extends Node3D
## Ydrafire: Reino de Cinzas — aventura 3D estilo PS1, feita para celular.
## Colete os 12 Cristais de Fogo, derrote as Sombras e acenda o Portal.

const ARENA := 34.0
const TOTAL_CRYSTALS := 12

var state := "title" # title | loading | playing | paused | win | lose
var player: CharacterBody3D
var camera: Camera3D
var cam_yaw := 0.0
var cam_pitch := -0.42
var velocity_y := 0.0
var hp := 100.0
var score := 0
var crystals := 0
var time_left := 240.0
var attack_cooldown := 0.0
var hurt_cooldown := 0.0
var sword: MeshInstance3D
var sword_swing := 0.0
var enemies: Array = []
var pickups: Array = []
var torches: Array = []
var portal: MeshInstance3D
var portal_light: OmniLight3D
var rng := RandomNumberGenerator.new()

var ui: CanvasLayer
var title_screen: Control
var loading_screen: Control
var hud: Control
var end_screen: Control
var load_bar: ProgressBar
var load_label: Label
var hp_bar: ProgressBar
var boss_bar: ProgressBar
var boss_label: Label
var boss_intro_done := false
var intro_time := 0.0
var intro_label: Label
var intro_screen: Control
const INTRO_LINES := [
	"Ha muito tempo, os cinco reinos viviam em paz...",
	"protegidos pelos Cristais de Fogo do Ydrafire.",
	"Ate que as Sombras despertaram e roubaram os cristais.",
	"Um jovem cavaleiro foi escolhido para recupera-los.",
	"A jornada comeca agora. Boa sorte, cavaleiro!",
]
var boss_max_hp := 10
var info_label: Label
var message_label: Label
var joy_base: Control
var joy_knob: Control
var joy_vector := Vector2.ZERO
var joy_touch := -1
var look_touch := -1
var look_last := Vector2.ZERO
var jump_queued := false
var attack_queued := false
var load_progress := 0.0
var coins := 0
var total_coins := 0
var jumps := 0
var running := false
var crouching := false
var swimming := false
var climbing := false
var water_center := Vector3(-20, 0, -6)
var climb_zones: Array = []
var switches: Array = []
var gates: Array = []
var chests: Array = []
var rare_items: Array[String] = []
var flyers: Array = []
var traps: Array = []
var achievements: Array[String] = []
var sensitivity := 1.0
var volume := 0.8
var world_name := "Castelo Sombrio"
var world_index := 4
const WORLDS := [
	{"name": "Pradaria Colorida", "sky": Color(0.35, 0.65, 0.95), "ground": Color(0.25, 0.62, 0.28), "wall": Color(0.45, 0.38, 0.28), "fog": Color(0.65, 0.80, 0.95), "crystals": 8, "time": 300.0, "enemy_hp": 2, "boss_hp": 6},
	{"name": "Reino do Deserto", "sky": Color(0.98, 0.72, 0.38), "ground": Color(0.85, 0.66, 0.38), "wall": Color(0.72, 0.55, 0.34), "fog": Color(0.95, 0.78, 0.55), "crystals": 10, "time": 280.0, "enemy_hp": 3, "boss_hp": 8},
	{"name": "Floresta Misteriosa", "sky": Color(0.08, 0.28, 0.22), "ground": Color(0.12, 0.38, 0.20), "wall": Color(0.20, 0.30, 0.20), "fog": Color(0.16, 0.38, 0.30), "crystals": 10, "time": 270.0, "enemy_hp": 3, "boss_hp": 9},
	{"name": "Ilhas Celestiais", "sky": Color(0.45, 0.55, 0.95), "ground": Color(0.55, 0.62, 0.78), "wall": Color(0.62, 0.66, 0.82), "fog": Color(0.70, 0.78, 1.0), "crystals": 12, "time": 260.0, "enemy_hp": 4, "boss_hp": 11},
	{"name": "Castelo Sombrio", "sky": Color(0.04, 0.02, 0.10), "ground": Color(0.16, 0.15, 0.22), "wall": Color(0.23, 0.20, 0.30), "fog": Color(0.10, 0.05, 0.18), "crystals": 12, "time": 240.0, "enemy_hp": 3, "boss_hp": 10},
]
var unlocked_worlds := 1
var stars := 0
var keys := 0
var checkpoint := Vector3(0, 1.2, 22)
var moving_platforms: Array = []
var audio_players: Array = []
var boss: Dictionary = {}
var npc_pos := Vector3(6, 0, 18)
var dialog_open := false
var overlay: Control
var overlay_label: Label

func _ready() -> void:
	rng.randomize()
	DisplayServer.screen_set_orientation(DisplayServer.SCREEN_LANDSCAPE)
	get_tree().root.size_changed.connect(_auto_fit)
	_load_progress()
	var w: Dictionary = WORLDS[world_index]
	world_name = w.name
	time_left = float(w.time)
	_build_environment()
	_build_world()
	_build_player()
	_build_enemies()
	_build_pickups()
	_build_ui()
	_start_music()
	_auto_fit()
	_show_intro()

func _auto_fit() -> void:
	# Enquadra o jogo automaticamente em qualquer tela/orientacao.
	var vp := get_viewport().get_visible_rect().size
	var aspect := vp.x / maxf(vp.y, 1.0)
	if camera:
		camera.fov = 68.0 if aspect >= 1.4 else clampf(92.0 - aspect * 14.0, 68.0, 88.0)
	if ui:
		var s := clampf(minf(vp.x / 1280.0, vp.y / 720.0), 0.62, 1.25)
		ui.scale = Vector2(s, s) if aspect < 1.2 else Vector2.ONE

func _save_progress() -> void:
	var cfg := ConfigFile.new()
	cfg.set_value("progresso", "moedas", total_coins)
	cfg.set_value("progresso", "cristais", crystals)
	cfg.set_value("progresso", "mundos", unlocked_worlds)
	cfg.set_value("progresso", "estrelas", stars)
	cfg.set_value("progresso", "mundo", world_index)
	cfg.set_value("config", "sensibilidade", sensitivity)
	cfg.set_value("config", "volume", volume)
	cfg.save("user://ydrafire_save.cfg")

func _load_progress() -> void:
	var cfg := ConfigFile.new()
	if cfg.load("user://ydrafire_save.cfg") == OK:
		total_coins = int(cfg.get_value("progresso", "moedas", 0))
		unlocked_worlds = int(cfg.get_value("progresso", "mundos", 1))
		stars = int(cfg.get_value("progresso", "estrelas", 0))
		world_index = clampi(int(cfg.get_value("progresso", "mundo", 4)), 0, 4)
		sensitivity = float(cfg.get_value("config", "sensibilidade", 1.0))
		volume = float(cfg.get_value("config", "volume", 0.8))

# ------------------------------------------------------------------ mundo
var _tex_cache := {}

func _texture(base: Color) -> ImageTexture:
	var key := base.to_html()
	if _tex_cache.has(key):
		return _tex_cache[key]
	var img := Image.create(64, 64, false, Image.FORMAT_RGB8)
	for y in range(64):
		for x in range(64):
			var n := rng.randf_range(-0.10, 0.10)
			var brick := 0.78 if (y % 16 == 0 or (x + (y / 16) * 16) % 32 == 0) else 1.0
			var c := base * brick
			img.set_pixel(x, y, Color(clampf(c.r + n, 0, 1), clampf(c.g + n, 0, 1), clampf(c.b + n, 0, 1)))
	var tex := ImageTexture.create_from_image(img)
	_tex_cache[key] = tex
	return tex

func _mat(color: Color, rough := 0.9, emission := 0.0) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = Color.WHITE
	m.albedo_texture = _texture(color)
	m.texture_filter = BaseMaterial3D.TEXTURE_FILTER_NEAREST_WITH_MIPMAPS
	m.uv1_scale = Vector3(2, 2, 2)
	m.roughness = rough
	m.shading_mode = BaseMaterial3D.SHADING_MODE_PER_PIXEL
	if emission > 0.0:
		m.emission_enabled = true
		m.emission = color
		m.emission_energy_multiplier = emission
	return m

func _box(parent: Node, pos: Vector3, size: Vector3, color: Color, emission := 0.0) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var mesh := BoxMesh.new()
	mesh.size = size
	mesh.material = _mat(color, 0.9, emission)
	mi.mesh = mesh
	mi.position = pos
	parent.add_child(mi)
	return mi

func _solid(pos: Vector3, size: Vector3, color: Color) -> StaticBody3D:
	var body := StaticBody3D.new()
	body.position = pos
	add_child(body)
	_box(body, Vector3.ZERO, size, color)
	var col := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size
	col.shape = shape
	body.add_child(col)
	return body

func _build_environment() -> void:
	var we := WorldEnvironment.new()
	var env := Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = WORLDS[world_index].sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.35, 0.30, 0.55)
	env.ambient_light_energy = 0.7
	env.fog_enabled = true
	env.fog_light_color = WORLDS[world_index].fog
	env.fog_density = 0.012
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	env.glow_enabled = true
	we.environment = env
	add_child(we)
	var moon := DirectionalLight3D.new()
	moon.rotation_degrees = Vector3(-52, -35, 0)
	moon.light_color = Color(0.75, 0.80, 1.0)
	moon.light_energy = 0.9
	moon.shadow_enabled = true
	add_child(moon)

func _build_world() -> void:
	# Chão de pedra em blocos (visual retrô facetado)
	for x in range(-8, 9):
		for z in range(-8, 9):
			var gc: Color = WORLDS[world_index].ground
			if (x + z) % 2 == 0:
				gc = gc.lightened(0.10)
			_box(self, Vector3(x * 4.4, -0.5, z * 4.4), Vector3(4.4, 1, 4.4), gc)
	_solid(Vector3(0, -1.2, 0), Vector3(ARENA * 2 + 8, 1, ARENA * 2 + 8), Color(0.1, 0.1, 0.14))
	# Muralhas do castelo
	var wall: Color = WORLDS[world_index].wall
	for side in range(4):
		var rot := float(side) * PI / 2.0
		var dir := Vector3(sin(rot), 0, cos(rot))
		var wall_body := _solid(dir * ARENA + Vector3(0, 3, 0),
			Vector3(ARENA * 2, 6, 2) if side % 2 == 0 else Vector3(2, 6, ARENA * 2), wall)
		for i in range(-6, 7):
			var local := Vector3(i * 5.0, 3.6, 0) if side % 2 == 0 else Vector3(0, 3.6, i * 5.0)
			_box(wall_body, local, Vector3(2.2, 1.4, 2.2), wall.lightened(0.12))
	# Torres nos cantos com telhado cônico
	for sx in [-1, 1]:
		for sz in [-1, 1]:
			var tower := _solid(Vector3(sx * ARENA, 6, sz * ARENA), Vector3(6, 12, 6), wall.darkened(0.1))
			var roof := MeshInstance3D.new()
			var cone := CylinderMesh.new()
			cone.top_radius = 0.2
			cone.bottom_radius = 5.0
			cone.height = 5.0
			cone.radial_segments = 8
			cone.material = _mat(Color(0.45, 0.10, 0.28))
			roof.mesh = cone
			roof.position = Vector3(0, 8.5, 0)
			tower.add_child(roof)
			_add_torch(Vector3(sx * (ARENA - 3.4), 4.2, sz * (ARENA - 3.4)))
	# Pilares, caixas e ruínas para cobertura
	var spots := [Vector3(-16, 0, -12), Vector3(16, 0, -12), Vector3(-16, 0, 14),
		Vector3(16, 0, 14), Vector3(0, 0, -20), Vector3(-24, 0, 2), Vector3(24, 0, 2)]
	for p in spots:
		_solid(p + Vector3(0, 2.5, 0), Vector3(2.4, 5, 2.4), Color(0.30, 0.26, 0.38))
		_box(self, p + Vector3(0, 5.4, 0), Vector3(3.2, 0.8, 3.2), Color(0.38, 0.32, 0.46))
		_add_torch(p + Vector3(0, 6.4, 0))
	for i in range(14):
		var p := Vector3(rng.randf_range(-28, 28), 0.7, rng.randf_range(-28, 28))
		if p.length() > 7.0:
			_solid(p, Vector3(1.4, 1.4, 1.4), Color(0.42, 0.28, 0.16))
	# Árvores mortas low-poly
	for i in range(10):
		var p := Vector3(rng.randf_range(-30, 30), 0, rng.randf_range(-30, 30))
		if p.length() < 9.0:
			continue
		var trunk := MeshInstance3D.new()
		var cyl := CylinderMesh.new()
		cyl.top_radius = 0.18
		cyl.bottom_radius = 0.42
		cyl.height = 4.4
		cyl.radial_segments = 6
		cyl.material = _mat(Color(0.16, 0.10, 0.08))
		trunk.mesh = cyl
		trunk.position = p + Vector3(0, 2.2, 0)
		trunk.rotation_degrees.z = rng.randf_range(-7, 7)
		add_child(trunk)
	# Portal de fogo no centro-norte
	portal = MeshInstance3D.new()
	var torus := TorusMesh.new()
	torus.inner_radius = 2.6
	torus.outer_radius = 3.3
	torus.rings = 24
	torus.ring_segments = 8
	torus.material = _mat(Color(1.0, 0.42, 0.10), 0.4, 1.6)
	portal.mesh = torus
	portal.position = Vector3(0, 3.6, -27)
	add_child(portal)
	portal_light = OmniLight3D.new()
	portal_light.light_color = Color(1.0, 0.45, 0.12)
	portal_light.light_energy = 2.2
	portal_light.omni_range = 16.0
	portal_light.position = portal.position
	add_child(portal_light)
	# Lua e estrelas
	_box(self, Vector3(-55, 42, -80), Vector3(9, 9, 1), Color(0.92, 0.94, 1.0), 1.2)
	for i in range(90):
		_box(self, Vector3(rng.randf_range(-90, 90), rng.randf_range(28, 65), rng.randf_range(-95, -60)),
			Vector3(0.35, 0.35, 0.35), Color.WHITE, 1.0)

func _add_torch(pos: Vector3) -> void:
	var flame := _box(self, pos, Vector3(0.55, 0.9, 0.55), Color(1.0, 0.55, 0.12), 2.4)
	var light := OmniLight3D.new()
	light.light_color = Color(1.0, 0.55, 0.18)
	light.light_energy = 1.5
	light.omni_range = 11.0
	light.position = pos + Vector3(0, 0.5, 0)
	add_child(light)
	torches.append({"flame": flame, "light": light, "phase": rng.randf() * 10.0})

# ------------------------------------------------------------------ atores
func _build_player() -> void:
	player = CharacterBody3D.new()
	player.position = Vector3(0, 1.2, 22)
	add_child(player)
	var col := CollisionShape3D.new()
	var cap := CapsuleShape3D.new()
	cap.radius = 0.55
	cap.height = 1.9
	col.shape = cap
	col.position.y = 0.95
	player.add_child(col)
	# Cavaleiro low-poly: pernas, torso, capa, elmo com pluma, escudo e espada
	_box(player, Vector3(-0.28, 0.45, 0), Vector3(0.42, 0.9, 0.5), Color(0.16, 0.16, 0.24))
	_box(player, Vector3(0.28, 0.45, 0), Vector3(0.42, 0.9, 0.5), Color(0.16, 0.16, 0.24))
	_box(player, Vector3(0, 1.35, 0), Vector3(1.05, 1.0, 0.62), Color(0.55, 0.58, 0.68))
	_box(player, Vector3(0, 1.42, -0.34), Vector3(0.7, 0.7, 0.08), Color(0.85, 0.25, 0.10), 0.5)
	_box(player, Vector3(0, 1.30, 0.42), Vector3(1.0, 1.5, 0.10), Color(0.55, 0.08, 0.16))
	_box(player, Vector3(-0.78, 1.35, 0), Vector3(0.38, 0.95, 0.45), Color(0.45, 0.48, 0.60))
	_box(player, Vector3(0.78, 1.35, 0), Vector3(0.38, 0.95, 0.45), Color(0.45, 0.48, 0.60))
	_box(player, Vector3(-1.02, 1.30, -0.15), Vector3(0.14, 1.15, 0.85), Color(0.72, 0.52, 0.14))
	_box(player, Vector3(0, 2.15, 0), Vector3(0.72, 0.72, 0.72), Color(0.62, 0.65, 0.74))
	_box(player, Vector3(0, 2.12, -0.38), Vector3(0.55, 0.14, 0.06), Color(0.05, 0.05, 0.08))
	_box(player, Vector3(0, 2.72, 0.10), Vector3(0.18, 0.55, 0.85), Color(0.95, 0.30, 0.08), 0.6)
	sword = _box(player, Vector3(1.05, 1.55, -0.75), Vector3(0.12, 0.12, 1.7), Color(0.85, 0.90, 1.0), 0.8)
	_box(player, Vector3(1.05, 1.55, 0.05), Vector3(0.42, 0.10, 0.10), Color(0.72, 0.52, 0.14))
	camera = Camera3D.new()
	camera.fov = 68.0
	add_child(camera)

func _build_enemies() -> void:
	var starts := [Vector3(-20, 1, -18), Vector3(20, 1, -18), Vector3(-24, 1, 10),
		Vector3(24, 1, 10), Vector3(0, 1, -8), Vector3(-10, 1, 24), Vector3(12, 1, 26),
		Vector3(-28, 1, -26), Vector3(28, 1, -26)]
	for start in starts:
		var e := CharacterBody3D.new()
		e.position = start
		add_child(e)
		var col := CollisionShape3D.new()
		var cap := CapsuleShape3D.new()
		cap.radius = 0.6
		cap.height = 1.7
		col.shape = cap
		col.position.y = 0.85
		e.add_child(col)
		_box(e, Vector3(0, 0.95, 0), Vector3(1.15, 1.5, 0.7), Color(0.08, 0.05, 0.16))
		_box(e, Vector3(0, 2.0, 0), Vector3(0.78, 0.78, 0.78), Color(0.12, 0.08, 0.24))
		_box(e, Vector3(-0.20, 2.05, -0.41), Vector3(0.16, 0.10, 0.05), Color(1, 0.15, 0.1), 2.5)
		_box(e, Vector3(0.20, 2.05, -0.41), Vector3(0.16, 0.10, 0.05), Color(1, 0.15, 0.1), 2.5)
		_box(e, Vector3(-0.45, 2.55, 0), Vector3(0.16, 0.6, 0.16), Color(0.20, 0.12, 0.34))
		_box(e, Vector3(0.45, 2.55, 0), Vector3(0.16, 0.6, 0.16), Color(0.20, 0.12, 0.34))
		_box(e, Vector3(-0.85, 1.15, 0), Vector3(0.34, 1.25, 0.4), Color(0.10, 0.06, 0.20))
		_box(e, Vector3(0.85, 1.15, 0), Vector3(0.34, 1.25, 0.4), Color(0.10, 0.06, 0.20))
		enemies.append({"body": e, "hp": int(WORLDS[world_index].enemy_hp), "speed": rng.randf_range(2.2, 3.4),
			"phase": rng.randf() * 10.0, "dead": false})

func _build_pickups() -> void:
	var spots := [Vector3(-26, 1.4, -26), Vector3(26, 1.4, -26), Vector3(-28, 1.4, 0),
		Vector3(28, 1.4, 0), Vector3(-14, 1.4, -22), Vector3(14, 1.4, -22),
		Vector3(-20, 1.4, 22), Vector3(20, 1.4, 22), Vector3(0, 1.4, 8),
		Vector3(-8, 1.4, -4), Vector3(8, 1.4, -4), Vector3(0, 1.4, -16)]
	for p in spots:
		var gem := MeshInstance3D.new()
		var prism := PrismMesh.new()
		prism.size = Vector3(0.8, 1.5, 0.8)
		prism.material = _mat(Color(1.0, 0.45, 0.08), 0.25, 2.2)
		gem.mesh = prism
		gem.position = p
		add_child(gem)
		var light := OmniLight3D.new()
		light.light_color = Color(1.0, 0.5, 0.15)
		light.light_energy = 1.1
		light.omni_range = 6.0
		light.position = p
		add_child(light)
		pickups.append({"mesh": gem, "light": light, "taken": false, "base_y": p.y, "kind": "cristal"})
	# Moedas douradas colecionaveis
	for i in range(24):
		var mp := Vector3(rng.randf_range(-29, 29), 1.0, rng.randf_range(-29, 29))
		var coin := MeshInstance3D.new()
		var cyl := CylinderMesh.new()
		cyl.top_radius = 0.45
		cyl.bottom_radius = 0.45
		cyl.height = 0.14
		cyl.radial_segments = 14
		cyl.material = _mat(Color(1.0, 0.80, 0.15), 0.3, 1.4)
		coin.mesh = cyl
		coin.rotation_degrees.x = 90
		coin.position = mp
		add_child(coin)
		pickups.append({"mesh": coin, "light": null, "taken": false, "base_y": mp.y, "kind": "moeda"})
	# Plataformas de plataforma 3D (fixas e moveis) com recompensas no topo
	var plat_spots := [Vector3(-10, 2.2, 6), Vector3(-6, 3.6, 2), Vector3(-2, 5.0, -2),
		Vector3(10, 2.2, 6), Vector3(6, 3.6, 2), Vector3(2, 5.0, -2), Vector3(0, 6.4, -8)]
	for i in range(plat_spots.size()):
		var pp: Vector3 = plat_spots[i]
		var plat := _solid(pp, Vector3(3.4, 0.6, 3.4), Color(0.48, 0.36, 0.22))
		if i % 3 == 2:
			moving_platforms.append({"body": plat, "base": pp, "phase": float(i)})
	# Chave dourada, coracao de vida e estrela secreta
	_box(self, Vector3(0, 7.6, -8), Vector3(0.28, 1.1, 0.28), Color(1, 0.85, 0.2), 2.0)
	pickups.append({"mesh": get_child(get_child_count() - 1), "light": null, "taken": false, "base_y": 7.6, "kind": "chave"})
	_box(self, Vector3(-18, 1.3, 18), Vector3(0.85, 0.85, 0.4), Color(0.95, 0.18, 0.28), 1.6)
	pickups.append({"mesh": get_child(get_child_count() - 1), "light": null, "taken": false, "base_y": 1.3, "kind": "coracao"})
	_box(self, Vector3(18, 1.5, -18), Vector3(0.9, 0.9, 0.25), Color(1, 0.92, 0.35), 2.2)
	pickups.append({"mesh": get_child(get_child_count() - 1), "light": null, "taken": false, "base_y": 1.5, "kind": "estrela"})
	# Lago para nadar (canto oeste) com superficie animada
	var water := MeshInstance3D.new()
	var wmesh := BoxMesh.new()
	wmesh.size = Vector3(15, 0.35, 15)
	var wmat := StandardMaterial3D.new()
	wmat.albedo_color = Color(0.10, 0.45, 0.85, 0.72)
	wmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	wmat.emission_enabled = true
	wmat.emission = Color(0.05, 0.25, 0.55)
	wmat.emission_energy_multiplier = 0.7
	wmesh.material = wmat
	water.mesh = wmesh
	water.position = water_center + Vector3(0, 0.55, 0)
	water.name = "Lago"
	add_child(water)
	_box(self, water_center + Vector3(0, 0.18, 0), Vector3(16.5, 0.4, 16.5), Color(0.55, 0.48, 0.34))
	# Vinhas escalaveis nas torres leste/oeste
	for vx in [-30.5, 30.5]:
		for i in range(9):
			_box(self, Vector3(vx, 1.2 + i * 1.15, 24), Vector3(0.55, 1.1, 0.35), Color(0.16, 0.55, 0.22), 0.4)
		climb_zones.append(Vector3(vx, 0, 24))
	# Portao trancado guardando o portal (abre com a Chave Dourada)
	var gate := _solid(Vector3(0, 2.6, -22.5), Vector3(7, 5.2, 0.7), Color(0.32, 0.26, 0.16))
	for gx in range(-3, 4):
		_box(gate, Vector3(gx * 1.0, 0, -0.45), Vector3(0.28, 5.2, 0.18), Color(0.55, 0.48, 0.30))
	_box(gate, Vector3(0, 0.4, -0.55), Vector3(1.1, 1.4, 0.25), Color(1, 0.85, 0.2), 1.8)
	gates.append({"body": gate, "open": false, "needs_key": true, "base_y": 2.6})
	# Interruptor de pressao que abre portao lateral com tesouro
	_box(self, Vector3(14, 0.25, 14), Vector3(2.2, 0.5, 2.2), Color(0.75, 0.22, 0.18), 1.2)
	switches.append({"pos": Vector3(14, 0, 14), "pressed": false})
	var gate2 := _solid(Vector3(24, 2.2, 8), Vector3(0.7, 4.4, 6), Color(0.30, 0.34, 0.42))
	gates.append({"body": gate2, "open": false, "needs_key": false, "base_y": 2.2})
	_solid(Vector3(24, 1.6, 4.6), Vector3(0.7, 3.2, 0.7), Color(0.30, 0.34, 0.42))
	_solid(Vector3(24, 1.6, 11.4), Vector3(0.7, 3.2, 0.7), Color(0.30, 0.34, 0.42))
	# Baus de tesouro com itens raros (abrir com USAR)
	var chest_data := [
		[Vector3(27, 0, 8), "Espada de Fogo", 300],
		[Vector3(-27, 0, 26), "Amuleto do Guardiao", 250],
		[Vector3(0, 0, 28), "Botas do Vento", 200],
	]
	for cd in chest_data:
		var cp: Vector3 = cd[0]
		var chest := Node3D.new()
		chest.position = cp
		add_child(chest)
		_box(chest, Vector3(0, 0.55, 0), Vector3(1.7, 1.1, 1.2), Color(0.42, 0.26, 0.12))
		var lid := _box(chest, Vector3(0, 1.25, -0.15), Vector3(1.8, 0.45, 1.3), Color(0.55, 0.34, 0.16))
		_box(chest, Vector3(0, 0.95, -0.65), Vector3(0.4, 0.55, 0.12), Color(1, 0.85, 0.2), 1.6)
		chests.append({"pos": cp, "lid": lid, "item": cd[1], "points": cd[2], "open": false})
	# Morcegos das Sombras (voadores que mergulham)
	for i in range(4):
		var bat := Node3D.new()
		bat.position = Vector3(rng.randf_range(-22, 22), 7.5, rng.randf_range(-22, 10))
		add_child(bat)
		_box(bat, Vector3.ZERO, Vector3(0.7, 0.7, 0.9), Color(0.14, 0.08, 0.22))
		_box(bat, Vector3(-0.18, 0.12, -0.47), Vector3(0.14, 0.14, 0.05), Color(1, 0.15, 0.1), 2.6)
		_box(bat, Vector3(0.18, 0.12, -0.47), Vector3(0.14, 0.14, 0.05), Color(1, 0.15, 0.1), 2.6)
		var wl := _box(bat, Vector3(-0.95, 0.15, 0), Vector3(1.3, 0.08, 0.75), Color(0.24, 0.12, 0.38))
		var wr := _box(bat, Vector3(0.95, 0.15, 0), Vector3(1.3, 0.08, 0.75), Color(0.24, 0.12, 0.38))
		flyers.append({"body": bat, "wl": wl, "wr": wr, "hp": 2, "phase": rng.randf() * 10.0, "dead": false, "cool": 0.0})
	# Armadilhas de espinhos
	for tp in [Vector3(-8, 0, 16), Vector3(8, 0, -12), Vector3(-16, 0, -18), Vector3(16, 0, 20)]:
		_box(self, tp + Vector3(0, 0.15, 0), Vector3(3.4, 0.3, 3.4), Color(0.30, 0.28, 0.34))
		for sx in range(-1, 2):
			for sz in range(-1, 2):
				var spike := MeshInstance3D.new()
				var cone := CylinderMesh.new()
				cone.top_radius = 0.02
				cone.bottom_radius = 0.30
				cone.height = 1.15
				cone.radial_segments = 6
				cone.material = _mat(Color(0.75, 0.78, 0.85), 0.35)
				spike.mesh = cone
				spike.position = tp + Vector3(sx * 1.05, 0.85, sz * 1.05)
				add_child(spike)
		traps.append(tp)
	# NPC guardiao com dialogo
	_box(self, npc_pos + Vector3(0, 0.8, 0), Vector3(0.9, 1.6, 0.6), Color(0.15, 0.45, 0.35))
	_box(self, npc_pos + Vector3(0, 2.0, 0), Vector3(0.65, 0.65, 0.65), Color(0.92, 0.72, 0.55))
	_box(self, npc_pos + Vector3(0, 2.55, 0), Vector3(1.15, 0.16, 1.15), Color(0.55, 0.38, 0.14))
	_box(self, npc_pos + Vector3(0.65, 1.5, 0), Vector3(0.10, 2.6, 0.10), Color(0.40, 0.26, 0.12))
	_box(self, npc_pos + Vector3(0.65, 2.95, 0), Vector3(0.34, 0.34, 0.34), Color(0.3, 0.9, 0.8), 2.0)
	# Chefao: Sombra Maior guardando o portal
	var b := CharacterBody3D.new()
	b.position = Vector3(0, 1, -21)
	b.scale = Vector3(1.9, 1.9, 1.9)
	add_child(b)
	var bcol := CollisionShape3D.new()
	var bcap := CapsuleShape3D.new()
	bcap.radius = 0.65
	bcap.height = 1.9
	bcol.shape = bcap
	bcol.position.y = 0.95
	b.add_child(bcol)
	_box(b, Vector3(0, 1.0, 0), Vector3(1.3, 1.7, 0.8), Color(0.16, 0.04, 0.22))
	_box(b, Vector3(0, 2.15, 0), Vector3(0.9, 0.9, 0.9), Color(0.22, 0.06, 0.32))
	_box(b, Vector3(-0.24, 2.2, -0.47), Vector3(0.2, 0.12, 0.05), Color(1, 0.1, 0.05), 3.0)
	_box(b, Vector3(0.24, 2.2, -0.47), Vector3(0.2, 0.12, 0.05), Color(1, 0.1, 0.05), 3.0)
	_box(b, Vector3(-0.55, 2.85, 0), Vector3(0.18, 0.8, 0.18), Color(0.35, 0.12, 0.45))
	_box(b, Vector3(0.55, 2.85, 0), Vector3(0.18, 0.8, 0.18), Color(0.35, 0.12, 0.45))
	boss_max_hp = int(WORLDS[world_index].boss_hp)
	boss = {"body": b, "hp": boss_max_hp, "speed": 2.6, "phase": 0.0, "dead": false}
	enemies.append(boss)

# ------------------------------------------------------------------ interface
func _style(bg: Color, border: Color, radius := 14, width := 2) -> StyleBoxFlat:
	var s := StyleBoxFlat.new()
	s.bg_color = bg
	s.border_color = border
	s.set_border_width_all(width)
	s.set_corner_radius_all(radius)
	s.content_margin_left = 18
	s.content_margin_right = 18
	s.content_margin_top = 10
	s.content_margin_bottom = 10
	return s

func _label(parent: Node, text: String, size: int, color := Color.WHITE) -> Label:
	var l := Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", color)
	l.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0.85))
	l.add_theme_constant_override("shadow_offset_x", 2)
	l.add_theme_constant_override("shadow_offset_y", 2)
	parent.add_child(l)
	return l

func _button(parent: Node, text: String, size := 30) -> Button:
	var b := Button.new()
	b.text = text
	b.custom_minimum_size = Vector2(340, 68)
	b.add_theme_font_size_override("font_size", size)
	b.add_theme_color_override("font_color", Color(1, 0.92, 0.80))
	b.add_theme_stylebox_override("normal", _style(Color(0.30, 0.08, 0.05, 0.95), Color(1, 0.55, 0.15)))
	b.add_theme_stylebox_override("hover", _style(Color(0.48, 0.14, 0.06, 0.98), Color(1, 0.75, 0.25)))
	b.add_theme_stylebox_override("pressed", _style(Color(0.70, 0.22, 0.06, 1), Color(1, 0.85, 0.35)))
	parent.add_child(b)
	return b

func _full_screen(color: Color) -> Control:
	var c := Control.new()
	c.set_anchors_preset(Control.PRESET_FULL_RECT)
	var bg := ColorRect.new()
	bg.color = color
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	c.add_child(bg)
	ui.add_child(c)
	return c

func _center_box(parent: Control) -> VBoxContainer:
	var box := VBoxContainer.new()
	box.set_anchors_preset(Control.PRESET_CENTER)
	box.alignment = BoxContainer.ALIGNMENT_CENTER
	box.add_theme_constant_override("separation", 18)
	parent.add_child(box)
	return box

func _build_ui() -> void:
	ui = CanvasLayer.new()
	add_child(ui)
	# Tela de entrada
	title_screen = _full_screen(Color(0.03, 0.015, 0.07, 0.88))
	var tb := _center_box(title_screen)
	var title := _label(tb, "YDRAFIRE", 92, Color(1, 0.55, 0.14))
	title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var sub := _label(tb, "REINO DE CINZAS", 34, Color(0.95, 0.85, 0.70))
	sub.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var story := _label(tb, "Colete os 12 Cristais de Fogo, derrote as Sombras\ne atravesse o Portal antes que o tempo acabe.", 24, Color(0.82, 0.80, 0.95))
	story.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var play := _button(tb, "JOGAR", 36)
	play.pressed.connect(_start_loading)
	var row := HBoxContainer.new()
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	row.add_theme_constant_override("separation", 14)
	tb.add_child(row)
	for item in [["MUNDOS", "mundos"], ["MISSOES", "missoes"], ["LOJA", "loja"],
			["CONFIG", "config"], ["CREDITOS", "creditos"]]:
		var mb := _button(row, item[0], 22)
		mb.custom_minimum_size = Vector2(168, 56)
		var key: String = item[1]
		mb.pressed.connect(func() -> void: _menu_action(key))
	var how := _label(tb, "Joystick esquerdo move  •  arraste a tela para olhar\nBotões da direita: ATACAR e PULAR", 21, Color(0.65, 0.65, 0.80))
	how.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	# Tela de carregamento
	loading_screen = _full_screen(Color(0.02, 0.01, 0.05, 1))
	var lb := _center_box(loading_screen)
	var lt := _label(lb, "YDRAFIRE", 64, Color(1, 0.55, 0.14))
	lt.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	load_label = _label(lb, "Acendendo as tochas...", 26, Color(0.9, 0.85, 0.75))
	load_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	load_bar = ProgressBar.new()
	load_bar.custom_minimum_size = Vector2(560, 34)
	load_bar.max_value = 100
	load_bar.show_percentage = true
	load_bar.add_theme_stylebox_override("background", _style(Color(0.10, 0.08, 0.16), Color(0.45, 0.35, 0.60), 10))
	load_bar.add_theme_stylebox_override("fill", _style(Color(0.95, 0.42, 0.08), Color(1, 0.75, 0.25), 10, 0))
	lb.add_child(load_bar)
	loading_screen.visible = false
	# HUD
	hud = Control.new()
	hud.set_anchors_preset(Control.PRESET_FULL_RECT)
	hud.mouse_filter = Control.MOUSE_FILTER_IGNORE
	ui.add_child(hud)
	hp_bar = ProgressBar.new()
	hp_bar.position = Vector2(24, 22)
	hp_bar.size = Vector2(330, 30)
	hp_bar.max_value = 100
	hp_bar.value = 100
	hp_bar.show_percentage = false
	hp_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	boss_label = _label(hud, "SOMBRA MAIOR", 30, Color(1, 0.35, 0.30))
	boss_label.set_anchors_preset(Control.PRESET_CENTER_TOP)
	boss_label.position = Vector2(-220, 78)
	boss_label.size = Vector2(440, 40)
	boss_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	boss_label.visible = false
	boss_bar = ProgressBar.new()
	boss_bar.set_anchors_preset(Control.PRESET_CENTER_TOP)
	boss_bar.position = Vector2(-330, 120)
	boss_bar.size = Vector2(660, 26)
	boss_bar.show_percentage = false
	boss_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	boss_bar.visible = false
	hud.add_child(boss_bar)
	hp_bar.add_theme_stylebox_override("background", _style(Color(0.08, 0.05, 0.10, 0.85), Color(0.8, 0.75, 0.9), 9))
	hp_bar.add_theme_stylebox_override("fill", _style(Color(0.85, 0.16, 0.12), Color(1, 0.6, 0.3), 9, 0))
	hud.add_child(hp_bar)
	info_label = _label(hud, "", 27, Color(1, 0.90, 0.75))
	info_label.position = Vector2(24, 60)
	message_label = _label(hud, "", 30, Color(1, 0.75, 0.30))
	message_label.set_anchors_preset(Control.PRESET_CENTER_TOP)
	message_label.position = Vector2(-320, 26)
	message_label.size = Vector2(640, 44)
	message_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var pause := _button(hud, "II", 26)
	pause.custom_minimum_size = Vector2(64, 56)
	pause.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	pause.position = Vector2(-88, 20)
	pause.pressed.connect(_toggle_pause)
	# Joystick desenhado (sem emoji)
	joy_base = Panel.new()
	joy_base.size = Vector2(190, 190)
	joy_base.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
	joy_base.position = Vector2(36, -226)
	joy_base.add_theme_stylebox_override("panel", _style(Color(0.05, 0.04, 0.10, 0.55), Color(1, 1, 1, 0.45), 95, 3))
	hud.add_child(joy_base)
	joy_knob = Panel.new()
	joy_knob.size = Vector2(82, 82)
	joy_knob.position = Vector2(54, 54)
	joy_knob.add_theme_stylebox_override("panel", _style(Color(0.85, 0.35, 0.10, 0.85), Color(1, 0.85, 0.55, 0.95), 41, 3))
	joy_base.add_child(joy_knob)
	var atk := _button(hud, "ATACAR", 27)
	atk.custom_minimum_size = Vector2(168, 92)
	atk.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	atk.position = Vector2(-204, -228)
	atk.pressed.connect(func() -> void: attack_queued = true)
	var run := _button(hud, "CORRER", 24)
	run.custom_minimum_size = Vector2(150, 76)
	run.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	run.position = Vector2(-186, -330)
	run.toggle_mode = true
	run.toggled.connect(func(on: bool) -> void: running = on)
	var crouch := _button(hud, "AGACHAR", 22)
	crouch.custom_minimum_size = Vector2(150, 66)
	crouch.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	crouch.position = Vector2(-186, -412)
	crouch.toggle_mode = true
	crouch.toggled.connect(func(on: bool) -> void: crouching = on)
	var act := _button(hud, "USAR", 24)
	act.custom_minimum_size = Vector2(150, 66)
	act.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	act.position = Vector2(-352, -330)
	act.pressed.connect(func() -> void:
		var opened := false
		for c in chests:
			if not c.open and player.global_position.distance_to(c.pos) < 3.2:
				c.open = true
				opened = true
				(c.lid as Node3D).rotation_degrees.x = -68.0
				rare_items.append(c.item)
				score += int(c.points)
				total_coins += 15
				_play_tone(988.0, 0.3)
				_unlock_achievement("Cacador de Tesouros")
				_save_progress()
				_show_overlay("Item raro!", "Voce encontrou: %s\n+%d pontos e +15 moedas." % [c.item, int(c.points)])
				break
		if opened:
			pass
		elif player.global_position.distance_to(npc_pos) < 4.0:
			_show_overlay("Guardiao do Portal", "Missao: %d cristais, derrote a Sombra Maior\ne atravesse o Portal. Moedas: %d  Estrelas: %d" % [int(WORLDS[world_index].crystals), total_coins, stars])
		else:
			_message("Nada para usar aqui."))
	var jmp := _button(hud, "PULAR", 27)
	jmp.custom_minimum_size = Vector2(168, 92)
	jmp.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	jmp.position = Vector2(-388, -150)
	jmp.pressed.connect(func() -> void: jump_queued = true)
	hud.visible = false
	# Fim de jogo
	end_screen = _full_screen(Color(0.02, 0.01, 0.05, 0.90))
	end_screen.visible = false

func _show_title() -> void:
	state = "title"
	title_screen.visible = true
	loading_screen.visible = false
	hud.visible = false
	end_screen.visible = false

func _start_loading() -> void:
	state = "loading"
	load_progress = 0.0
	title_screen.visible = false
	loading_screen.visible = true

func _start_game() -> void:
	state = "playing"
	loading_screen.visible = false
	hud.visible = true
	_message("Colete os 12 Cristais de Fogo!")

func _toggle_pause() -> void:
	if state == "playing":
		state = "paused"
		_show_overlay("Pausa", "Objetivo: coletar %d Cristais e atravessar o Portal.\nCristais: %d  Moedas: %d  Estrelas: %d\n\nToque em II para continuar." % [int(WORLDS[world_index].crystals), crystals, total_coins, stars])
	elif state == "paused":
		state = "playing"
		_message("")

func _message(text: String) -> void:
	message_label.text = text

func _unlock_achievement(name: String) -> void:
	if name not in achievements:
		achievements.append(name)
		_message("Conquista: " + name)
		_play_tone(1046.0, 0.25)

func _end_game(won: bool) -> void:
	state = "win" if won else "lose"
	if won:
		_unlock_achievement("Guardiao do Portal")
		unlocked_worlds = maxi(unlocked_worlds, mini(world_index + 2, 5))
		_save_progress()
		_play_tone(660.0, 0.35)
	hud.visible = false
	for child in end_screen.get_children():
		if child is VBoxContainer:
			child.queue_free()
	var box := _center_box(end_screen)
	var t := _label(box, "VITÓRIA!" if won else "VOCÊ CAIU...", 72,
		Color(1, 0.70, 0.20) if won else Color(0.95, 0.30, 0.25))
	t.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var detail := _label(box, "O Portal de Fogo se abriu. O reino está a salvo." if won
		else "As Sombras venceram desta vez. Tente de novo, cavaleiro.", 26)
	detail.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var stats := _label(box, "Cristais: %d/%d    Pontos: %d" % [crystals, TOTAL_CRYSTALS, score], 28, Color(1, 0.9, 0.7))
	stats.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var again := _button(box, "JOGAR DE NOVO", 32)
	again.pressed.connect(func() -> void: get_tree().reload_current_scene())
	end_screen.visible = true

# ------------------------------------------------------------------ entrada
func _unhandled_input(event: InputEvent) -> void:
	if state != "playing":
		return
	var vp := get_viewport().get_visible_rect().size
	if event is InputEventScreenTouch:
		var t := event as InputEventScreenTouch
		if t.pressed and t.position.x < vp.x * 0.42 and t.position.y > vp.y * 0.45 and joy_touch == -1:
			joy_touch = t.index
			_update_joy(t.position)
		elif t.pressed and t.position.x > vp.x * 0.42 and look_touch == -1:
			look_touch = t.index
			look_last = t.position
		elif not t.pressed:
			if t.index == joy_touch:
				joy_touch = -1
				joy_vector = Vector2.ZERO
				joy_knob.position = Vector2(54, 54)
			if t.index == look_touch:
				look_touch = -1
	elif event is InputEventScreenDrag:
		var d := event as InputEventScreenDrag
		if d.index == joy_touch:
			_update_joy(d.position)
		elif d.index == look_touch:
			cam_yaw -= d.relative.x * 0.005 * sensitivity
			cam_pitch = clampf(cam_pitch - d.relative.y * 0.004, -1.05, 0.25)
	elif event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		if mb.pressed and mb.button_index == MOUSE_BUTTON_LEFT:
			attack_queued = true

func _update_joy(screen_pos: Vector2) -> void:
	var center := joy_base.global_position + Vector2(95, 95)
	var delta := screen_pos - center
	if delta.length() > 62.0:
		delta = delta.normalized() * 62.0
	joy_knob.position = Vector2(54, 54) + delta
	joy_vector = delta / 62.0

# ------------------------------------------------------------------ jogo
func _process(delta: float) -> void:
	var t := Time.get_ticks_msec() / 1000.0
	for torch in torches:
		var f := 0.85 + 0.30 * sin(t * 11.0 + torch.phase) + 0.12 * sin(t * 23.0 + torch.phase)
		(torch.light as OmniLight3D).light_energy = 1.5 * f
		(torch.flame as MeshInstance3D).scale = Vector3(f, 1.15 * f, f)
	portal.rotation.z += delta * 0.7
	portal_light.light_energy = 2.0 + 0.7 * sin(t * 3.2)
	for gem in pickups:
		if not gem.taken:
			var m := gem.mesh as MeshInstance3D
			m.rotation.y += delta * 2.4
			m.position.y = gem.base_y + 0.28 * sin(t * 2.6 + m.position.x)
	if state == "intro":
		intro_time += delta
		cam_yaw += delta * 0.22
		_update_camera(34.0 - intro_time * 0.8, 14.0 - intro_time * 0.35)
		var line := mini(int(intro_time / 3.2), INTRO_LINES.size() - 1)
		if intro_label:
			intro_label.text = INTRO_LINES[line]
		if intro_time >= 16.5:
			_end_intro()
		return
	if state == "title":
		cam_yaw += delta * 0.12
		_update_camera(26.0, 9.0)
		return
	if state == "loading":
		load_progress = minf(load_progress + delta * rng.randf_range(24.0, 42.0), 100.0)
		load_bar.value = load_progress
		load_label.text = "Acendendo as tochas..." if load_progress < 40.0 else \
			("Despertando as Sombras..." if load_progress < 75.0 else "Abrindo o Portal...")
		if load_progress >= 100.0:
			_start_game()
		return
	if state != "playing":
		return
	for mp in moving_platforms:
		(mp.body as Node3D).position = mp.base + Vector3(sin(t * 0.9 + mp.phase) * 2.6, 0, 0)
	if player.global_position.z < -10.0 and checkpoint.z > -10.0:
		checkpoint = Vector3(0, 1.2, -12)
		_message("Ponto de verificacao!")
	if player.global_position.y < -6.0:
		player.global_position = checkpoint
		hp -= 10.0
	for sw in switches:
		if not sw.pressed and player.global_position.distance_to(sw.pos) < 1.8:
			sw.pressed = true
			_play_tone(740.0, 0.2)
			_message("Interruptor ativado! Um portao se abriu.")
			if gates.size() > 1:
				gates[1].open = true
	for g in gates:
		if g.needs_key and not g.open and keys > 0 \
				and player.global_position.distance_to(Vector3(0, 1, -22.5)) < 4.5:
			g.open = true
			_play_tone(587.0, 0.3)
			_message("Chave Dourada usada! Portao do portal aberto.")
		if g.open:
			var gb := g.body as Node3D
			gb.position.y = lerpf(gb.position.y, g.base_y - 5.4, delta * 2.2)
	if boss and not boss.dead:
		var bd := player.global_position.distance_to((boss.body as Node3D).global_position)
		if bd < 16.0 and not boss_intro_done:
			boss_intro_done = true
			_play_tone(98.0, 0.7)
			_show_overlay("SOMBRA MAIOR", "O guardiao do portal despertou!\nDerrote a Sombra Maior para libertar o reino de %s." % world_name)
		var show_boss := bd < 20.0
		boss_bar.visible = show_boss
		boss_label.visible = show_boss
		boss_bar.max_value = boss_max_hp
		boss_bar.value = maxi(int(boss.hp), 0)
	else:
		boss_bar.visible = false
		boss_label.visible = false
	for f in flyers:
		if f.dead:
			continue
		var fb := f.body as Node3D
		var flap := sin(t * 14.0 + f.phase) * 38.0
		(f.wl as Node3D).rotation_degrees.z = flap
		(f.wr as Node3D).rotation_degrees.z = -flap
		var to_p := player.global_position + Vector3(0, 1.6, 0) - fb.global_position
		var dist := to_p.length()
		f.cool = maxf(f.cool - delta, 0.0)
		if dist < 15.0:
			fb.global_position += to_p.normalized() * delta * 5.2
			fb.look_at(player.global_position + Vector3(0, 1.6, 0))
			if dist < 1.7 and f.cool <= 0.0:
				f.cool = 1.4
				hp -= 9.0
				_message("O Morcego das Sombras te atingiu!")
				_play_tone(220.0, 0.18)
				if hp <= 0.0:
					_end_game(false)
		else:
			fb.global_position.y = 7.5 + sin(t * 1.8 + f.phase) * 0.8
			fb.rotation.y += delta * 0.7
	for tp in traps:
		if Vector2(player.global_position.x - tp.x, player.global_position.z - tp.z).length() < 1.7 \
				and player.global_position.y < 1.6:
			hp -= delta * 16.0
			if hp <= 0.0:
				_end_game(false)
	time_left -= delta
	attack_cooldown = maxf(attack_cooldown - delta, 0.0)
	hurt_cooldown = maxf(hurt_cooldown - delta, 0.0)
	_update_player(delta)
	_update_enemies(delta, t)
	_update_pickups()
	_update_camera(10.5, 4.6)
	hp_bar.value = hp
	var mins := int(maxf(time_left, 0.0)) / 60
	var secs := int(maxf(time_left, 0.0)) % 60
	info_label.text = "%s | Cristais %d/%d  Moedas %d  Pontos %d  Tempo %d:%02d" % [world_name, crystals, TOTAL_CRYSTALS, total_coins, score, mins, secs]
	if player.global_position.distance_to(npc_pos) < 3.2 and not dialog_open:
		dialog_open = true
		_show_overlay("Guardiao do Portal", "Cavaleiro, as Sombras roubaram os Cristais de Fogo.\nColete os 12, derrote a Sombra Maior no portal\ne atravesse antes que o tempo acabe. Boa sorte!")
	elif player.global_position.distance_to(npc_pos) > 5.0:
		dialog_open = false
	if hp <= 0.0 or time_left <= 0.0:
		_end_game(false)

func _update_camera(distance: float, height: float) -> void:
	var target := player.global_position + Vector3(0, 2.0, 0) if state != "title" else Vector3(0, 2, 0)
	var offset := Vector3(sin(cam_yaw) * cos(cam_pitch), -sin(cam_pitch) + height / distance,
		cos(cam_yaw) * cos(cam_pitch)) * distance
	camera.global_position = target + offset
	camera.look_at(target, Vector3.UP)

func _update_player(delta: float) -> void:
	var input := joy_vector
	if Input.is_key_pressed(KEY_W) or Input.is_key_pressed(KEY_UP):
		input.y -= 1.0
	if Input.is_key_pressed(KEY_S) or Input.is_key_pressed(KEY_DOWN):
		input.y += 1.0
	if Input.is_key_pressed(KEY_A) or Input.is_key_pressed(KEY_LEFT):
		input.x -= 1.0
	if Input.is_key_pressed(KEY_D) or Input.is_key_pressed(KEY_RIGHT):
		input.x += 1.0
	if Input.is_key_pressed(KEY_Q):
		cam_yaw += delta * 1.8
	if Input.is_key_pressed(KEY_E):
		cam_yaw -= delta * 1.8
	if Input.is_key_pressed(KEY_SPACE):
		jump_queued = true
	if Input.is_key_pressed(KEY_F):
		attack_queued = true
	var forward := Vector3(-sin(cam_yaw), 0, -cos(cam_yaw))
	var right := Vector3(cos(cam_yaw), 0, -sin(cam_yaw))
	var move := (right * input.x - forward * input.y)
	if move.length() > 1.0:
		move = move.normalized()
	var speed := (12.0 if running else 8.5) * (0.45 if crouching else 1.0) * (0.55 if swimming else 1.0)
	swimming = absf(player.global_position.x - water_center.x) < 7.5 \
		and absf(player.global_position.z - water_center.z) < 7.5 \
		and player.global_position.y < 1.6
	climbing = false
	for zone in climb_zones:
		if Vector2(player.global_position.x - zone.x, player.global_position.z - zone.z).length() < 2.4 \
				and absf(input.y) > 0.25:
			climbing = true
	if climbing:
		velocity_y = -input.y * 4.5
		_message("Escalando...")
	elif swimming:
		velocity_y = lerpf(velocity_y, 0.6 if jump_queued else -0.4, delta * 5.0)
		if player.global_position.y > 1.15:
			velocity_y = minf(velocity_y, 0.0)
	elif player.is_on_floor():
		velocity_y = -1.0
		jumps = 0
		if jump_queued:
			velocity_y = 9.5
			jumps = 1
			_play_tone(520.0, 0.12)
	else:
		velocity_y -= 24.0 * delta
		if jump_queued and jumps < 2:
			velocity_y = 8.5
			jumps = 2
			_message("Salto duplo!")
	jump_queued = false
	player.velocity = Vector3(move.x * speed, velocity_y, move.z * speed)
	player.scale.y = lerpf(player.scale.y, 0.62 if crouching else 1.0, delta * 10.0)
	player.move_and_slide()
	player.global_position.x = clampf(player.global_position.x, -ARENA + 1.5, ARENA - 1.5)
	player.global_position.z = clampf(player.global_position.z, -ARENA + 1.5, ARENA - 1.5)
	if move.length() > 0.12:
		var target_yaw := atan2(-move.x, -move.z)
		player.rotation.y = lerp_angle(player.rotation.y, target_yaw, delta * 12.0)
		player.position.y += absf(sin(Time.get_ticks_msec() / 90.0)) * 0.012
	if attack_queued and attack_cooldown <= 0.0:
		attack_cooldown = 0.45
		sword_swing = 1.0
		_do_attack()
	attack_queued = false
	if sword_swing > 0.0:
		sword_swing = maxf(sword_swing - delta * 3.2, 0.0)
		sword.rotation.y = -sin(sword_swing * PI) * 1.7
	else:
		sword.rotation.y = 0.0

func _do_attack() -> void:
	var facing := -player.global_transform.basis.z
	for enemy in enemies:
		if enemy.dead:
			continue
		var body := enemy.body as CharacterBody3D
		var to_enemy := body.global_position - player.global_position
		to_enemy.y = 0.0
		if to_enemy.length() < 3.4 and facing.dot(to_enemy.normalized()) > 0.25:
			enemy.hp -= 1
			body.global_position += to_enemy.normalized() * 1.6
			if enemy.hp <= 0:
				enemy.dead = true
				score += 150
				_message("Sombra derrotada! +150")
				var tw := create_tween()
				tw.tween_property(body, "scale", Vector3(0.01, 0.01, 0.01), 0.45)
				tw.tween_callback(body.queue_free)
			else:
				_message("Acertou a Sombra!")

func _update_enemies(delta: float, t: float) -> void:
	for enemy in enemies:
		if enemy.dead:
			continue
		var body := enemy.body as CharacterBody3D
		var to_player := player.global_position - body.global_position
		to_player.y = 0.0
		var dist := to_player.length()
		var dir := to_player.normalized()
		if dist > 18.0:
			dir = Vector3(sin(t * 0.6 + float(enemy.phase)), 0, cos(t * 0.6 + float(enemy.phase))) if dist > 0.01 else Vector3.ZERO
		var chase := dist < 26.0
		var vel: Vector3 = dir * float(enemy.speed) if chase and dist > 1.7 else Vector3.ZERO
		body.velocity = Vector3(vel.x, -6.0, vel.z)
		body.move_and_slide()
		body.global_position.x = clampf(body.global_position.x, -ARENA + 1.5, ARENA - 1.5)
		body.global_position.z = clampf(body.global_position.z, -ARENA + 1.5, ARENA - 1.5)
		if chase:
			body.rotation.y = lerp_angle(body.rotation.y, atan2(-dir.x, -dir.z), delta * 6.0)
		body.position.y += sin(t * 4.0 + enemy.phase) * 0.003
		if dist < 2.0 and hurt_cooldown <= 0.0:
			hurt_cooldown = 0.9
			hp -= 12.0
			_message("A Sombra te atingiu!")
			_play_tone(160.0, 0.22)
			player.global_position -= dir * 1.4

func _update_pickups() -> void:
	for gem in pickups:
		if gem.taken:
			continue
		var m := gem.mesh as MeshInstance3D
		if m.global_position.distance_to(player.global_position + Vector3(0, 1.2, 0)) < 2.1:
			gem.taken = true
			var kind: String = gem.get("kind", "cristal")
			if kind in ["chave", "coracao", "estrela"]:
				m.visible = false
				if kind == "chave":
					keys += 1
					score += 200
					_message("Chave Dourada! O portal esta aberto.")
				elif kind == "coracao":
					hp = minf(hp + 40.0, 100.0)
					_message("Vida restaurada!")
				else:
					stars += 1
					score += 300
					_message("Estrela secreta! Total: %d" % stars)
				_play_tone(880.0, 0.16)
				_save_progress()
				continue
			if kind == "moeda":
				coins += 1
				total_coins += 1
				score += 25
				m.visible = false
				_message("Moeda! Total: %d" % total_coins)
				if total_coins >= 10:
					_unlock_achievement("Colecionador")
				_play_tone(1320.0, 0.10)
				_save_progress()
				continue
			crystals += 1
			score += 100
			m.visible = false
			if gem.light:
				(gem.light as OmniLight3D).visible = false
			if crystals >= int(WORLDS[world_index].crystals):
				_message("Todos os cristais! Corra para o Portal!")
			else:
				_message("Cristal de Fogo %d/%d" % [crystals, TOTAL_CRYSTALS])
	if crystals >= int(WORLDS[world_index].crystals):
		var d := player.global_position.distance_to(Vector3(0, player.global_position.y, -27))
		if d < 3.6:
			score += int(time_left) * 5
			_end_game(true)


func _show_overlay(title: String, body: String) -> void:
	if overlay:
		overlay.queue_free()
	overlay = _full_screen(Color(0.02, 0.01, 0.06, 0.92))
	var box := _center_box(overlay)
	var t := _label(box, title, 46, Color(1, 0.65, 0.20))
	t.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	overlay_label = _label(box, body, 26, Color(0.92, 0.90, 0.98))
	overlay_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var close := _button(box, "FECHAR", 28)
	close.pressed.connect(func() -> void:
		overlay.queue_free()
		overlay = null)

func _menu_action(key: String) -> void:
	match key:
		"mundos":
			_show_world_select()
		"missoes":
			_show_overlay("Missoes", "Principal: coletar os 12 Cristais de Fogo.\nCombate: derrotar a Sombra Maior do portal.\nColeta: juntar moedas douradas pela arena.\nExploracao: falar com o Guardiao do Portal.\n\nInventario: %d moedas, %d estrelas, %d chaves.\nItens raros: %s\nConquistas: %s" % [total_coins, stars, keys, ", ".join(rare_items) if rare_items else "nenhum", ", ".join(achievements) if achievements else "nenhuma ainda"])
		"loja":
			if total_coins >= 50:
				total_coins -= 50
				_save_progress()
				_show_overlay("Loja do Reino", "Capa Carmesim comprada!\nMoedas restantes: %d" % total_coins)
			else:
				_show_overlay("Loja do Reino", "Moedas guardadas: %d\n\nCapa Carmesim — 50 moedas\nElmo Dourado — 120 moedas\nEspada de Fogo — 200 moedas\n\nColete moedas jogando. Ao abrir a loja com 50+, a capa e comprada." % total_coins)
		"config":
			sensitivity = 1.5 if sensitivity < 1.4 else 0.7
			_save_progress()
			_show_overlay("Configuracoes", "Sensibilidade da camera: %.1f\nVolume: %d%%\nQualidade: PS2 retro (texturas pixeladas)\nOrientacao: paisagem automatica\n\nToque em CONFIG de novo para alternar a sensibilidade." % [sensitivity, int(volume * 100)])
		"creditos":
			_show_overlay("Creditos", "YDRAFIRE: REINO DE CINZAS\n\nCriador: Ikaro (ydrachofs)\nDesenvolvimento: Muse + Ikaro\nEngine: Godot 4\n\nObrigado por jogar!")


func _play_tone(freq: float, duration: float) -> void:
	var player_audio := AudioStreamPlayer.new()
	var wav := AudioStreamWAV.new()
	wav.format = AudioStreamWAV.FORMAT_8_BITS
	wav.mix_rate = 22050
	var frames := int(22050.0 * duration)
	var data := PackedByteArray()
	data.resize(frames)
	for i in range(frames):
		var env := 1.0 - float(i) / float(frames)
		data[i] = int(128.0 + 70.0 * env * sin(TAU * freq * float(i) / 22050.0))
	wav.data = data
	player_audio.stream = wav
	player_audio.volume_db = linear_to_db(maxf(volume, 0.01))
	add_child(player_audio)
	player_audio.play()
	player_audio.finished.connect(player_audio.queue_free)


func _show_world_select() -> void:
	if overlay:
		overlay.queue_free()
	overlay = _full_screen(Color(0.02, 0.01, 0.06, 0.94))
	var box := _center_box(overlay)
	var title := _label(box, "Selecionar Mundo", 46, Color(1, 0.65, 0.20))
	title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	for i in range(WORLDS.size()):
		var unlocked := i < unlocked_worlds or i == 4
		var label := "%d. %s%s" % [i + 1, WORLDS[i].name, "" if unlocked else "  (bloqueado)"]
		var b := _button(box, label, 26)
		b.disabled = not unlocked
		var idx := i
		b.pressed.connect(func() -> void:
			world_index = idx
			_save_progress()
			get_tree().reload_current_scene())
	var close := _button(box, "VOLTAR", 26)
	close.pressed.connect(func() -> void:
		overlay.queue_free()
		overlay = null)


func _start_music() -> void:
	var music := AudioStreamPlayer.new()
	var wav := AudioStreamWAV.new()
	wav.format = AudioStreamWAV.FORMAT_8_BITS
	wav.mix_rate = 22050
	wav.loop_mode = AudioStreamWAV.LOOP_FORWARD
	var notes := [220.0, 261.6, 329.6, 261.6, 196.0, 246.9, 293.7, 246.9]
	var frames_per := 11025
	var data := PackedByteArray()
	data.resize(frames_per * notes.size())
	for n in range(notes.size()):
		for i in range(frames_per):
			var idx := n * frames_per + i
			var env := sin(PI * float(i) / float(frames_per))
			data[idx] = int(128.0 + 34.0 * env * sin(TAU * notes[n] * float(i) / 22050.0))
	wav.data = data
	wav.loop_end = data.size()
	music.stream = wav
	music.volume_db = -16.0
	add_child(music)
	music.play()


func _show_intro() -> void:
	state = "intro"
	intro_time = 0.0
	intro_screen = _full_screen(Color(0, 0, 0, 0.35))
	var box := _center_box(intro_screen)
	var spacer := Control.new()
	spacer.custom_minimum_size = Vector2(10, 300)
	box.add_child(spacer)
	intro_label = _label(box, INTRO_LINES[0], 36, Color(1, 0.92, 0.78))
	intro_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var skip := _button(box, "PULAR CENA", 26)
	skip.pressed.connect(_end_intro)

func _end_intro() -> void:
	if intro_screen:
		intro_screen.queue_free()
		intro_screen = null
	_show_title()
