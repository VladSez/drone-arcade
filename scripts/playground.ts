import * as T from 'three'
import {
	burst,
	enableSound,
	hear,
	impact,
	play,
	rotors,
	surroundings,
	toggleMute,
	tone,
} from '../src/audio.ts'
import {
	jumpSound,
	landSound,
	makeFeedback,
	walkPlayer,
} from '../src/feedback.ts'
import { type Robot, drop, robots, volumes } from '../src/ground.ts'
import { makeView } from '../src/render.ts'
import {
	type Drone,
	type Weapon,
	DIFFICULTIES,
	SPRINT_SPEED,
	advanceJump,
	jump,
	lowHealth,
	reload,
	startRun,
	update,
} from '../src/simulation.ts'
import { models, weapons } from './experiments.ts'

/** Most enemies of each kind at once. The renderer builds this many up front. */
const CROWD = { drone: 6, hound: 6, sentinel: 3 }
type Kind = keyof typeof CROWD
const KINDS = Object.keys(CROWD) as Kind[]
const START = startRun('Normal').player
const SPARE_SHELLS = 5

function element(id: string) {
	const node = document.getElementById(id)
	if (!node) throw new Error('Missing element ' + id)
	return node
}
const canvas = document.querySelector('canvas')
if (!canvas) throw new Error('Missing canvas')
const panel = element('panel')

// Only changed settings are kept, so editing a default in the code still
// shows after the page reloads.
type Value = number | boolean | string
type Placed = { name: string; x: number; z: number }
type Saved = {
	values: Record<string, Value>
	placed: Placed[]
	pose?: { position: number[]; yaw: number; pitch: number }
}
const STORE = 'dead-air-playground'
let saved: Saved = { values: {}, placed: [] }
try {
	const text = sessionStorage.getItem(STORE)
	if (text) saved = JSON.parse(text)
} catch {
	// Start from the defaults.
}
function save() {
	try {
		sessionStorage.setItem(STORE, JSON.stringify(saved))
	} catch {
		// Settings still last until the page closes.
	}
}

const view = await makeView(canvas, false, undefined, CROWD)
const { camera, draw, hold, look: grade, renderer, scene, suns } = view
const { clatter, followDrones, react, shoot } = makeFeedback(view)
let run = startRun('Normal')
let yaw = 0
let pitch = 0
let stride = 0
let aiming = false
let firing = false
let captured = false
let jumpTime = 0
let hitTime = 0
let collapse = 0
let flying = false
let wireframe = false
const keys = new Set<string>()

// ---- Panel ----

element('loading').remove()
function section(title: string, open = true) {
	const details = document.createElement('details')
	details.open = open
	const summary = document.createElement('summary')
	summary.textContent = title
	details.append(summary)
	panel.append(details)
	return details
}
type Control = { reset: () => void }
function remember(key: string, value: Value, initial: Value) {
	if (value === initial) delete saved.values[key]
	else saved.values[key] = value
	save()
}
function row(parent: HTMLElement, title: string, wide = false) {
	const label = document.createElement('label')
	label.classList.toggle('wide', wide)
	const name = document.createElement('span')
	name.textContent = title
	label.append(name)
	parent.append(label)
	return label
}
/** A setting that starts at the value the game uses now. */
function control<V extends Value>(
	parent: HTMLElement,
	key: string,
	title: string,
	input: HTMLInputElement | HTMLSelectElement,
	read: () => V,
	write: (value: V) => void,
	initial: V,
	apply: (value: V) => void,
): Control & { set: (value: V) => void } {
	const label = row(parent, title, typeof initial !== 'number')
	label.append(input)
	const output = document.createElement('output')
	if (typeof initial === 'number') label.append(output)
	function set(value: V) {
		write(value)
		output.textContent = String(value)
		label.classList.toggle('changed', value !== initial)
		remember(key, value, initial)
		apply(value)
	}
	input.addEventListener('input', () => set(read()))
	const before = saved.values[key]
	set(typeof before === typeof initial ? (before as V) : initial)
	return { set, reset: () => set(initial) }
}
type Range = [min: number, max: number, step: number]
function slider(
	parent: HTMLElement,
	key: string,
	title: string,
	[min, max, step]: Range,
	initial: number,
	apply: (value: number) => void,
) {
	const input = document.createElement('input')
	Object.assign(input, { type: 'range', min, max, step })
	return control(
		parent,
		key,
		title,
		input,
		() => Number(input.value),
		(value) => (input.value = String(value)),
		initial,
		apply,
	)
}
function toggle(
	parent: HTMLElement,
	key: string,
	title: string,
	initial: boolean,
	apply: (value: boolean) => void,
) {
	const input = document.createElement('input')
	input.type = 'checkbox'
	const made = control(
		parent,
		key,
		title,
		input,
		() => input.checked,
		(value) => (input.checked = value),
		initial,
		apply,
	)
	return { ...made, flip: () => made.set(!input.checked) }
}
function choice(
	parent: HTMLElement,
	key: string,
	title: string,
	options: readonly string[],
	apply: (value: string) => void,
) {
	const select = document.createElement('select')
	for (const option of options) select.add(new Option(option))
	// A saved name may have been renamed or removed in the code since.
	if (!options.includes(String(saved.values[key]))) delete saved.values[key]
	return control(
		parent,
		key,
		title,
		select,
		() => select.value,
		(value) => (select.value = value),
		options[0],
		() => apply(select.value),
	)
}
function buttons(parent: HTMLElement) {
	const group = document.createElement('div')
	group.className = 'row'
	parent.append(group)
	return (title: string, act: () => void, key = '') => {
		const button = document.createElement('button')
		button.append(title)
		if (key) {
			const hint = document.createElement('kbd')
			hint.textContent = key
			button.append(hint)
		}
		button.onclick = act
		group.append(button)
		return button
	}
}
/** Copy numbers in a form that can be pasted into the code. */
async function copy(button: HTMLButtonElement, values: object) {
	const title = button.textContent
	const lines = Object.entries(values).map(
		([name, value]) => `\t${name}: ${JSON.stringify(value)},`,
	)
	try {
		await navigator.clipboard.writeText(`{\n${lines.join('\n')}\n}`)
		button.textContent = 'Copied'
	} catch {
		button.textContent = 'Could not copy'
	}
	setTimeout(() => (button.textContent = title), 1200)
}

// ---- Weapon ----

const weaponPanel = section('Weapon')
let trial = weapons[0]
let stats: Weapon = { ...trial.stats }
const RANGES: Record<keyof Weapon, [string, Range]> = {
	pellets: ['Pellets', [1, 40, 1]],
	spread: ['Spread', [0, 0.3, 0.001]],
	aimSpread: ['Aimed spread', [0, 0.3, 0.001]],
	damage: ['Pellet damage', [0.1, 30, 0.1]],
	cooldown: ['Seconds per shot', [0.05, 2, 0.01]],
	capacity: ['Capacity', [1, 60, 1]],
	loadTime: ['Seconds per round', [0.05, 2, 0.01]],
	recoil: ['Recoil', [0, 3, 0.01]],
}
let statControls: Control[] = []
const statList = document.createElement('div')
const picker = choice(
	weaponPanel,
	'weapon',
	'Weapon',
	weapons.map(({ name }) => name),
	(name) => equip(name),
)
function loadGun() {
	run.weapon = stats
	run.shells = stats.capacity
	run.cooldown = run.reload = 0
	run.reloadQueued = false
}
function equip(name: string) {
	trial = weapons.find((weapon) => weapon.name === name) ?? weapons[0]
	stats = { ...trial.stats }
	statList.replaceChildren()
	statControls = (Object.keys(RANGES) as (keyof Weapon)[]).map((stat) => {
		const [title, range] = RANGES[stat]
		return slider(
			statList,
			`weapon.${trial.name}.${stat}`,
			title,
			range,
			trial.stats[stat],
			(value) => {
				stats[stat] = value
				run.shells = Math.min(run.shells, stats.capacity)
			},
		)
	})
	loadGun()
	hold(trial.model?.())
}
weaponPanel.append(statList)
let skipReload = false
toggle(weaponPanel, 'skipReload', 'Never reload', false, (on) => {
	skipReload = on
})
const weaponButton = buttons(weaponPanel)
if (weapons.length > 1) weaponButton('Next weapon', nextWeapon, 'Q')
weaponButton('Reset', () => statControls.forEach(({ reset }) => reset()))
const copyStats = weaponButton('Copy stats', () => void copy(copyStats, stats))
function nextWeapon() {
	picker.set(weapons[(weapons.indexOf(trial) + 1) % weapons.length].name)
}

// ---- Enemies ----

const enemyPanel = section('Enemies')
const enemy = { health: 1, pace: 1, power: 1, distance: 7, delay: 10 }
let frozen = false
let waves = false
let unhurt = true
const spawnButton = buttons(enemyPanel)
const spawners = KINDS.map((kind, i) => ({
	kind,
	button: spawnButton(
		kind[0].toUpperCase() + kind.slice(1),
		() => spawn(kind),
		String(i + 1),
	),
}))
slider(enemyPanel, 'distance', 'Distance (m)', [2, 16, 0.5], 7, (value) => {
	enemy.distance = value
})
slider(enemyPanel, 'delay', 'Attack delay (s)', [0, 60, 1], 10, (value) => {
	enemy.delay = value
})
slider(enemyPanel, 'health', 'Health ×', [0.25, 10, 0.25], 1, (value) => {
	enemy.health = value
})
slider(enemyPanel, 'pace', 'Speed ×', [0.25, 3, 0.05], 1, (value) => {
	enemy.pace = value
	for (const each of [...run.drones, ...robots(run)]) each.pace = value
})
slider(enemyPanel, 'power', 'Damage ×', [0, 5, 0.1], 1, (value) => {
	enemy.power = value
	for (const each of [...run.drones, ...robots(run)]) each.power = value
})
choice(enemyPanel, 'difficulty', 'Difficulty', DIFFICULTIES, (value) => {
	run.difficulty = value as (typeof DIFFICULTIES)[number]
})
const freeze = toggle(enemyPanel, 'frozen', 'Freeze (Z)', false, (on) => {
	frozen = on
})
toggle(enemyPanel, 'waves', 'Send waves', false, (on) => {
	waves = on
})
toggle(enemyPanel, 'unhurt', 'Player can’t die', true, (on) => {
	unhurt = on
})
const enemyButton = buttons(enemyPanel)
enemyButton('Remove enemies', clearEnemies, 'X')
enemyButton('Rebuild depot', rebuild)

function count(kind: Kind) {
	const { drones, hounds, sentinels } = run
	return { drone: drones, hound: hounds, sentinel: sentinels }[kind].length
}
/** Clear floor ahead of the player, as close to the asked distance as possible. */
function spotAhead(distance: number, gap = 0.6) {
	const others = [
		...robots(run).map(({ position }) => position),
		...stands.map(({ base }) => base.position),
	]
	for (let i = 0; i < 160; i++) {
		// Fan out to both sides, then come closer.
		const turn = (i % 2 ? 1 : -1) * Math.ceil((i % 16) / 2) * 0.14
		const reach = Math.max(1.5, distance - Math.floor(i / 16) * 0.7)
		const spot = new T.Vector3(
			run.player.x - Math.sin(yaw + turn) * reach,
			0,
			run.player.z - Math.cos(yaw + turn) * reach,
		)
		if (Math.abs(spot.x) > 11 || Math.abs(spot.z) > 17) continue
		const chest = spot.clone().setY(0.5)
		if (run.obstacles.some((box) => box.distanceToPoint(chest) < gap)) continue
		if (
			others.some(
				(other) => Math.hypot(other.x - spot.x, other.z - spot.z) < 1.3,
			)
		)
			continue
		return spot
	}
}
function spawn(kind: Kind) {
	if (count(kind) >= CROWD[kind]) return
	const spot = spotAhead(enemy.distance)
	if (!spot) return
	const { pace, power } = enemy
	if (kind === 'drone') {
		const flank = [0, -1, 1][run.drones.length % 3]
		run.drones.push({
			position: spot.setY(2.4 + run.drones.length * 0.35),
			phase: run.time + run.drones.length * 2.7,
			flank,
			size: 0.49,
			// A faster drone also counts down faster.
			attackIn: enemy.delay * pace,
			pace,
			power,
		})
		return
	}
	drop(run, kind, count(kind))
	const robot = (kind === 'hound' ? run.hounds : run.sentinels).at(-1)
	if (!robot) return
	Object.assign(robot, {
		pace,
		power,
		wait: enemy.delay,
		health: robot.health * enemy.health,
	})
	robot.position.x = spot.x
	robot.position.z = spot.z
	robot.yaw = Math.atan2(run.player.x - spot.x, run.player.z - spot.z)
	if (frozen) stand(robot)
}
/** A frozen robot would hang in the air, so put it on its feet. */
function stand(robot: Robot) {
	robot.position.y = robot.fall = robot.speed = robot.timer = 0
	robot.state = robot.kind === 'hound' ? 'chase' : 'walk'
}
function clearEnemies() {
	run.drones = []
	run.hounds = []
	run.sentinels = []
	run.wrecks = []
	run.drops = []
	run.spawnIn = 1
}
/** Bring back every crate and pickup without moving the player. */
function rebuild() {
	const { player, difficulty } = run
	run = startRun(difficulty)
	run.player.copy(player)
	run.lastPosition.copy(player)
	if (!flying) run.player.y = START.y
	run.spawnIn = 1
	collapse = 0
	loadGun()
}

// ---- Models ----

const modelPanel = section('Models', false)
let modelName = models[0].name
let spin = 0
let size = 1
type Stand = {
	trial: (typeof models)[number]
	model: T.Object3D
	base: T.Group
}
const stands: Stand[] = []
choice(
	modelPanel,
	'model',
	'Model',
	models.map(({ name }) => name),
	(name) => (modelName = name),
)
slider(modelPanel, 'size', 'Size ×', [0.1, 5, 0.1], 1, (value) => {
	size = value
	for (const { base } of stands) base.scale.setScalar(value)
})
slider(modelPanel, 'spin', 'Turn speed', [0, 3, 0.1], 0.5, (value) => {
	spin = value
})
const modelButton = buttons(modelPanel)
modelButton('Place ahead', () => {
	const spot = spotAhead(3, 0.2)
	if (!spot) return
	const placed = { name: modelName, x: spot.x, z: spot.z }
	saved.placed.push(placed)
	save()
	place(placed)
})
modelButton('Remove models', () => {
	for (const { base } of stands.splice(0)) base.removeFromParent()
	saved.placed = []
	save()
})
function place({ name, x, z }: Placed) {
	const found = models.find((model) => model.name === name)
	if (!found) return
	const model = found.make()
	model.traverse((part) => (part.castShadow = part.receiveShadow = true))
	const bounds = new T.Box3().setFromObject(model)
	// Rest it on the floor and turn it around its middle.
	const middle = bounds.getCenter(new T.Vector3())
	model.position.x -= middle.x
	model.position.y -= bounds.min.y
	model.position.z -= middle.z
	const base = new T.Group()
	base.position.set(x, 0, z)
	base.scale.setScalar(size)
	base.add(model)
	scene.add(base)
	stands.push({ trial: found, model, base })
}
saved.placed.forEach(place)

// ---- Graphics ----

const graphicsPanel = section('Graphics')
type Setting = {
	title: string
	range: Range
	initial: number
	apply: (value: number) => void
}
const GRADE: Record<keyof typeof grade, [string, Range]> = {
	bloom: ['Bloom', [0, 4, 0.05]],
	shaftLight: ['Light shafts', [0, 4, 0.05]],
	contactShade: ['Contact shadows', [0, 0.5, 0.005]],
	saturation: ['Saturation', [0, 2, 0.01]],
	vignette: ['Vignette', [0, 2, 0.01]],
	grainAmount: ['Film grain', [0, 0.2, 0.002]],
}
const settings: Record<string, Setting> = {
	exposure: {
		title: 'Exposure',
		range: [0.2, 3, 0.01],
		initial: renderer.toneMappingExposure,
		apply: (value) => (renderer.toneMappingExposure = value),
	},
	sun: {
		title: 'Sunlight',
		range: [0, 30, 0.1],
		initial: suns[0].intensity,
		apply: (value) => suns.forEach((sun) => (sun.intensity = value)),
	},
	reflections: {
		title: 'Reflected light',
		range: [0, 3, 0.01],
		initial: scene.environmentIntensity,
		apply: (value) => (scene.environmentIntensity = value),
	},
}
for (const [name, uniform] of Object.entries(grade)) {
	const [title, range] = GRADE[name as keyof typeof grade]
	settings[name] = {
		title,
		range,
		initial: uniform.value,
		apply: (value) => (uniform.value = value),
	}
}
const graphics: Record<string, number> = {}
const graphicsControls: Control[] = Object.entries(settings).map(
	([name, { title, range, initial, apply }]) =>
		slider(
			graphicsPanel,
			'graphics.' + name,
			title,
			range,
			initial,
			(value) => {
				graphics[name] = value
				apply(value)
			},
		),
)
const originalSun = '#' + suns[0].color.getHexString()
const sunColor = document.createElement('input')
sunColor.type = 'color'
graphicsControls.push(
	control<string>(
		graphicsPanel,
		'graphics.sunColor',
		'Sun colour',
		sunColor,
		() => sunColor.value,
		(value) => (sunColor.value = value),
		originalSun,
		(value) => suns.forEach((sun) => sun.color.set(value)),
	),
)
/** Show the game's own look while the key is held. */
function compare(original: boolean) {
	for (const [name, { initial, apply }] of Object.entries(settings))
		apply(original ? initial : graphics[name])
	for (const sun of suns) sun.color.set(original ? originalSun : sunColor.value)
}
const bodycam = toggle(graphicsPanel, 'bodycam', 'Bodycam (B)', true, (on) =>
	view.setBodycam(on),
)
toggle(graphicsPanel, 'wireframe', 'Wireframe', false, (on) => {
	wireframe = on
	showWireframe()
})
const graphicsButton = buttons(graphicsPanel)
const compareButton = graphicsButton('Hold to compare', () => {}, 'C')
compareButton.onpointerdown = () => compare(true)
compareButton.onpointerup = compareButton.onpointerleave = () => compare(false)
graphicsButton('Reset', () => graphicsControls.forEach(({ reset }) => reset()))
const copyLook = graphicsButton(
	'Copy values',
	() => void copy(copyLook, { ...graphics, sunColor: sunColor.value }),
)
function showWireframe() {
	scene.traverse((part) => {
		if (!(part instanceof T.Mesh)) return
		for (const material of [part.material].flat())
			if ('wireframe' in material) material.wireframe = wireframe
	})
}

// ---- World ----

const worldPanel = section('World')
let speed = 1
slider(worldPanel, 'speed', 'Time speed', [0, 2, 0.05], 1, (value) => {
	speed = value
})
const fly = toggle(worldPanel, 'flying', 'Fly (V)', false, (on) => {
	flying = on
	run.airborne = false
	run.lift = run.rise = 0
	if (!on) land()
})
let showVolumes = false
const hitVolumes = toggle(
	worldPanel,
	'volumes',
	'Hit areas (H)',
	false,
	(on) => {
		showVolumes = on
	},
)
const worldButton = buttons(worldPanel)
worldButton('Back to start', () => {
	run.player.copy(START)
	turnTo(0, 0)
})
const muteButton = worldButton(
	'Mute',
	() => (muteButton.firstChild!.textContent = toggleMute() ? 'Unmute' : 'Mute'),
	'M',
)
/** Flying can end inside a crate, where walking is impossible. */
function land() {
	run.player.y = START.y
	const { x, z } = run.player
	const chest = new T.Vector3(x, 1, z)
	const stuck =
		Math.abs(x) > 11.45 ||
		Math.abs(z) > 17.45 ||
		run.obstacles.some((box) => box.distanceToPoint(chest) < 0.37)
	if (stuck) run.player.copy(START)
}

// ---- Hit areas ----

const ball = new T.WireframeGeometry(new T.IcosahedronGeometry(1, 2))
const HEAD = new T.LineBasicMaterial({ color: 0xff3020, depthTest: false })
const BODY = new T.LineBasicMaterial({ color: 0x40e0ff, depthTest: false })
const outlines: T.LineSegments[] = []
function drawVolumes() {
	let used = 0
	function outline(center: T.Vector3, radius: number, weak: boolean) {
		let lines = outlines[used]
		if (!lines) {
			lines = new T.LineSegments(ball, BODY)
			lines.renderOrder = 10
			outlines.push(lines)
			scene.add(lines)
		}
		used++
		lines.visible = true
		lines.material = weak ? HEAD : BODY
		lines.position.copy(center)
		lines.scale.setScalar(radius)
		return lines
	}
	if (showVolumes) {
		for (const robot of robots(run))
			for (const { center, radius, zone } of volumes(robot))
				outline(center, radius, zone === 'head')
		// The same flattened ball as in shotHit.
		for (const { position, size } of run.drones) {
			const radius = Math.sqrt(1.15) * size
			outline(position, radius, false).scale.y = radius / 1.72
		}
	}
	for (const lines of outlines.slice(used)) lines.visible = false
}

// ---- Play ----

function turnTo(nextYaw: number, nextPitch: number) {
	yaw = nextYaw
	pitch = T.MathUtils.clamp(nextPitch, -1.47, 1.47)
	camera.rotation.set(pitch, yaw, 0)
}
function look(x: number, y: number) {
	const rate = aiming ? 0.00128 : 0.0022
	turnTo(yaw - x * rate, pitch - y * rate)
}
if (saved.pose) {
	run.player.fromArray(saved.pose.position)
	turnTo(saved.pose.yaw, saved.pose.pitch)
	if (!flying) land()
} else turnTo(0, 0)
window.addEventListener('pagehide', () => {
	saved.pose = { position: run.player.toArray(), yaw, pitch }
	save()
})

const format = (value: number) => String(Number(value.toFixed(1)))
function describe(
	before: Map<Robot, number>,
	impacts: NonNullable<ReturnType<typeof shoot>>['impacts'],
) {
	const pellets = impacts.length
	const lines: string[] = []
	for (const [robot, health] of before) {
		const hits = impacts.filter((shot) => shot.robot === robot).length
		if (!hits) continue
		const left =
			robot.state === 'dead'
				? 'destroyed'
				: format(robot.health) + ' health left'
		const zone = (robot.impact?.zone ?? 'body')
			.replace(/([A-Z])/g, ' $1')
			.toLowerCase()
		lines.push(
			`${robot.kind}, ${zone}: ${hits} of ${pellets} hit, ` +
				`${format(health - robot.health)} damage, ${left}`,
		)
	}
	const drone = impacts.filter(({ hit }) => hit).length
	if (drone) lines.push(`drone: ${drone} of ${pellets} hit, destroyed`)
	return lines.join('\n') || 'Missed'
}
function pullTrigger() {
	if (!run.health) return
	if (!run.shells) {
		if (!run.reload && !play('dry-fire', 0.7)) tone(230, 70, 0.07, 0.14)
		reload(run)
		return
	}
	const before = new Map(robots(run).map((robot) => [robot, robot.health]))
	const shot = shoot(run, aiming, trial.sound)
	if (!shot) return
	if (shot.hit) hitTime = 0.25
	element('shot').innerText = describe(before, shot.impacts)
	look(0, -14 * stats.recoil)
}
function capture(on: boolean) {
	captured = on
	document.body.classList.toggle('captured', on)
	if (on) return
	firing = aiming = false
	keys.clear()
}
canvas.addEventListener('mousedown', (event) => {
	enableSound()
	if (!captured) {
		if (document.activeElement instanceof HTMLElement)
			document.activeElement.blur()
		// Some browsers refuse. The mouse still turns the view, up to the edge.
		canvas.requestPointerLock()?.catch(() => capture(true))
		return
	}
	if (event.button === 2) aiming = true
	if (event.button !== 0) return
	firing = true
	pullTrigger()
})
canvas.oncontextmenu = (event) => event.preventDefault()
window.addEventListener('mouseup', ({ button }) => {
	if (button === 2) aiming = false
	if (button === 0) firing = false
})
document.addEventListener('pointerlockchange', () =>
	capture(document.pointerLockElement === canvas),
)
document.addEventListener('mousemove', (event) => {
	if (captured) look(event.movementX, event.movementY)
})
// After a click on the panel, keys should steer the player again.
panel.addEventListener('pointerup', ({ target }) => {
	if (target instanceof HTMLElement && !(target instanceof HTMLSelectElement))
		setTimeout(() => (document.activeElement as HTMLElement | null)?.blur())
})
panel.addEventListener('pointerdown', enableSound)
window.addEventListener('blur', () => {
	keys.clear()
	firing = false
})
const SHORTCUTS: Record<string, () => void> = {
	KeyQ: nextWeapon,
	KeyX: clearEnemies,
	KeyZ: () => freeze.flip(),
	KeyV: () => fly.flip(),
	KeyH: () => hitVolumes.flip(),
	KeyB: () => bodycam.flip(),
	KeyC: () => compare(true),
	KeyM: () => muteButton.click(),
	KeyR: () => {
		if (reload(run)) burst(3300, 0.12, 0.18)
	},
	Space: () => (jumpTime = 0.2),
	Escape: () => capture(false),
}
KINDS.forEach((kind, i) => (SHORTCUTS['Digit' + (i + 1)] = () => spawn(kind)))
window.addEventListener('keydown', (event) => {
	const { code, repeat, metaKey, ctrlKey } = event
	if (metaKey || ctrlKey || panel.contains(document.activeElement)) return
	keys.add(code)
	if (code === 'Space' || code.startsWith('Arrow')) event.preventDefault()
	if (repeat) return
	enableSound()
	SHORTCUTS[code]?.()
	if (code !== 'KeyJ') return
	firing = true
	pullTrigger()
})
window.addEventListener('keyup', ({ code }) => {
	keys.delete(code)
	if (code === 'KeyC') compare(false)
	if (code === 'KeyJ') firing = false
})
function axis(plus: string, minus: string) {
	return Number(keys.has(plus)) - Number(keys.has(minus))
}
const sprinting = () => keys.has('ShiftLeft') || keys.has('ShiftRight')
const UP = new T.Vector3(0, 1, 0)

/** Move freely, through walls and at full speed even when time is slow. */
function flyBy(dt: number) {
	const move = new T.Vector3(axis('KeyD', 'KeyA'), 0, axis('KeyS', 'KeyW'))
	move.applyEuler(camera.rotation)
	move.y += axis('Space', 'KeyE')
	run.player.addScaledVector(move, dt * (sprinting() ? 12 : 4))
	run.player.clamp(new T.Vector3(-30, 0.1, -40), new T.Vector3(30, 25, 40))
}

/** Advance the run without its enemies, so they hold still but can be shot. */
function updateFrozen(dt: number) {
	const { drones, hounds, sentinels } = run
	run.drones = []
	run.hounds = []
	run.sentinels = []
	update(run, dt, keys.has('KeyE'))
	Object.assign(run, { drones, hounds, sentinels })
	for (const robot of robots(run)) {
		if (robot.state === 'drop' || robot.state === 'land') stand(robot)
		if (robot.state !== 'stagger') continue
		robot.timer += dt
		if (robot.timer > 0.62) stand(robot)
	}
}
function tick(dt: number) {
	if (!flying) {
		const move = new T.Vector3(
			axis('KeyD', 'KeyA'),
			0,
			axis('KeyS', 'KeyW'),
		).normalize()
		const pace = aiming ? 2.45 : sprinting() ? SPRINT_SPEED : 3.85
		move.applyAxisAngle(UP, yaw).multiplyScalar(dt * pace)
		stride = walkPlayer(run, move, stride, dt)
		if (jumpTime > 0 && jump(run)) {
			jumpTime = 0
			jumpSound()
		}
		jumpTime -= dt
	}
	run.reserve = SPARE_SHELLS
	if (skipReload) run.shells = stats.capacity
	if (firing && trial.automatic && run.shells && !run.cooldown) pullTrigger()
	if (!waves || frozen) run.spawnIn = Infinity
	else if (run.spawnIn === Infinity) run.spawnIn = 0
	// Reaching the open gate must not end the session.
	run.won = false
	if (unhurt) run.health = 100
	const { health, airborne } = run
	const drones: Drone[] = run.drones
	if (frozen) updateFrozen(dt)
	else update(run, dt, keys.has('KeyE') && !flying)
	if (airborne && !run.airborne) landSound()
	if (run.health < health) {
		const blast = drones.some((drone) => !run.drones.includes(drone))
		impact(run.health, blast)
	}
	followDrones(run, drones, health)
	react(run)
	if (unhurt) run.health = 100
	hitTime -= dt
}

let lastTime = performance.now()
let frames = 0
let measured = lastTime
renderer.info.autoReset = false
function showReadout(now: number) {
	frames++
	if (now - measured > 500) {
		const { calls, triangles } = renderer.info.render
		const fps = (frames * 1000) / (now - measured)
		element('performance').textContent =
			`${Math.round(fps)} fps, ${calls} draw calls, ` +
			`${(triangles / 1e6).toFixed(2)} M triangles`
		frames = 0
		measured = now
	}
	const { x, z } = run.player
	element('player').textContent =
		`${run.shells} / ${stats.capacity} loaded, ${run.health} health, ` +
		`at ${x.toFixed(1)}, ${z.toFixed(1)}`
	const reticle = element('reticle')
	reticle.classList.toggle('hit', hitTime > 0)
	reticle.classList.toggle('aim', aiming)
	for (const { kind, button } of spawners)
		button.disabled = count(kind) >= CROWD[kind]
}
function frame(now: number) {
	requestAnimationFrame(frame)
	const real = Math.min(0.1, Math.max(0, (now - lastTime) / 1000))
	lastTime = now
	const dt = real * speed
	look(
		axis('ArrowRight', 'ArrowLeft') * real * 830,
		axis('ArrowDown', 'ArrowUp') * real * 830,
	)
	if (flying) flyBy(real)
	const steps = Math.ceil(dt * 90)
	for (let i = 0; i < steps && run.health; i++) tick(dt / steps)
	if (!run.health) {
		collapse += dt
		advanceJump(run, dt)
		if (collapse > 2.6) rebuild()
	}
	for (const { trial, model, base } of stands) {
		base.rotation.y += spin * real
		trial.update?.(model, run.time, dt)
	}
	hear(
		camera.position,
		camera.getWorldDirection(new T.Vector3()),
		run.obstacles,
	)
	rotors(run.health && speed ? run.drones : [], run.time)
	surroundings(run.health > 0, lowHealth(run))
	drawVolumes()
	renderer.info.reset()
	clatter(run, draw(run, dt, aiming, stride))
	showReadout(now)
}
requestAnimationFrame(frame)

/** For test scripts and the browser console. */
Object.assign(window, {
	playground: {
		get run() {
			return run
		},
		view,
		spawn,
		turnTo,
		fire: pullTrigger,
	},
})
document.title = 'Ready • Playground'
