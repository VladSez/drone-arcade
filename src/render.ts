import * as T from 'three'
import { makeBlast } from './blast.ts'
import { makeDepot } from './depot.ts'
import { makeDischarge } from './discharge.ts'
import { makeDrone } from './drone.ts'
import { makeGore } from './gore.ts'
import { type Robot, laser, robots, trace } from './ground.ts'
import { type Encounter, encounterCamera } from './encounters.ts'
import { makeHound } from './hound.ts'
import { glow } from './models.ts'
import { makeSentinel } from './sentinel.ts'
import { makeReload } from './reload.ts'
import { makeShotgun } from './shotgun.ts'
import { bend, widen } from './lens.ts'
import { makeMotes } from './motes.ts'
import { makeOptics } from './optics.ts'
import { finishTextures } from './materials.ts'
import { type Drone, type Run, MAX_DRONES, SHOTGUN } from './simulation.ts'

/** Reports how much is ready, from 0 to 1, and lets the page repaint. */
type Progress = (share: number) => Promise<void>

export async function makeView(
	canvas: HTMLCanvasElement,
	hideGun = false,
	progress: Progress = async () => {},
	// A wave contains at most two hounds and one sentinel.
	crowd = { drone: MAX_DRONES, hound: 2, sentinel: 1 },
) {
	const renderer = new T.WebGLRenderer({
		canvas,
		antialias: false,
		powerPreference: 'high-performance',
	})
	renderer.shadowMap.enabled = true
	renderer.shadowMap.type = T.PCFShadowMap
	renderer.toneMapping = T.ACESFilmicToneMapping
	renderer.toneMappingExposure = 1.07
	renderer.autoClear = false
	const scene = new T.Scene()
	const camera = new T.PerspectiveCamera(72, 1, 0.055, 90)
	camera.rotation.order = 'YXZ'
	const depot = await makeDepot(scene, (share) => void progress(share * 0.2))
	await progress(0.25)
	const drones = Array.from({ length: crowd.drone }, () => makeDrone())
	for (const drone of drones) {
		drone.body.visible = false
		scene.add(drone.body)
	}
	// Detached meshes are independent, so each rig can return to the pool on
	// the next frame.
	const pools = {
		hound: Array.from({ length: crowd.hound }, makeHound),
		sentinel: Array.from({ length: crowd.sentinel }, makeSentinel),
	}
	await progress(0.45)
	const bodies = new Map<
		Robot,
		ReturnType<typeof makeHound | typeof makeSentinel>
	>()
	for (const model of [...pools.hound, ...pools.sentinel]) {
		model.root.visible = false
		scene.add(model.root)
	}
	const lasers = pools.sentinel.map(() => ({
		lens: glow(scene, 0xff2a10, 0.2, 0, -9, 0),
		dot: glow(scene, 0xff1a08, 0.1, 0, -9, 0),
	}))
	const boxes = Array.from({ length: 4 }, () => {
		const box = depot.crates[0].clone()
		box.scale.setScalar(0.62)
		box.visible = false
		scene.add(box)
		return box
	})
	const eyeLight = new T.PointLight(0xff3215, 0, 2.8)
	scene.add(eyeLight)
	const foreground = new T.Scene()
	const sightCamera = new T.PerspectiveCamera(58, 1, 0.01, 4)
	const shotgun = makeShotgun()
	const { gun, pump, hull } = shotgun
	const poseReload = makeReload(shotgun)
	const discharge = makeDischarge(scene, gun, hull)
	const grip = new T.Group()
	grip.add(gun)
	/** Another gun shown in place of the shotgun. It follows the same motion. */
	let held: T.Object3D | undefined
	function hold(model?: T.Object3D) {
		held?.removeFromParent()
		held = model
		gun.visible = !model
		if (model) grip.add(model)
	}
	const rim = depot.sun.clone()
	// Both passes use the same world-space shadow. Updating it with the gun
	// alone would erase the skylights and leave the weapon in full sun.
	rim.shadow = depot.sun.shadow
	const flashLight = new T.PointLight(0xff9a42, 0, 1.8)
	grip.add(flashLight)
	foreground.add(grip, new T.HemisphereLight(0xd0e7ff, 0xa28769, 0.48), rim)
	await finishTextures((share) => void progress(0.48 + share * 0.1))
	await progress(0.58)
	// Capture the dry hall once. The planar floor reflection is view dependent
	// and must stay out of the probe to avoid recursively reflecting the floor.
	const capture = new T.WebGLCubeRenderTarget(256, { type: T.HalfFloatType })
	const probe = new T.CubeCamera(0.1, 75, capture)
	probe.position.set(0, 2.1, 3)
	depot.water.visible = false
	renderer.autoClear = true
	probe.update(renderer, scene)
	renderer.autoClear = false
	depot.water.visible = true
	const filter = new T.PMREMGenerator(renderer)
	const environment = filter.fromCubemap(capture.texture)
	scene.environment = foreground.environment = environment.texture
	scene.environmentIntensity = 0.58
	foreground.environmentIntensity = 1.15
	capture.dispose()
	filter.dispose()
	await progress(0.82)
	const gore = makeGore()
	const lensWound = { value: gore.uniforms.wound.value }
	const optics = makeOptics(renderer, camera, sightCamera, depot.sun, {
		...gore.uniforms,
		wound: lensWound,
	})
	function resize() {
		const ratio = Math.min(
			devicePixelRatio,
			Math.sqrt(5_500_000 / (innerWidth * innerHeight)),
		)
		renderer.setPixelRatio(ratio)
		renderer.setSize(innerWidth, innerHeight, false)
		const dimensions = renderer.getDrawingBufferSize(new T.Vector2())
		optics.resize(dimensions.x, dimensions.y)
		camera.aspect = sightCamera.aspect = innerWidth / innerHeight
		sightCamera.updateProjectionMatrix()
		camera.updateProjectionMatrix()
	}
	resize()
	window.addEventListener('resize', resize)
	const blast = makeBlast(scene, depot.sun.position)
	const { motes, time: drift } = makeMotes(depot.sun)
	scene.add(motes)
	const steady = matchMedia('(prefers-reduced-motion: reduce)')
	const facing = new T.Quaternion()
	const jolt = new T.Euler()
	const jolted = new T.Quaternion()
	let aim = 0
	let shake = 0
	let knock = 0
	let knockSide = 1
	let shakeTime = 0
	let fallen = 0
	let previousRun: Run | undefined
	/** The knees giving on landing: an offset and speed on a damped spring. */
	let dip = 0
	let dipSpeed = 0
	let lastRise = 0
	let bodycam = false
	let lastYaw = 0
	let lastStride = 0
	let lean = 0
	let gait = 0
	/** From the world to the last picture drawn, including its sway. */
	const shown = new T.Matrix4()
	function setBodycam(on: boolean) {
		bodycam = on
	}
	/** Where a point appears on screen, from -1 to 1, after the lens bends it. */
	function locate(point: T.Vector3) {
		const { x, y } = point.clone().applyMatrix4(shown)
		return bodycam ? bend(x, y, camera.aspect) : { x, y }
	}
	/**
	 * A camera clipped to a chest bobs, rocks and leans with the body. It never
	 * turns away from the aim: rolling and shifting keep the centre true.
	 */
	function sway(dt: number, stride: number, motion: number) {
		const yaw = camera.rotation.y
		const turn = Math.atan2(Math.sin(yaw - lastYaw), Math.cos(yaw - lastYaw))
		const pace = stride - lastStride
		lastYaw = yaw
		lastStride = stride
		if (!dt) return 0
		lean = T.MathUtils.damp(
			lean,
			T.MathUtils.clamp((turn / dt) * 0.011, -0.05, 0.05),
			7,
			dt,
		)
		gait = T.MathUtils.damp(
			gait,
			T.MathUtils.clamp(pace / dt / 10, 0, 1),
			9,
			dt,
		)
		if (!bodycam) return 0
		const amount = motion * (1 - aim * 0.7)
		const step = gait * amount
		camera.translateX(Math.sin(stride) * 0.032 * step)
		// Each footfall jars the body: a sharp dip, then a slower rise.
		camera.position.y +=
			(Math.sin(stride * 2) + 0.35 * Math.sin(stride * 4 + 0.6)) *
				0.026 *
				step +
			Math.sin(shakeTime * 1.7) * 0.004 * amount
		return (
			lean * amount +
			Math.sin(stride + 0.4) * 0.017 * step +
			Math.sin(shakeTime * 0.9) * 0.0025 * amount
		)
	}
	function land(rise: number, dt: number) {
		if (lastRise < 0 && !rise) dipSpeed += lastRise * 0.42
		lastRise = rise
		const steps = Math.ceil(dt * 120)
		for (let i = 0; i < steps; i++) {
			dipSpeed -= (dip * 190 + dipSpeed * 20) * (dt / steps)
			dip += dipSpeed * (dt / steps)
		}
	}
	function explode(position: T.Vector3, momentum?: T.Vector3, force = 1) {
		blast.explode(position, momentum, force)
		const distance = position.distanceTo(camera.position)
		shake = Math.max(shake, Math.min(1, (2.6 * force) / (1 + distance)))
	}
	/** Dust and a tremor where something heavy touches down. */
	function thud(position: T.Vector3, weight: number) {
		blast.dust(
			position.clone().setY(0.06),
			5 + 13 * weight,
			0.25 + 0.75 * weight,
		)
		const distance = position.distanceTo(camera.position)
		shake = Math.max(
			shake,
			Math.min(0.8, (2.2 * weight) / (1 + distance * 0.5)),
		)
	}
	function drawRobots(run: Run, dt: number) {
		const present = new Set<Robot>([...robots(run), ...run.wrecks.splice(0)])
		for (const [robot, model] of bodies) {
			if (present.has(robot)) continue
			model.root.visible = false
			bodies.delete(robot)
		}
		for (const robot of present) {
			let model = bodies.get(robot)
			const retainPose = model && robot.state === 'dead'
			if (!model) {
				const used = new Set(bodies.values())
				model = pools[robot.kind].find((candidate) => !used.has(candidate))
				if (!model) continue
				model.root.traverse((part) => {
					part.visible = true
				})
				bodies.set(robot, model)
			}
			if (retainPose) {
				model.root.position.copy(robot.position)
				model.root.rotation.y = robot.yaw
			} else if (robot.kind === 'hound') {
				;(model as ReturnType<typeof makeHound>).update(robot, dt, run.time)
			} else {
				;(model as ReturnType<typeof makeSentinel>).update(robot, dt, run.time)
			}
			if (robot.impact || robot.state === 'dead') {
				run.debris.damage(robot, model)
				robot.impact = undefined
			}
		}
		lasers.forEach(({ lens, dot }, i) => {
			const sentinel = run.sentinels[i]
			const progress = sentinel && run.health && laser(run, sentinel)
			lens.visible = dot.visible = progress !== undefined && Boolean(sentinel)
			if (!sentinel || progress === undefined || !run.health) {
				lens.visible = dot.visible = false
				return
			}
			const { from: start, end } = trace(run, sentinel)
			// Settle at a steady, brighter beam once the aim is locked.
			const locked = Number(progress) > 0.77
			const power = locked
				? 1.5
				: 0.35 + 0.35 * Number(progress) + 0.12 * Math.sin(run.time * 63)
			blast.beam(start, end, power)
			lens.position.copy(start)
			lens.scale.setScalar(locked ? 0.3 : 0.1 + 0.12 * Number(progress))
			dot.position.copy(end).lerp(start, 0.012)
			dot.scale.setScalar(locked ? 0.17 : 0.1)
		})
		boxes.forEach((box, i) => {
			const drop = run.drops[i]
			box.visible = Boolean(drop)
			if (drop) box.position.copy(drop.position).setY(0.13)
		})
	}
	/** Blood lands on the lens from the direction of the impact. */
	function wound(from: T.Vector3) {
		const local = camera.worldToLocal(from.clone())
		knockSide = local.x < 0 ? -1 : 1
		knock = 1
		gore.hit(local.x)
		blast.bleed(
			camera.position,
			camera.getWorldDirection(new T.Vector3()),
			from,
		)
	}
	await progress(0.88)
	// Draw every robot once now. Otherwise the first to land would stall a frame.
	const spare = [...pools.hound, ...pools.sentinel]
	spare.forEach(({ root }, i) => {
		root.position.set(i - 3.5, -0.8, -6)
		root.visible = true
	})
	renderer.setRenderTarget(optics.target)
	renderer.render(scene, camera)
	spare.forEach(({ root }) => (root.visible = false))
	await progress(0.95)
	function draw(run: Run, dt: number, aiming: boolean, stride: number) {
		const { debris } = run
		if (run !== previousRun) {
			previousRun?.debris.root.removeFromParent()
			scene.add(debris.root)
			blast.clear()
			gore.clear()
			shake = knock = lean = gait = dip = dipSpeed = lastRise = 0
		}
		previousRun = run
		aim = T.MathUtils.damp(aim, aiming && !run.reload ? 1 : 0, 16, dt)
		camera.position.copy(run.player)
		camera.position.y += Math.sin(stride * 2) * 0.024
		land(run.rise, dt)
		// Fall towards the impact when a hit is fatal.
		fallen = run.health ? 0 : Math.min(1, fallen + dt * 1.25)
		const drop = fallen * fallen * (3 - 2 * fallen)
		camera.position.y -= drop * 1.18
		facing.copy(camera.quaternion)
		shakeTime += dt
		shake *= Math.exp(-dt * 5.5)
		knock *= Math.exp(-dt * 4.6)
		const motion = steady.matches ? 0.15 : 1
		const tremor = shake * shake * 0.036 * motion
		const recoil = knock * motion
		camera.position.y += dip * motion
		const roll = run.health ? sway(dt, stride, motion) : 0
		camera.quaternion.multiply(
			jolted.setFromEuler(
				jolt.set(
					tremor * Math.sin(shakeTime * 71) + recoil * 0.075 + drop * 0.22,
					tremor * Math.sin(shakeTime * 59 + 2) + knockSide * recoil * 0.055,
					tremor * Math.sin(shakeTime * 47 + 4) +
						knockSide * (recoil * 0.14 + drop * 0.95) +
						roll,
				),
			),
		)
		const fov = 72 - aim * 22
		camera.fov = bodycam ? widen(fov, camera.aspect) : fov
		camera.updateProjectionMatrix()
		sightCamera.fov = bodycam ? widen(58, camera.aspect) : 58
		sightCamera.updateProjectionMatrix()
		depot.gate.position.y =
			2 + 3.95 * T.MathUtils.clamp((2 - run.gateTime) * 0.5, 0, 1)
		depot.switches.forEach(({ light, beacon, lens, handle }, i) => {
			light.color.setHex(run.powered[i] ? 0x21ffad : 0xff6712)
			beacon.material.color.copy(light.color)
			lens.color.copy(light.color).multiplyScalar(3)
			handle.position.y =
				-0.417 +
				0.454 * (run.powered[i] ? 1 : run.holdIndex === i ? run.hold : 0)
		})
		depot.crates.forEach((crate, i) => (crate.visible = !run.collected[i]))
		depot.medkits.forEach((kit, i) => (kit.visible = !run.healed[i]))
		drift.value = run.time
		eyeLight.intensity = 0
		let closest = Infinity
		drones.forEach(({ body, blades, eye, flare }, i) => {
			const drone = run.drones[i]
			body.visible = Boolean(drone)
			if (!drone) return
			body.scale.setScalar(drone.size)
			body.position.copy(drone.position)
			const distance = drone.position.distanceToSquared(camera.position)
			if (distance < closest) {
				closest = distance
				eyeLight.intensity = drone.attackIn < 1 ? 1.15 : 0.36
				eyeLight.position
					.copy(drone.position)
					.lerp(camera.position, Math.min(0.5, 0.43 / Math.sqrt(distance)))
			}
			body.lookAt(camera.position)
			body.rotateZ(Math.sin(run.time * 2 + drone.phase) * 0.265)
			body.rotateX(0.21 + 0.101 * Math.cos(run.time * 2.7 + drone.phase))
			blades.forEach(
				(blade, j) => (blade.rotation.y = run.time * (j % 2 ? 72 : -72)),
			)
			if (drone.dive) {
				flare.scale.x = 3.5
				eye.scale.setScalar(2.45)
				return
			}
			flare.scale.x = drone.attackIn < 1 ? 2.45 : 1.55
			eye.scale.setScalar(
				drone.attackIn < 1 ? 1.75 + 0.47 * Math.sin(run.time * 33) : 0.71,
			)
		})
		for (const [bounds, { intact, boards }] of depot.breakables) {
			intact.visible = run.boxes.has(bounds)
			const impact = run.smashed.get(bounds)
			if (!impact) continue
			const loose = boards.clone()
			loose.position.copy(intact.position)
			debris.smash(bounds, loose, impact)
			blast.dust(impact.point, 15, 0.65)
		}
		run.smashed.clear()
		drawRobots(run, dt)
		const clatter = debris.update(dt)
		blast.update(dt, camera, run.obstacles)
		const { cooldown, recoil: push } = run.weapon
		// The shotgun's motion, squeezed into the time this gun takes to cycle.
		const pace = SHOTGUN.cooldown / cooldown
		const shot = (cooldown - run.cooldown) * pace
		const kick = Math.exp(-shot * 15) * run.cooldown * pace * push
		gun.position.set(
			(0.18 + Math.sin(stride) * 0.007) * (1 - aim),
			-0.207 + aim * 0.115 + Math.cos(stride * 2) * 0.004 * (1 - aim),
			-0.46 + kick * 0.1 + aim * 0.052,
		)
		// The gun trails behind the body on the way up and floats on the way down.
		gun.position.y -=
			drop * 0.42 + (run.rise * 0.006 - dip * 0.35) * (1 - aim * 0.7)
		gun.rotation.set(
			0.045 * (1 - aim) + kick * 0.24,
			0.149 * (1 - aim),
			-0.068 * (1 - aim),
		)
		pump.position.z =
			0.119 * Math.sin(Math.PI * T.MathUtils.clamp((shot - 0.24) / 0.38, 0, 1))
		poseReload(run, dt)
		held?.position.copy(gun.position)
		held?.quaternion.copy(gun.quaternion)
		grip.position.copy(camera.position)
		grip.quaternion.copy(camera.quaternion)
		sightCamera.position.copy(camera.position)
		sightCamera.quaternion.copy(camera.quaternion)
		flashLight.position.copy(gun.position)
		flashLight.position.z -= 0.89
		flashLight.intensity = discharge(run, camera, dt) ? 1.8 : 0
		gore.update(dt, run.health, run.time)
		present(camera)
		shown.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
		// The game owns the viewing direction. Never let the shake accumulate.
		camera.quaternion.copy(facing)
		return clatter
	}
	const cleanLens = new T.Vector4(99, 0, 0, 0)
	function present(view: T.PerspectiveCamera) {
		const playing = view === camera
		optics.uniforms.world.value = view.matrixWorld
		optics.uniforms.inverseProjection.value = view.projectionMatrixInverse
		optics.uniforms.bodycam.value = Number(playing && bodycam)
		lensWound.value = playing ? gore.uniforms.wound.value : cleanLens
		renderer.setRenderTarget(optics.target)
		renderer.clear()
		renderer.render(scene, view)
		renderer.shadowMap.autoUpdate = false
		renderer.setRenderTarget(optics.gun)
		// Uncovered samples belong to the depot behind the glove.
		renderer.setClearColor(0, 0)
		renderer.clear()
		// Even an empty pass must resolve the cleared multisample gun texture.
		grip.visible = playing && !hideGun
		renderer.render(foreground, sightCamera)
		renderer.shadowMap.autoUpdate = true
		optics.present()
	}
	/** Take the marker from the current animation pose, including the drone's bank. */
	function focusPoint(run: Run, subject: Drone | Robot) {
		if (!('kind' in subject)) {
			const model = drones[run.drones.indexOf(subject)]
			return model.eye.getWorldPosition(new T.Vector3())
		}
		const model = bodies.get(subject)
		if (!model) throw new Error('Missing encounter model')
		const center =
			subject.kind === 'hound'
				? new T.Vector3(0, 0, 0.06)
				: new T.Vector3(0, 0.065, 0)
		return model.head.localToWorld(center)
	}
	/** Re-render the frozen scene without advancing poses, effects or physics. */
	function drawEncounter(encounter: Encounter, progress: number) {
		const view = encounterCamera(encounter, camera, progress)
		present(view)
		const { enemy, focus } = encounter
		const diameter = enemy === 'hound' ? 0.42 : enemy === 'drone' ? 0.26 : 0.36
		const depth = -view.worldToLocal(focus.clone()).z
		const size = diameter / view.getViewSize(depth, new T.Vector2()).y
		const { x, y } = focus.clone().project(view)
		return { x, y, size }
	}
	return {
		camera,
		draw,
		drawEncounter,
		focusPoint,
		explode,
		hold,
		locate,
		look: optics.look,
		renderer,
		rifle: blast.shot,
		scatter: blast.scatter,
		scene,
		/** The sun lights the depot, and a copy lights the gun. */
		suns: [depot.sun, rim],
		setBodycam,
		thud,
		wound,
	}
}
