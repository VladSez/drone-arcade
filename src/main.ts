import * as T from 'three'
import { makeView } from './render.ts'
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
	fire,
	jump,
	lowAmmo,
	lowHealth,
	movePlayer,
	nearMedkit,
	reload,
	startRun,
	update,
} from './simulation.ts'
import { robots } from './ground.ts'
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
/** The bodycam look is on unless the player turned it off in this browser. */
let bodycam = true
try {
	bodycam = localStorage.getItem('dead-air-camera') !== 'clean'
} catch {
	// Without storage, every visit starts with the bodycam.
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
	const {
		camera,
		draw,
		explode,
		locate,
		rifle,
		scatter,
		setBodycam,
		thud,
		wound,
	} = await makeView(world, false, loading)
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
	/** How far a sound sits to the left (-) or right (+), kept in both ears. */
	function side(position: T.Vector3) {
		const local = camera.worldToLocal(position.clone())
		return (0.7 * local.x) / Math.max(1, local.length())
	}
	function shoot() {
		if (!run.health) return
		if (!run.shells) {
			if (!run.reload && !play('dry-fire', 0.7)) tone(230, 70, 0.07, 0.14)
			reload(run)
			return
		}
		const reserve = run.reserve
		const targets = [...run.drones]
		const impacts = fire(run, camera.getWorldDirection(direction), aiming)
		if (!impacts) return
		if (run.reserve > reserve) tone(680, 1240, 0.24, 0.16, 0.38)
		shotgun()
		for (const { position, hit, robot, box, piece } of impacts)
			if (!box && !piece?.wood) scatter(position, hit ? 5 : robot ? 9 : 4)
		if (impacts.some(({ box, piece }) => box || piece?.wood)) {
			burst(3500, 0.14, 0.65, 0.04)
			burst(720, 0.34, 0.72, 0.07)
			burst(2400, 0.09, 0.31, 0.14)
		}
		const wreckHit = impacts.find(({ piece }) => piece && !piece.wood)
		if (wreckHit)
			ricochet(
				wreckHit.position.distanceTo(run.player),
				side(wreckHit.position),
			)
		const struck = new Set(impacts.flatMap(({ robot }) => robot ?? []))
		for (const robot of struck) {
			hitTime = 0.25
			if (robot.health > 0)
				ricochet(robot.position.distanceTo(run.player), side(robot.position))
		}
		react()
		for (const drone of targets) {
			if (run.drones.includes(drone)) continue
			hitTime = 0.25
			explode(drone.position, drone.dive)
			explosion(drone.position.distanceTo(run.player), side(drone.position))
		}
		look(0, -14)
	}
	/** Turn events from the simulation into sound, dust, blood and light. */
	function react() {
		for (const { type, robot, from, end, hit } of run.events.splice(0)) {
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
			if (type === 'shot' && from && end) {
				gunshot(distance, pan)
				if (!hit) play('bullet-miss', 0.7, { delay: 0.03 })
				rifle(from, end, Boolean(hit))
				if (hit) wound(from)
			}
			if (type === 'down') {
				explode(robot.impact?.point ?? middle, undefined, heavy ? 0.28 : 0.34)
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
			: 'No shells fired'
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
		if (key === 'KeyJ') shoot()
	})
	window.addEventListener('keyup', (event) => keys.delete(event.code))
	world.oncontextmenu = (e) => e.preventDefault()
	world.onmousedown = (e) => {
		if (state !== 'active') return
		if (e.button === 2) aiming = true
		if (e.button === 0) shoot()
	}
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
		const cadence = pace > 0.2 && !run.airborne ? 1.25 + 0.31 * pace : 0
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
		if (jumpTime > 0 && jump(run)) {
			jumpTime = 0
			if (!play('player-step', 0.24, { cutoff: 2400 })) burst(520, 0.12, 0.2)
		}
		jumpTime -= dt
		const { health, reserve, shells, drones, holdIndex, gateTime } = run
		const { airborne } = run
		const healed = run.healed.filter(Boolean).length
		update(run, dt, keys.has('KeyE'))
		if (airborne && !run.airborne) {
			if (!play('player-step', 0.55, { cutoff: 3600 })) burst(300, 0.2, 0.4)
			tone(92, 46, 0.13, 0.16)
		}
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
			message('Power restored  /  ' + (holdIndex ? 'B' : 'A'))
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
		if (approaching) prompt = 'Walk up to the box, then hold'
		if (toastTime <= 0 && run.health === 100 && nearMedkit(run) >= 0)
			prompt = 'Medkit   /   Health is full'
		if (!run.shells && !run.reload)
			prompt = run.reserve
				? 'R   /   Reload'
				: alerts.ammo > 0
					? ''
					: 'Out of shells   /   Keep moving'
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
			middle.y += robot.kind === 'sentinel' ? 1.2 : 0.5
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
		rotor(Math.min(1, 7 / nearest), pan, run.time)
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
			advanceJump(run, dt)
			rotor(0, 0, 0)
			if (collapse > 2.6) {
				stop(false)
				return
			}
		}
		const clatter = draw(run, dt, aiming, stride)
		if (clatter) {
			const { position, wood, strength } = clatter
			const volume = strength / (1 + 0.25 * position.distanceTo(run.player))
			if (wood) burst(1150, 0.12, volume * 0.55)
			else
				play('metal-hit', volume * 0.42, { pan: side(position), cutoff: 3800 })
		}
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
