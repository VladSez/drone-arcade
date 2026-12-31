import * as T from 'three'
import { makeView } from './render.ts'
import { jumpSound, landSound, makeFeedback, walkPlayer } from './feedback.ts'
import {
	CACHE,
	DIFFICULTIES,
	EXIT,
	MEDKITS,
	SPRINT_SPEED,
	SWITCHES,
	advanceJump,
	earnedWaveBonus,
	enemiesLeft,
	jump,
	lowAmmo,
	lowHealth,
	nearMedkit,
	reload,
	startRun,
	update,
} from './simulation.ts'
import { type Enemy, HOUND_SCALE, SENTINEL_SCALE, robots } from './ground.ts'
import {
	type Encounter,
	ENCOUNTERS,
	encounterKeyDown,
	firstEncounter,
} from './encounters.ts'
import {
	burst,
	enableSound,
	hear,
	impact,
	play,
	quiet,
	rotors,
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
const intro = element('encounter')
const resume = element('encounter-resume')
const target = element('encounter-target')
const seen = new Set<Enemy>()
const ENEMIES = ['drone', 'hound', 'sentinel'] as const
const ENCOUNTER_LEAD_MS = 350
const ZOOM_MS = 420
const ENEMY_PAUSE_SECONDS = 0.6
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const ALERT_TIME = 4
const keys = new Set<string>()
let difficulty = 0
let run = startRun('Normal')
type Introduction = Encounter & { zoomAt: number }
type GameState =
	'menu' | 'briefing' | 'active' | Introduction | 'paused' | 'over'
function isIntroduction(state: GameState): state is Introduction {
	return typeof state === 'object'
}
let state: GameState = 'menu'
let aiming = false
let yaw = 0
let pitch = 0
let stride = 0
let collapse = 0
let hitTime = 0
/** Seconds left to act on a jump pressed just before landing. */
let jumpTime = 0
let toast = ''
let toastTime = 0
/** Seconds left on each warning, and what the last one was about. */
const alerts = { health: 0, ammo: 0 }
let warned = { health: false, ammo: 0 }
let lastTime = 0
let edgeTurn = 0
let frameId = 0
let best = 0
let sessionOnly = false
try {
	const saved = Number(localStorage.getItem('dead-air-best'))
	if (Number.isFinite(saved) && saved > 0) best = saved
} catch {
	element('best').textContent = 'Best time won’t be saved'
}

function showBest(label = 'Best escape') {
	if (!best) return
	element('best').textContent =
		`${label}  ${best.toFixed(1)} s` + (sessionOnly ? ' · Session only' : '')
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
element('controls').onclick = () => {
	guide.showModal()
	// Opening focuses the button at the end, which scrolls past the keys.
	guide.scrollTop = 0
}
element('difficulty').onclick = () => {
	difficulty = (difficulty + 1) % DIFFICULTIES.length
	element('level').textContent = DIFFICULTIES[difficulty]
}
/** The bodycam look is on unless the player turned it off in this browser. */
let bodycam = true
try {
	bodycam = localStorage.getItem('dead-air-camera') !== 'clean'
	for (const enemy of ENEMIES) {
		if (localStorage.getItem('dead-air-seen-' + enemy) === '1') seen.add(enemy)
	}
} catch {
	// Without storage, camera and encounter preferences last for this visit.
}
function showCamera() {
	element('lens').textContent = bodycam ? 'Bodycam' : 'Clean'
}
showCamera()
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
	const view = await makeView(world, false, loading)
	const { camera, draw, locate, setBodycam } = view
	const { clatter, followDrones, react, shoot } = makeFeedback(view)
	setBodycam(bodycam)
	// The empty places follow shells dropped by sentinels.
	const places = [...SWITCHES, ...CACHE, EXIT, null, null, null, ...MEDKITS]
	const markers = places.map((point, i) => {
		const label = document.createElement('span')
		label.className = i === 4 ? 'exit' : i >= 8 ? 'aid' : i >= 2 ? 'cache' : ''
		element('markers').append(label)
		return { label, point }
	})
	const direction = new T.Vector3()
	function look(x: number, y: number) {
		const speed = aiming ? 0.00128 : 0.0022
		yaw -= x * speed
		pitch = T.MathUtils.clamp(pitch - y * speed, -1.47, 1.47)
		camera.rotation.set(pitch, yaw, 0)
	}
	function pullTrigger() {
		if (!run.health) return
		if (!run.shells) {
			if (!run.reload && !play('dry-fire', 0.7)) tone(230, 70, 0.07, 0.14)
			reload(run)
			return
		}
		const shot = shoot(run, aiming)
		if (!shot) return
		if (shot.hit) hitTime = 0.25
		look(0, -14 * run.weapon.recoil)
	}
	function killedBy() {
		return run.killer ? `Killed by a ${run.killer}` : ''
	}
	/** One line on how close the run is, or was, to an escape. */
	function outlook(paused: boolean) {
		if (run.won) {
			if (!best) return 'First escape through Gate 07.'
			// Compare the displayed times so the difference agrees with the record.
			const gap = Number(run.time.toFixed(1)) - Number(best.toFixed(1))
			if (!gap) {
				return run.time < best
					? 'You beat your best time by less than 0.1 s.'
					: 'You matched your best time.'
			}
			return gap < 0
				? `You beat your best time of ${best.toFixed(1)} s by ${(-gap).toFixed(1)} s.`
				: `${gap.toFixed(1)} s off your best time.`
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
		element('mode').textContent = run.difficulty
		element('brief').textContent = [killedBy(), outlook(paused)]
			.filter(Boolean)
			.join(run.gateTime && run.powered.every(Boolean) ? ', ' : '. ')
		element('time').textContent = time.toFixed(1)
		element('time-label').textContent = run.won ? 'Escape time' : 'Survived'
		element('kills').textContent = String(kills)
		element('accuracy').textContent = shots
			? String(Math.round((100 * hits) / shots))
			: '–'
		element('percent').hidden = !shots
		element('accuracy').title = shots
			? `${hits} of ${shots} hit`
			: 'No shells fired'
		for (const kind of ENEMIES) {
			const count = element(kind + 's')
			count.textContent = String(downed[kind])
			const label = count.nextElementSibling
			if (label) label.textContent = downed[kind] === 1 ? kind : kind + 's'
			count.parentElement?.classList.toggle('none', !downed[kind])
		}
		element('stats').hidden = false
	}
	function stop(paused: boolean) {
		state = paused ? 'paused' : 'over'
		intro.hidden = true
		keys.clear()
		aiming = false
		edgeTurn = 0
		cancelAnimationFrame(frameId)
		quiet()
		if (document.pointerLockElement === world) document.exitPointerLock()
		hud.hidden = true
		menu.hidden = false
		const title = paused ? 'Paused' : run.won ? 'Victory' : 'Defeat'
		menu.dataset.report = title.toLowerCase()
		element('title').textContent = title
		showStats(paused)
		element('menu-footer').prepend(element('settings'))
		element('quit').hidden = false
		// After a finished run, the main button already starts a new one.
		element('restart').hidden = !paused
		element('difficulty').hidden = paused
		action.textContent = paused ? 'Resume' : run.won ? 'Play again' : 'Retry'
		if (run.won && (!best || run.time < best)) {
			best = run.time
			try {
				localStorage.setItem('dead-air-best', String(best))
				sessionOnly = false
			} catch {
				sessionOnly = true
			}
			showBest('New best')
		} else showBest()
	}
	/** Point at the power boxes and the gate, wherever they are on screen. */
	function placePins() {
		const points = [
			...SWITCHES.map((point) => point.clone().setY(2.1)),
			// The sign above the gate.
			EXIT.clone().setY(4.7),
		]
		briefing.querySelectorAll<HTMLElement>('.pin').forEach((pin, i) => {
			const { x, y } = locate(points[i])
			pin.style.left = 50 + x * 50 + '%'
			pin.style.top = 50 - y * 50 + '%'
		})
	}
	function switchCamera() {
		bodycam = !bodycam
		setBodycam(bodycam)
		showCamera()
		if (state === 'briefing') {
			draw(run, 0, false, 0)
			placePins()
		}
		if (state === 'active') message(bodycam ? 'Bodycam on' : 'Bodycam off')
		try {
			localStorage.setItem('dead-air-camera', bodycam ? 'bodycam' : 'clean')
		} catch {
			// The choice still lasts until the page closes.
		}
	}
	element('camera').onclick = switchCamera
	/** Explain the run before it starts. Nothing moves until the player is ready. */
	function brief() {
		enableSound()
		run = startRun(DIFFICULTIES[difficulty])
		yaw = stride = collapse = hitTime = toastTime = jumpTime = 0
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
		if (world.requestPointerLock && document.pointerLockElement !== world) {
			world
				.requestPointerLock()
				?.catch(() =>
					message('Mouse to look  ·  E for power  ·  R to reload', 3),
				)
		}
		checkEncounter()
		frameId = requestAnimationFrame(frame)
	}
	function checkEncounter() {
		const encounter = firstEncounter(run, seen, camera, (subject) =>
			view.focusPoint(run, subject),
		)
		if (!encounter) return
		const { enemy, distance } = encounter
		state = { ...encounter, zoomAt: performance.now() + ENCOUNTER_LEAD_MS }
		quiet()
		target.hidden = true
		jumpTime = edgeTurn = 0
		const { marker, dodge, attack } = ENCOUNTERS[enemy]
		element('encounter-name').textContent = enemy
		element('encounter-range').textContent = distance.toFixed(1) + ' m'
		element('encounter-icon').setAttribute('href', '#' + enemy + '-icon')
		element('encounter-marker').textContent = marker
		element('encounter-dodge').textContent = dodge
		element('encounter-attack').textContent = attack
		resume.onclick = () => {
			if (intro.hidden) return
			cancelAnimationFrame(frameId)
			seen.add(enemy)
			try {
				localStorage.setItem('dead-air-seen-' + enemy, '1')
			} catch {
				// The in-memory set still covers retries.
			}
			intro.hidden = true
			run.enemiesPausedUntil = run.time + ENEMY_PAUSE_SECONDS
			begin()
		}
	}
	function zoom(encounter: Encounter, progress: number) {
		const { x, y, size } = view.drawEncounter(encounter, progress)
		target.hidden = progress < 0.9
		if (target.hidden) return
		target.style.left = 50 + x * 50 + '%'
		target.style.top = 50 - y * 50 + '%'
		target.style.width = size * 100 + 'vh'
	}
	function restart() {
		if (state !== 'paused') return
		brief()
	}
	button.onclick = () => (state === 'paused' ? begin() : brief())
	element('go').onclick = begin
	window.addEventListener('resize', () => {
		if (isIntroduction(state) && !target.hidden) zoom(state, 1)
		if (state !== 'briefing') return
		draw(run, 0, false, 0)
		placePins()
	})
	element('restart').onclick = restart
	document.addEventListener('pointerlockchange', () => {
		if (
			!document.pointerLockElement &&
			(state === 'active' || isIntroduction(state))
		)
			stop(true)
	})
	window.addEventListener('blur', () => {
		if (state === 'active' || isIntroduction(state)) stop(true)
	})
	window.addEventListener('keydown', (event) => {
		if (guide?.open) return
		if (isIntroduction(state)) {
			event.preventDefault()
			if (encounterKeyDown(keys, event) === 'dismiss') resume.click()
			return
		}
		if (event.repeat) return
		const key = event.code
		if (key === 'KeyM') mute()
		if (key === 'KeyF') void fullscreen()
		if (key === 'KeyB') switchCamera()
		if (key === 'KeyR' && state === 'paused') {
			restart()
			return
		}
		if (state !== 'active') return
		keys.add(key)
		if (key === 'Space') {
			event.preventDefault()
			jumpTime = 0.2
		}
		if (key === 'KeyR' && run.health && reload(run)) burst(3300, 0.12, 0.18)
		if (key === 'KeyP' || key === 'Escape') stop(true)
		if (key === 'KeyJ') pullTrigger()
	})
	window.addEventListener('keyup', (event) => keys.delete(event.code))
	world.oncontextmenu = intro.oncontextmenu = (event) => event.preventDefault()
	window.addEventListener('mousedown', (event) => {
		if (isIntroduction(state)) {
			event.preventDefault()
			resume.click()
			return
		}
		if (state !== 'active' || event.target !== world) return
		if (event.button === 2) aiming = true
		if (event.button === 0) pullTrigger()
	})
	window.addEventListener('mouseup', (event) => {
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
		stride = walkPlayer(
			run,
			movement
				.applyAxisAngle(new T.Vector3(0, 1, 0), yaw)
				.multiplyScalar(dt * speed),
			stride,
			dt,
		)
		if (jumpTime > 0 && jump(run)) {
			jumpTime = 0
			jumpSound()
		}
		jumpTime -= dt
		const { health, reserve, shells, drones, holdIndex, gateTime } = run
		const { airborne } = run
		const healed = run.healed.filter(Boolean).length
		update(run, dt, keys.has('KeyE'))
		if (airborne && !run.airborne) landSound()
		if (run.reserve > reserve) {
			message('+' + (run.reserve - reserve) + ' shells')
			if (!play('ammo-pickup', 0.45)) tone(490, 820, 0.14, 0.14)
		}
		if (run.healed.filter(Boolean).length > healed) {
			message(`+${Math.max(0, run.health - health)} health`)
			play('ammo-pickup', 0.3)
			tone(392, 523, 0.2, 0.12)
			tone(523, 784, 0.32, 0.12, 0.12)
		}
		if (run.shells > shells && !play('shell-load', 0.4)) burst(3100, 0.14, 0.32)
		strain(run.holdIndex >= 0 && run.hold > 0)
		if (holdIndex >= 0 && run.powered[holdIndex]) {
			if (!play('power-restored', 0.6)) tone(530, 940, 0.38, 0.24)
			message(`Power ${holdIndex ? 'B' : 'A'} restored`)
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
		followDrones(run, drones, health)
		react(run)
		hitTime -= dt
		toastTime -= dt
		warn(dt)
	}
	/** Show a warning when things get worse, then leave it to the corner panel. */
	function warn(dt: number) {
		const health = lowHealth(run)
		const empty = run.shells + run.reserve === 0
		const ammo = empty ? 2 : lowAmmo(run) ? 1 : 0
		alerts.health -= dt
		alerts.ammo -= dt
		if (health && !warned.health) alerts.health = ALERT_TIME
		if (ammo > warned.ammo) alerts.ammo = ALERT_TIME
		if (!ammo) alerts.ammo = 0
		if (!health) alerts.health = 0
		warned = { health, ammo }
	}
	function updateAlerts() {
		const left = run.shells + run.reserve
		element('vitals').classList.toggle('low', lowHealth(run))
		element('ammo').classList.toggle('low', lowAmmo(run))
		element('ammo').dataset.tag = left ? 'Low' : 'Empty'
		element('health-alert').hidden = alerts.health <= 0 || !run.health
		element('ammo-alert').hidden = alerts.ammo <= 0 || !run.health
		element('ammo-title').textContent = left ? 'Low ammo' : 'No shells'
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
		element('shells').textContent = String(run.shells).padStart(2, '0')
		element('reserve').textContent = String(run.reserve).padStart(2, '0')
		element('reticle').classList.toggle('hit', hitTime > 0)
		element('reticle').classList.toggle('aim', aiming)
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
		if (approaching) prompt = 'Walk up to the box, then hold [E]'
		if (toastTime <= 0 && run.health === 100 && nearMedkit(run) >= 0)
			prompt = 'Health is already full'
		if (!run.shells && !run.reload)
			prompt = run.reserve
				? '[R] Reload'
				: alerts.ammo > 0
					? ''
					: 'Out of shells, keep moving'
		if (run.holdIndex >= 0)
			prompt =
				'Hold [E] Power ' +
				(run.holdIndex ? 'B' : 'A') +
				'   ' +
				figures(Math.floor(run.hold * 100), 3) +
				'%'
		if (!run.health) prompt = ''
		element('prompt').hidden = !prompt
		// A letter in brackets is drawn as a key.
		const [before, key = '', after = ''] = prompt.split(/\[(\w)\]/)
		element('hint').textContent = before
		element('hint-key').textContent = key
		element('hint-key').hidden = !key
		element('hint-end').textContent = after
		const targets: { x: number; y: number }[] = []
		const threat = element('threat')
		threat.hidden = true
		let urgent = Infinity
		for (const drone of run.drones) {
			const local = camera.worldToLocal(drone.position.clone())
			const screen = locate(drone.position)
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
			middle.y +=
				robot.kind === 'sentinel' ? 1.2 * SENTINEL_SCALE : 0.5 * HOUND_SCALE
			const local = camera.worldToLocal(middle.clone())
			const screen = locate(middle)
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
		hear(camera.position, camera.getWorldDirection(direction), run.obstacles)
		rotors(run.drones, run.time)
		surroundings(run.health > 0, lowHealth(run))
		markers.forEach(({ label, point: fixed }, i) => {
			const drop = run.drops[i - 5]
			const aid = i >= 8
			const point = fixed ?? drop?.position.clone().setY(0.6)
			if (!point) {
				label.hidden = true
				return
			}
			const meters = point.distanceTo(run.player)
			label.hidden =
				i === 4
					? active < 2
					: aid
						? run.healed[i - 8] ||
							run.health === 100 ||
							(meters > 12 && !lowHealth(run))
						: i >= 5
							? meters > 14
							: i < 2
								? run.powered[i]
								: run.collected[i - 2] || (meters > 12 && !lowAmmo(run))
			if (label.hidden) return
			const local = camera.worldToLocal(point.clone())
			const p = locate(point)
			const behind = local.z >= 0
			// With few shells left, keep pointing at a case outside the view.
			const guided =
				i < 2 || i === 4 || (i < 4 && lowAmmo(run)) || (aid && lowHealth(run))
			if (!guided && (behind || Math.abs(p.x) > 1)) {
				label.hidden = true
				return
			}
			const side = behind ? (local.x < 0 ? -1 : 1) : p.x
			const left = T.MathUtils.clamp(50 + side * 50, 7, 93)
			const top = T.MathUtils.clamp(behind ? 64 : 42 - p.y * 50, 16, 81)
			label.style.left = left + '%'
			label.style.top = top + '%'
			const overlaps = targets.some(
				(target) =>
					Math.abs(target.x - left) < 6 && Math.abs(target.y - top) < 5,
			)
			label.style.opacity = overlaps ? '0.14' : ''
			const name =
				['A', 'B', '+4', '+4', 'Exit'][i] ??
				(aid ? 'Medkit' : '+' + drop.shells)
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
		if (state !== 'active' && !isIntroduction(state)) return
		if (isIntroduction(state)) {
			if (time < state.zoomAt) {
				frameId = requestAnimationFrame(frame)
				return
			}
			intro.hidden = false
			const progress = reducedMotion.matches
				? 1
				: T.MathUtils.clamp((time - state.zoomAt) / ZOOM_MS, 0, 1)
			zoom(state, progress)
			if (progress < 1) frameId = requestAnimationFrame(frame)
			else {
				tone(840, 420, 0.13, 0.09)
				tone(1250, 1150, 0.11, 0.05, 0.12)
				resume.focus()
			}
			return
		}
		const dt = T.MathUtils.clamp((time - lastTime) / 1000, 0, 0.1)
		lastTime = time
		const steps = Math.ceil(dt * 90)
		for (let i = 0; i < steps && run.health; i++) {
			tick(dt / steps)
			if (run.won) {
				stop(false)
				return
			}
		}
		if (!run.health) {
			collapse += dt
			advanceJump(run, dt)
			rotors([], 0)
			if (collapse > 2.6) {
				stop(false)
				return
			}
		}
		clatter(run, draw(run, dt, aiming, stride))
		updateHud()
		if (seen.size < ENEMIES.length) checkEncounter()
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
