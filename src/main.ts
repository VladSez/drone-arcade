import * as T from 'three'
import { makeView } from './render.ts'
import {
	CACHE,
	DIFFICULTIES,
	EXIT,
	SPRINT_SPEED,
	RIFLES,
	SWITCHES,
	WEAPONS,
	equip,
	availableRifles,
	nearbyRifle,
	takeRifle,
	earnedWaveBonus,
	enemiesLeft,
	fire,
	lowAmmo,
	lowHealth,
	movePlayer,
	reload,
	reloadTime,
	rifleSpread,
	startRun,
	update,
} from './simulation.ts'
import { robots } from './ground.ts'
import { reloadCues } from './handling.ts'
import {
	burst,
	charge,
	dive,
	enableSound,
	explosion,
	footfall,
	gunshot,
	impact,
	landing,
	leap,
	play,
	quiet,
	ricochet,
	rotor,
	shotgun,
	snap,
	snarl,
	spool,
	strain,
	surroundings,
	toggleMute,
	tone,
} from './audio.ts'

function element(id: string) {
	const node = document.getElementById(id)
	if (!node) throw new Error('Missing element ' + id)
	return node
}
const canvas = document.querySelector('canvas')
const start = document.querySelector<HTMLButtonElement>('#start')
const guide = document.querySelector('dialog')
if (!canvas || !start || !guide) throw new Error('Missing game interface')
const action = element('action')
const menu = element('menu')
const hud = element('hud')
const briefing = element('briefing')
const ALERT_TIME = 4
const keys = new Set<string>()
let difficulty = 0
let run = startRun('Normal')
let state: 'menu' | 'briefing' | 'active' | 'paused' | 'over' = 'menu'
let aiming = false
let yaw = 0
let pitch = 0
let stride = 0
let collapse = 0
let hitTime = 0
let toast = ''
let toastTime = 0
/** Seconds left on each warning, and what the last one was about. */
const alerts = { health: 0, ammo: 0 }
let warned = { health: false, ammo: 0 }
let lastTime = 0
let edgeTurn = 0
let frameId = 0
let best = 0
try {
	const saved = Number(localStorage.getItem('dead-air-best'))
	if (Number.isFinite(saved) && saved > 0) best = saved
} catch {
	element('best').textContent = 'Storage unavailable'
}

function showBest() {
	if (best)
		element('best').textContent = 'Best escape  ' + best.toFixed(1) + 's'
}
showBest()
/** Pads a changing number so the centred text around it stays still. */
function figures(value: number, width: number) {
	return String(value).padStart(width, '\u00a0')
}
function message(text: string, seconds = 1.5) {
	toast = text
	toastTime = seconds
}
function mute() {
	const muted = toggleMute()
	element('sound').classList.toggle('muted', muted)
	element('sound').setAttribute('aria-label', muted ? 'Unmute' : 'Mute')
}
async function fullscreen() {
	if (document.fullscreenElement) await document.exitFullscreen()
	else await document.documentElement.requestFullscreen()
}
element('sound').onclick = mute
element('fullscreen').onclick = fullscreen
element('controls').onclick = () => guide.showModal()
element('difficulty').onclick = () => {
	difficulty = (difficulty + 1) % DIFFICULTIES.length
	element('level').textContent = DIFFICULTIES[difficulty]
}
element('quit').onclick = () => location.reload()

let loaded = 0
let painted = 0
async function loading(share: number) {
	// Downloads finish in any order; never let the bar step back.
	loaded = Math.max(loaded, share)
	action.textContent = 'Loading depot ' + Math.round(loaded * 100) + '%'
	start?.style.setProperty('--loaded', String(loaded))
	// Pausing costs a frame, so short steps share one.
	if (performance.now() - painted < 70) return
	// Give the page a chance to paint. A hidden tab has no frames, so time out.
	await new Promise<void>((resolve) => {
		const timer = setTimeout(resolve, 60)
		requestAnimationFrame(() => {
			clearTimeout(timer)
			setTimeout(resolve)
		})
	})
	painted = performance.now()
}

async function boot(world: HTMLCanvasElement, button: HTMLButtonElement) {
	const { camera, draw, explode, rifle, scatter, thud, wound } = await makeView(
		world,
		false,
		loading,
	)
	// The last labels follow shells dropped by sentinels.
	const places = [
		...SWITCHES.map(
			(point, index) => ({ kind: 'switch', point, index }) as const,
		),
		...CACHE.map((point, index) => ({ kind: 'cache', point, index }) as const),
		{ kind: 'exit', point: EXIT } as const,
		...RIFLES.map(
			(rifle) => ({ kind: 'rifle', point: rifle.position, rifle }) as const,
		),
		...[0, 1, 2].map((index) => ({ kind: 'drop', index }) as const),
	]
	const markers = places.map((place) => {
		const label = document.createElement('span')
		label.className = place.kind === 'drop' ? 'cache' : place.kind
		element('markers').append(label)
		return { label, place }
	})
	const direction = new T.Vector3()
	function look(x: number, y: number) {
		const speed = aiming ? 0.00128 : 0.0022
		yaw -= x * speed
		pitch = T.MathUtils.clamp(pitch - y * speed, -1.47, 1.47)
		camera.rotation.set(pitch, yaw, 0)
	}
	/** How far a sound sits to the left (-) or right (+), kept in both ears. */
	function side(position: T.Vector3) {
		const local = camera.worldToLocal(position.clone())
		return (0.7 * local.x) / Math.max(1, local.length())
	}
	function shoot() {
		if (!run.health) return
		if (!run.ammo[run.weapon].loaded) {
			if (!run.reload && !play('dry-fire', 0.7)) tone(230, 70, 0.07, 0.14)
			reload(run)
			return
		}
		if (run.cooldown) return
		const reserve = run.ammo.shotgun.reserve
		const targets = [...run.drones]
		const impacts = fire(run, camera.getWorldDirection(direction), aiming)
		if (!impacts) return
		if (run.ammo.shotgun.reserve > reserve) tone(680, 1240, 0.24, 0.16, 0.38)
		if (run.weapon === 'shotgun') shotgun()
		else if (!play(run.weapon + '-shot', run.weapon === 'm4' ? 0.89 : 1.08))
			gunshot(0)
		for (const { position, hit, robot } of impacts)
			scatter(position, hit ? 22 : robot ? 9 : 4)
		if (impacts.some(({ hit }) => hit)) {
			hitTime = 0.25
			// A drone that survives rings under the round.
			if (run.drones.length === targets.length) ricochet(4)
		}
		const struck = new Set(impacts.flatMap(({ robot }) => robot ?? []))
		for (const robot of struck) {
			hitTime = 0.25
			if (robot.health > 0)
				ricochet(robot.position.distanceTo(run.player), side(robot.position))
		}
		react()
		for (const drone of targets) {
			if (run.drones.includes(drone)) continue
			explode(drone.position, drone.dive)
			explosion(drone.position.distanceTo(run.player), side(drone.position))
		}
		if (run.weapon === 'shotgun') look(0, -WEAPONS.shotgun.kick)
		else {
			// Long bursts climb harder and wander to either side.
			const force = WEAPONS[run.weapon].climb * (0.7 + 0.5 * run.bloom)
			look(force * 0.75 * Math.sin(run.shots * 2.3), -force)
		}
	}
	/** Sound each step of a magazine change as the hand reaches it. */
	function handle(weapon: 'm4' | 'ak47', remaining: number) {
		const total = reloadTime(run)
		const cues = reloadCues(weapon, !run.ammo[weapon].loaded)
		const due = (at?: number) =>
			at !== undefined && total - remaining < at && total - run.reload >= at
		// Both recordings start with a slide that ends as the magazine locks.
		const slide = weapon === 'm4' ? 0.16 : 0.08
		if (due(cues.release)) play(weapon + '-reload', 0.24, { cutoff: 2600 })
		if (due(cues.seat - slide)) play(weapon + '-reload', 0.48)
		if (due(cues.rack)) play('shotgun-pump', 0.4)
	}
	/** Turn events from the simulation into sound, dust, blood and light. */
	function react() {
		for (const { type, robot, end, hit } of run.events.splice(0)) {
			const { position, kind } = robot
			const heavy = kind === 'sentinel'
			const distance = position.distanceTo(run.player)
			const middle = position.clone()
			middle.y += heavy ? 1.3 : 0.5
			const pan = side(middle)
			if (type === 'land') {
				landing(heavy, distance, pan)
				thud(position, heavy ? 1 : 0.45)
			}
			if (type === 'step') {
				footfall(heavy, distance, pan)
				if (heavy) thud(position, 0.09)
			}
			if (type === 'crouch') snarl(distance, pan)
			if (type === 'leap') leap(distance, pan)
			if (type === 'bite') {
				snap()
				wound(middle)
			}
			if (type === 'aim') charge(distance, pan)
			if (type === 'shot' && end) {
				gunshot(distance, pan)
				if (!hit) play('bullet-miss', 0.7, { delay: 0.03 })
				const from = rifle(robot, end, Boolean(hit))
				if (hit) wound(from ?? middle)
			}
			if (type === 'down') {
				explode(middle, undefined, heavy ? 0.5 : 0.34)
				explosion(distance + (heavy ? 5 : 9), pan)
				if (heavy)
					play('sentinel-down', 1 / (1 + distance * 0.12), { pan, delay: 0.15 })
			}
		}
	}
	function killedBy() {
		return run.killer ? `Killed by a ${run.killer}` : ''
	}
	/** One line on how close the run is, or was, to an escape. */
	function outlook(paused: boolean) {
		if (run.won) {
			if (!best) return 'First escape'
			const gap = (run.time - best).toFixed(1)
			if (Number(gap) === 0) return 'Level with your best'
			return run.time < best
				? `New best, ${gap.slice(1)} s faster`
				: `${gap} s off your best`
		}
		const active = run.powered.filter(Boolean).length
		if (active < 2) return `${active} of 2 power boxes restored`
		if (!run.gateTime) return paused ? 'Gate 07 is open' : 'Gate 07 was open'
		return paused
			? `Gate opens in ${Math.ceil(run.gateTime)} s`
			: `${Math.max(0.1, run.gateTime).toFixed(1)} s before the gate opened`
	}
	function showStats(paused: boolean) {
		const { time, kills, shots, hits, downed } = run
		menu.classList.add('report')
		element('mode').textContent = run.difficulty
		element('brief').textContent = [killedBy(), outlook(paused)]
			.filter(Boolean)
			.join('. ')
		element('time').textContent = time.toFixed(1)
		element('kills').textContent = String(kills)
		element('accuracy').textContent = shots
			? String(Math.round((100 * hits) / shots))
			: '–'
		element('percent').hidden = !shots
		element('hits').textContent = shots
			? `${hits} of ${shots} hit`
			: 'No shots fired'
		for (const kind of ['drone', 'hound', 'sentinel'] as const) {
			const count = element(kind + 's')
			count.textContent = String(downed[kind])
			count.parentElement?.classList.toggle('none', !downed[kind])
		}
		element('stats').hidden = false
	}
	function stop(paused: boolean) {
		state = paused ? 'paused' : 'over'
		keys.clear()
		aiming = false
		edgeTurn = 0
		cancelAnimationFrame(frameId)
		quiet()
		if (document.pointerLockElement === world) document.exitPointerLock()
		hud.hidden = true
		menu.hidden = false
		element('title').textContent = paused
			? 'Paused'
			: run.won
				? 'Extracted'
				: 'Signal lost'
		showStats(paused)
		element('quit').hidden = false
		// After a finished run, the main button already starts a new one.
		element('restart').hidden = !paused
		element('difficulty').hidden = paused
		action.textContent = paused ? 'Resume' : 'Retry'
		if (run.won && (!best || run.time < best)) {
			best = run.time
			showBest()
			try {
				localStorage.setItem('dead-air-best', String(best))
			} catch {
				element('best').textContent += ' · Session only'
			}
		}
	}
	/** Point at the power boxes and the gate, wherever they are on screen. */
	function placePins() {
		const points = [
			...SWITCHES.map((point) => point.clone().setY(2.1)),
			// The sign above the gate.
			EXIT.clone().setY(4.7),
		]
		briefing.querySelectorAll<HTMLElement>('.pin').forEach((pin, i) => {
			const { x, y } = points[i].project(camera)
			pin.style.left = 50 + x * 50 + '%'
			pin.style.top = 50 - y * 50 + '%'
		})
	}
	/** Explain the run before it starts. Nothing moves until the player is ready. */
	function brief() {
		enableSound()
		run = startRun(DIFFICULTIES[difficulty])
		yaw = stride = collapse = hitTime = toastTime = 0
		alerts.health = alerts.ammo = 0
		warned = { health: false, ammo: 0 }
		pitch = 0.055
		look(0, 0)
		draw(run, 0, false, 0)
		placePins()
		state = 'briefing'
		menu.hidden = true
		briefing.hidden = false
		element('go').focus()
	}
	function begin() {
		enableSound()
		// The first step brings in the first wave, ready for the display.
		if (state === 'briefing') update(run, 1 / 90)
		// Fill in the display before showing it. The first frame of a run can be
		// slow, and an empty display would jump into shape afterwards.
		draw(run, 0, aiming, stride)
		updateHud()
		state = 'active'
		menu.hidden = true
		briefing.hidden = true
		hud.hidden = false
		lastTime = performance.now()
		if (world.requestPointerLock) {
			world
				.requestPointerLock()
				?.catch(() =>
					message('Mouse to look  ·  E for power  ·  R to reload', 3),
				)
		}
		frameId = requestAnimationFrame(frame)
	}
	function restart() {
		if (state !== 'paused') return
		brief()
	}
	button.onclick = () => (state === 'paused' ? begin() : brief())
	element('go').onclick = begin
	window.addEventListener('resize', () => {
		if (state !== 'briefing') return
		draw(run, 0, false, 0)
		placePins()
	})
	element('restart').onclick = restart
	document.addEventListener('pointerlockchange', () => {
		if (!document.pointerLockElement && state === 'active') stop(true)
	})
	window.addEventListener('blur', () => {
		if (state === 'active') stop(true)
	})
	window.addEventListener('keydown', (event) => {
		if (guide?.open) return
		if (event.repeat) return
		const key = event.code
		if (key === 'KeyM') mute()
		if (key === 'KeyF') void fullscreen()
		if (key === 'KeyR' && state === 'paused') {
			restart()
			return
		}
		if (state !== 'active') return
		keys.add(key)
		if (key === 'KeyR' && run.health && reload(run)) burst(3300, 0.12, 0.18)
		if (key === 'KeyP' || key === 'Escape') stop(true)
		if (key === 'KeyJ') shoot()
		if (key === 'KeyE' && takeRifle(run)) {
			play('ammo-pickup', 0.58)
			message(WEAPONS[run.weapon].name + '  /  Hold fire for auto', 2)
		}
		const slot = ['Digit1', 'Digit2', 'Digit3'].indexOf(key)
		if (slot >= 0) {
			const weapon = slot === 0 ? 'shotgun' : RIFLES[slot - 1].weapon
			if (equip(run, weapon)) play('ammo-pickup', 0.3)
			else if (!run.ammo[weapon].owned)
				message('Find the ' + WEAPONS[weapon].name + ' in the depot')
		}
	})
	window.addEventListener('keyup', (event) => keys.delete(event.code))
	world.oncontextmenu = (e) => e.preventDefault()
	world.onmousedown = (e) => {
		if (state !== 'active') return
		if (e.button === 2) aiming = true
		if (e.button === 0) {
			keys.add('MouseLeft')
			shoot()
		}
	}
	window.addEventListener('mouseup', (event) => {
		if (event.button === 0) keys.delete('MouseLeft')
		if (event.button === 2) aiming = false
	})
	document.addEventListener('mousemove', (event) => {
		if (state !== 'active') return
		const locked = document.pointerLockElement === world
		const speed = locked ? 1 : 1.55
		look(event.movementX * speed, event.movementY * speed)
		edgeTurn = 0
		if (!locked) {
			if (event.clientX < 10) edgeTurn = -1
			if (event.clientX > innerWidth - 10) edgeTurn = 1
		}
	})
	function axis(plus: string, minus: string) {
		return Number(keys.has(plus)) - Number(keys.has(minus))
	}
	world.onmouseleave = () => {
		edgeTurn = 0
	}
	function tick(dt: number) {
		look(
			(axis('ArrowRight', 'ArrowLeft') + edgeTurn) * dt * 830,
			axis('ArrowDown', 'ArrowUp') * dt * 830,
		)
		const movement = new T.Vector3(
			axis('KeyD', 'KeyA'),
			0,
			axis('KeyS', 'KeyW'),
		).normalize()
		const speed = aiming
			? 2.45
			: keys.has('ShiftLeft') || keys.has('ShiftRight')
				? SPRINT_SPEED
				: 3.85
		const previous = run.player.clone()
		movePlayer(
			run,
			movement
				.applyAxisAngle(new T.Vector3(0, 1, 0), yaw)
				.multiplyScalar(dt * speed),
		)
		const distance = run.player.distanceTo(previous)
		// People lengthen their stride to go faster more than they quicken it:
		// about 2 steps a second while aiming, 2.4 at a walk, 3.2 at a sprint.
		const pace = distance / dt
		const cadence = pace > 0.2 ? 1.25 + 0.31 * pace : 0
		const before = stride
		stride += Math.PI * cadence * dt
		// The camera is lowest a quarter step before each multiple of pi.
		if (
			Math.floor(stride / Math.PI + 0.25) !==
			Math.floor(before / Math.PI + 0.25)
		) {
			const effort = (0.5 + pace * 0.08) * (0.85 + Math.random() * 0.3)
			if (!play('player-step', 0.3 * effort, { cutoff: 3200 }))
				burst(390, 0.19, 0.3 * effort)
		}
		const { health, drones, holdIndex, gateTime, reload: remaining } = run
		const { loaded, reserve } = run.ammo.shotgun
		update(run, dt, keys.has('KeyE'))
		if (run.ammo.shotgun.reserve > reserve) {
			message('+' + (run.ammo.shotgun.reserve - reserve) + ' shells')
			if (!play('ammo-pickup', 0.45)) tone(490, 820, 0.14, 0.14)
		}
		if (run.ammo.shotgun.loaded > loaded && !play('shell-load', 0.4))
			burst(3100, 0.14, 0.32)
		if (run.weapon !== 'shotgun' && remaining && run.reload)
			handle(run.weapon, remaining)
		strain(run.holdIndex >= 0 && run.hold > 0)
		if (holdIndex >= 0 && run.powered[holdIndex]) {
			if (!play('power-restored', 0.6)) tone(530, 940, 0.38, 0.24)
			const restored = run.powered.filter(Boolean).length
			const unlocked = RIFLES.find(({ switches }) => switches === restored)
			message(
				'Power restored  /  ' +
					(unlocked ? WEAPONS[unlocked.weapon].name + ' unlocked' : ''),
				3,
			)
		}
		if (gateTime > 2 && run.gateTime <= 2 && !play('gate-open', 0.7)) {
			burst(350, 1.52, 0.64)
			tone(150, 47, 1.85, 0.44)
		}
		if (run.health < health) {
			const blast = drones.some(
				(drone) =>
					!run.drones.includes(drone) &&
					drone.position.distanceTo(run.player) < 1,
			)
			impact(run.health, blast)
		}
		for (const drone of drones) {
			if (drone.dive && drone.cue !== 'launch') {
				drone.cue = 'launch'
				dive(drone.position.distanceTo(run.player), side(drone.position))
			} else if (drone.attackIn <= 1 && !drone.cue) {
				drone.cue = 'warning'
				spool(drone.position.distanceTo(run.player), side(drone.position))
			}
			if (!run.drones.includes(drone)) {
				const distance = drone.position.distanceTo(run.player)
				if (run.health < health && distance < 1) wound(drone.position)
				explode(drone.position, drone.dive)
				explosion(distance, side(drone.position))
			}
		}
		react()
		if (
			run.weapon !== 'shotgun' &&
			!run.cooldown &&
			!run.reload &&
			(keys.has('MouseLeft') || keys.has('KeyJ'))
		) {
			const ammo = run.ammo[run.weapon]
			if (ammo.loaded || ammo.reserve) shoot()
		}
		hitTime -= dt
		toastTime -= dt
		warn(dt)
	}
	/** Show a warning when things get worse, then leave it to the corner panel. */
	function warn(dt: number) {
		const health = lowHealth(run)
		const { loaded, reserve } = run.ammo[run.weapon]
		const empty = loaded + reserve === 0
		const ammo = empty ? 2 : lowAmmo(run) ? 1 : 0
		alerts.health -= dt
		alerts.ammo -= dt
		if (health && !warned.health) alerts.health = ALERT_TIME
		if (ammo > warned.ammo) alerts.ammo = ALERT_TIME
		if (!ammo) alerts.ammo = 0
		warned = { health, ammo }
	}
	function updateAlerts() {
		const { loaded, reserve } = run.ammo[run.weapon]
		const left = loaded + reserve
		element('vitals').classList.toggle('low', lowHealth(run))
		element('ammo').classList.toggle('low', lowAmmo(run))
		element('ammo').dataset.tag = left ? 'Low' : 'Empty'
		element('health-alert').hidden = alerts.health <= 0 || !run.health
		element('ammo-alert').hidden = alerts.ammo <= 0 || !run.health
		element('ammo-title').textContent = left
			? 'Low ammo'
			: run.weapon === 'shotgun'
				? 'No shells'
				: 'Out of rounds'
	}
	function updateHud() {
		const active = run.powered.filter(Boolean).length
		const step = active < 2 ? 0 : run.gateTime > 0 ? 1 : 2
		;[...element('mission').children].forEach((row, i) => {
			row.className = i < step ? 'done' : i === step ? 'now' : ''
		})
		element('restored').textContent = String(active)
		element('countdown').textContent = figures(Math.ceil(run.gateTime), 2)
		const remaining = enemiesLeft(run)
		const bonus = earnedWaveBonus(run)
		const flying = remaining === run.drones.length
		const wave = element('wave')
		wave.classList.toggle('bonus', bonus > 0)
		if (remaining) {
			const number = String(run.wave).padStart(2, '0')
			wave.textContent = `Wave ${number}  /  ${remaining} ${flying ? 'drone' : 'hostile'}${remaining === 1 ? '' : 's'}`
		} else {
			const result = bonus
				? `Clean sweep +${bonus} shell${bonus === 1 ? '' : 's'}`
				: 'Wave over'
			wave.textContent = `${result}  /  Next in ${run.spawnIn.toFixed(1)}s`
		}
		element('health').textContent = String(run.health)
		const { loaded, reserve } = run.ammo[run.weapon]
		element('weapon').textContent = WEAPONS[run.weapon].name
		const slots = ['1 Pump']
		for (const [i, { weapon }] of RIFLES.entries()) {
			if (run.ammo[weapon].owned) slots.push(i + 2 + ' ' + WEAPONS[weapon].name)
		}
		element('slots').textContent = slots.length > 1 ? slots.join('   ') : ''
		element('loaded').textContent = String(loaded).padStart(2, '0')
		element('reserve').textContent = String(reserve).padStart(2, '0')
		element('reticle').classList.toggle('hit', hitTime > 0)
		element('reticle').classList.toggle('aim', aiming)
		// The ring shows where a rifle round fired from the hip can land.
		const cone =
			(Math.tan(rifleSpread(run, false)) * innerHeight) /
			Math.tan(T.MathUtils.degToRad(camera.fov / 2))
		const ring = run.weapon === 'shotgun' || aiming ? '' : cone + 'px'
		element('reticle').style.width = element('reticle').style.height = ring
		updateAlerts()
		element('death').hidden = run.health > 0
		element('killer').textContent = killedBy()
		element('reticle').hidden = !run.health
		element('markers').hidden = !run.health
		let prompt = toastTime > 0 ? toast : ''
		const approaching =
			!prompt &&
			SWITCHES.some(
				(point, i) => !run.powered[i] && point.distanceTo(run.player) < 6,
			)
		if (approaching) prompt = 'Walk up to the box, then hold'
		const armed = Object.values(run.ammo).some(
			(ammo) => ammo.loaded + ammo.reserve > 0,
		)
		if (!loaded && !run.reload)
			prompt = reserve
				? 'R   /   Reload'
				: alerts.ammo > 0
					? ''
					: 'Out of ammo   /   ' + (armed ? 'Switch weapons' : 'Keep moving')
		const pickup = nearbyRifle(run)
		if (pickup) prompt = 'E   /   Take ' + WEAPONS[pickup.weapon].name
		if (run.holdIndex >= 0)
			prompt =
				'Hold E   /   Power ' +
				(run.holdIndex ? 'B' : 'A') +
				'   ' +
				figures(Math.floor(run.hold * 100), 3) +
				'%'
		if (!run.health) prompt = ''
		element('prompt').hidden = !prompt
		element('hint').textContent = prompt
		element('hint-key').hidden = !prompt.endsWith('then hold')
		const targets: { x: number; y: number }[] = []
		const threat = element('threat')
		threat.hidden = true
		let urgent = Infinity
		let nearest = Infinity
		let pan = 0
		for (const drone of run.drones) {
			const local = camera.worldToLocal(drone.position.clone())
			const distance = local.length()
			if (distance < nearest) {
				nearest = distance
				pan = local.x / Math.max(distance, 0.01)
			}
			const screen = drone.position.clone().project(camera)
			if (local.z < 0 && Math.abs(screen.x) <= 1 && Math.abs(screen.y) <= 1) {
				targets.push({ x: 50 + screen.x * 50, y: 50 - screen.y * 50 })
				continue
			}
			if (drone.attackIn > 2 || drone.attackIn >= urgent) continue
			// A missed dive can keep flying while the next attacker is lining up.
			if (
				drone.dive &&
				drone.dive.dot(run.player.clone().sub(drone.position)) <= 0
			)
				continue
			urgent = drone.attackIn
			threat.hidden = false
			threat.style.transform =
				'translate(-50%,-50%) rotate(' + Math.atan2(local.x, -local.z) + 'rad)'
		}
		for (const robot of robots(run)) {
			const middle = robot.position.clone()
			middle.y += robot.kind === 'sentinel' ? 1.2 : 0.5
			const local = camera.worldToLocal(middle.clone())
			const screen = middle.project(camera)
			if (local.z < 0 && Math.abs(screen.x) <= 1 && Math.abs(screen.y) <= 1) {
				targets.push({ x: 50 + screen.x * 50, y: 50 - screen.y * 50 })
				continue
			}
			const attacking = ['crouch', 'leap', 'aim', 'burst'].includes(robot.state)
			const close = robot.kind === 'hound' && local.length() < 6
			const urgency = attacking ? 0 : close ? 1.5 : Infinity
			if (urgency >= urgent) continue
			urgent = urgency
			threat.hidden = false
			threat.style.transform =
				'translate(-50%,-50%) rotate(' + Math.atan2(local.x, -local.z) + 'rad)'
		}
		rotor(Math.min(1, 7 / nearest), pan, run.time)
		surroundings(run.health > 0, lowHealth(run))
		markers.forEach(({ label, place }) => {
			const drop = place.kind === 'drop' ? run.drops[place.index] : undefined
			const point =
				place.kind === 'drop' ? drop?.position.clone().setY(0.6) : place.point
			if (!point) {
				label.hidden = true
				return
			}
			const meters = point.distanceTo(run.player)
			let name: string
			switch (place.kind) {
				case 'switch':
					label.hidden = run.powered[place.index]
					name = place.index ? 'B' : 'A'
					break
				case 'exit':
					label.hidden = active < 2
					name = 'Exit'
					break
				case 'rifle':
					label.hidden =
						!availableRifles(run).includes(place.rifle) ||
						place.rifle === pickup
					name = WEAPONS[place.rifle.weapon].name
					break
				case 'cache':
					label.hidden =
						run.collected[place.index] ||
						(meters > 12 && !lowAmmo(run, 'shotgun'))
					name = '+4'
					break
				case 'drop':
					label.hidden = meters > 14
					name = '+' + drop?.shells
					break
			}
			if (label.hidden) return
			const local = camera.worldToLocal(point.clone())
			const p = point.clone().project(camera)
			const behind = local.z >= 0
			// With few shells left, keep pointing at a case outside the view.
			const guided =
				place.kind === 'switch' ||
				place.kind === 'exit' ||
				(place.kind === 'cache' && lowAmmo(run, 'shotgun'))
			if (!guided && (behind || Math.abs(p.x) > 1)) {
				label.hidden = true
				return
			}
			const side = behind ? (local.x < 0 ? -1 : 1) : p.x
			const left = T.MathUtils.clamp(50 + side * 50, 7, 93)
			const top = T.MathUtils.clamp(
				behind ? 64 : (place.kind === 'rifle' ? 36 : 42) - p.y * 50,
				16,
				81,
			)
			label.style.left = left + '%'
			label.style.top = top + '%'
			const overlaps = targets.some(
				(target) =>
					Math.abs(target.x - left) < 6 && Math.abs(target.y - top) < 5,
			)
			label.style.opacity = overlaps ? '0.14' : ''
			label.textContent =
				(side <= -1 ? '‹ ' : '') +
				name +
				'  ' +
				figures(Math.ceil(meters), 2) +
				'm' +
				(side >= 1 ? ' ›' : '')
		})
	}
	function frame(time: number) {
		if (state !== 'active') return
		const dt = Math.min(0.1, Math.max(0, (time - lastTime) / 1000))
		lastTime = time
		const steps = Math.max(1, Math.ceil(dt * 90))
		for (let i = 0; i < steps && run.health; i++) {
			tick(dt / steps)
			if (run.won) {
				stop(false)
				return
			}
		}
		if (!run.health) {
			collapse += dt
			rotor(0, 0, 0)
			if (collapse > 2.6) {
				stop(false)
				return
			}
		}
		draw(run, dt, aiming, stride)
		updateHud()
		frameId = requestAnimationFrame(frame)
	}
	draw(run, 0, false, 0)
	action.textContent = 'Play'
	button.disabled = false
}

boot(canvas, start).catch((error) => {
	action.textContent = 'Unable to load'
	start.classList.add('failed')
	element('brief').textContent = 'Check WebGL 2 support and reload the page.'
	console.error(error)
})
