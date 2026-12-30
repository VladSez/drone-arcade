import '../src/style.css'
import { makeView } from '../src/render.ts'
import { MEDKITS, startRun, update } from '../src/simulation.ts'

const canvas = document.querySelector('canvas')
if (!canvas) throw new Error('Missing canvas')
const { camera, draw, explode, setBodycam, wound } = await makeView(
	canvas,
	new URLSearchParams(location.search).get('view') === 'medkit',
)
setBodycam(new URLSearchParams(location.search).has('bodycam'))
const run = startRun('Normal')
update(run, 0.01)
run.time = 1.6
const drone = run.drones[0]
drone.position.set(-0.74, 2.01, 10.45)
drone.phase = -2.2
const query = new URLSearchParams(location.search)
const view = query.get('view')
const moment = Number(query.get('t') ?? 0.12)
if (view === 'aim') drone.position.set(0.9, 2.1, 8.5)
if (view === 'bay') {
	run.player.set(-8, 1.66, 4)
	camera.rotation.set(0.05, -0.97, 0)
	drone.position.set(-3.2, 2.4, 0.4)
}
if (view === 'near') {
	drone.position.set(-0.23, 1.92, 11.88)
	camera.rotation.x = 0.14
}
if (view === 'medkit') {
	// Circle one medkit: ?view=medkit&d=1.2&turn=0.7&y=1
	const [, kit] = MEDKITS
	const distance = Number(query.get('d') ?? 1.2)
	const turn = Number(query.get('turn') ?? -0.6)
	const height = Number(query.get('y') ?? 0.9)
	run.player.set(
		kit.x + Math.sin(turn) * distance,
		height,
		kit.z + Math.cos(turn) * distance,
	)
	camera.rotation.set(Math.atan2(0.22 - height, distance), turn, 0)
}
if (view === 'floor') camera.rotation.x = -0.58
// Freeze an effect at a chosen moment, for example ?view=blast&t=0.4
function advance(seconds: number) {
	for (let i = 0; i < Math.round(seconds * 60); i++) draw(run, 1 / 60, false, 0)
}
if (view === 'blast' || view === 'wound' || view === 'death') {
	const wreck = drone.position.clone()
	run.drones = []
	advance(0.1)
	if (view === 'blast') {
		wreck.set(-0.7, 2.3, Number(query.get('z') ?? 8.6))
		explode(wreck)
	} else {
		wreck.copy(run.player).add({ x: 0.5, y: 0.2, z: -0.7 })
		run.health = view === 'death' ? 0 : 66
		wound(wreck)
		explode(wreck)
	}
	advance(moment)
}
function render() {
	draw(
		run,
		moment && /blast|wound|death/.test(view ?? '') ? 0 : 1,
		view === 'aim',
		0,
	)
}
render()
window.addEventListener('resize', render)
document.title = 'Ready • Dead Air'
if (view === 'timing') {
	let count = 0
	let started = 0
	const wreck = run.player.clone()
	function step(now: number) {
		if (count === 5) started = now
		run.time += 0.016
		camera.rotation.y = 0.3 * Math.sin(run.time)
		// Add &stress to overlap blasts and hits, including one beside the camera.
		if (query.has('stress') && count % 20 === 5) {
			wreck
				.copy(run.player)
				.add({ x: 0.5, y: 0.3, z: count % 40 === 5 ? -0.8 : -4 })
			explode(wreck)
			wound(wreck)
		}
		draw(run, 0.016, false, 0)
		if (++count < 66) requestAnimationFrame(step)
		else
			document.title =
				Math.round(60000 / (now - started)) +
				' fps at ' +
				canvas?.width +
				' × ' +
				canvas?.height
	}
	requestAnimationFrame(step)
}

if (new URLSearchParams(location.search).has('export')) {
	const save = document.createElement('a')
	save.textContent = 'Save rendered frame'
	save.style.cssText =
		'position:fixed;top:24px;left:24px;padding:12px;background:#111;color:white'
	save.download =
		'dead-air-' + (view ?? 'depot').replace(/[^a-z]/g, '') + '.jpg'
	canvas.toBlob(
		(blob) => {
			if (!blob) throw new Error('Could not export frame')
			save.href = URL.createObjectURL(blob)
			document.body.append(save)
		},
		'image/jpeg',
		0.97,
	)
}

/** Lets test scripts place the camera and draw single frames. */
type Pose = { position?: number[]; yaw?: number; pitch?: number }
Object.assign(window, {
	study: {
		ready: true,
		canvas,
		pose(pose: Pose | null) {
			if (pose?.position) run.player.fromArray(pose.position)
			if (pose) camera.rotation.set(pose.pitch ?? 0, pose.yaw ?? 0, 0)
		},
		draw: (dt = 0) => draw(run, dt, view === 'aim', 0),
	},
})
