import * as T from 'three'
import { makeBlast } from './blast.ts'
import { makeDepot } from './depot.ts'
import { makeDischarge } from './discharge.ts'
import { makeDrone } from './drone.ts'
import { makeGore } from './gore.ts'
import { type Robot, laser, robots, trace } from './ground.ts'
import { REST, reloadPose } from './handling.ts'
import { makeHound } from './hound.ts'
import { glow } from './models.ts'
import { makeSentinel } from './sentinel.ts'
import { makeRifle } from './rifles.ts'
import { makeShotgun } from './shotgun.ts'
import { makeOptics } from './optics.ts'
import { finishTextures } from './materials.ts'
import {
	type Run,
	WEAPONS,
	RIFLES,
	MAX_DRONES,
	availableRifles,
	reloadTime,
} from './simulation.ts'

/** Reports how much is ready, from 0 to 1, and lets the page repaint. */
type Progress = (share: number) => Promise<void>

function place(part: T.Object3D, pose: readonly number[]) {
	const [x, y, z, pitch, yaw, roll] = pose
	part.position.set(x, y, z)
	part.rotation.set(pitch, yaw, roll)
}

export async function makeView(
	canvas: HTMLCanvasElement,
	hideGun = false,
	progress: Progress = async () => {},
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
	const drones = Array.from({ length: MAX_DRONES }, () => makeDrone())
	for (const drone of drones) {
		drone.body.visible = false
		scene.add(drone.body)
	}
	// Wrecks stay on the floor for a while, so each pool holds spare bodies.
	const pools = {
		hound: [] as ReturnType<typeof makeHound>[],
		sentinel: [] as ReturnType<typeof makeSentinel>[],
	}
	for (let i = 0; i < 5; i++) {
		pools.hound.push(makeHound())
		await progress(0.27 + i * 0.025)
	}
	for (let i = 0; i < 3; i++) {
		pools.sentinel.push(makeSentinel())
		await progress(0.4 + i * 0.03)
	}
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
	const gun = new T.Group()
	const shotgun = makeShotgun()
	const rifles = { m4: makeRifle('m4'), ak47: makeRifle('ak47') }
	gun.add(shotgun.gun)
	for (const { weapon, position } of RIFLES) {
		const { gun: model, pickup } = rifles[weapon]
		gun.add(model)
		pickup.position.copy(position)
		scene.add(pickup)
	}
	const discharge = makeDischarge(scene, gun, shotgun.hull)
	const grip = new T.Group()
	grip.add(gun)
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
	const optics = makeOptics(
		renderer,
		camera,
		sightCamera,
		depot.sun,
		gore.uniforms,
	)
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
	const dust = new T.BufferGeometry()
	const random = () => T.MathUtils.seededRandom()
	T.MathUtils.seededRandom(727)
	const specks = Array.from(
		{ length: 2700 },
		() => new T.Vector3(random() * 24 - 12, random() * 10, random() * 36 - 18),
	)
	dust.setFromPoints(specks)
	const motes = new T.Points(
		dust,
		new T.PointsMaterial({
			color: 0xffe6b5,
			size: 0.016,
			transparent: true,
			opacity: 0.47,
			depthWrite: false,
		}),
	)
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
	let lastTime = 0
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
	function rifle(robot: Robot, end: T.Vector3, hit: boolean) {
		const muzzle = bodies.get(robot)?.muzzle
		if (!muzzle) return
		const from = muzzle.getWorldPosition(new T.Vector3())
		blast.shot(from, end, hit)
		return from
	}
	const start = new T.Vector3()
	function drawRobots(run: Run, dt: number) {
		const present = new Set<Robot>([...robots(run), ...run.wrecks])
		for (const [robot, model] of bodies) {
			if (present.has(robot)) continue
			model.root.visible = false
			bodies.delete(robot)
		}
		for (const robot of present) {
			let model = bodies.get(robot)
			if (!model) {
				const used = new Set(bodies.values())
				model = pools[robot.kind].find((candidate) => !used.has(candidate))
				if (!model) continue
				model.root.visible = true
				bodies.set(robot, model)
			}
			if (robot.kind === 'hound')
				(model as ReturnType<typeof makeHound>).update(robot, dt, run.time)
			else
				(model as ReturnType<typeof makeSentinel>).update(robot, dt, run.time)
			if (
				robot.state === 'dead' &&
				robot.timer < 2.6 &&
				Math.random() < dt * 9
			) {
				start.copy(robot.position)
				start.y += Math.max(0.2, model.height * (1 - robot.timer))
				blast.scatter(start, 7, 3)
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
			const emitter = bodies.get(sentinel)?.emitter
			if (!emitter) return
			emitter.getWorldPosition(start)
			const { end } = trace(run, sentinel)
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
		grip.visible = !hideGun
		if (run.time < lastTime) {
			blast.clear()
			gore.clear()
			shake = knock = 0
		}
		lastTime = run.time
		aim = T.MathUtils.damp(aim, aiming ? 1 : 0, 16, dt)
		camera.position.copy(run.player)
		camera.position.y += Math.sin(stride * 2) * 0.024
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
		camera.quaternion.multiply(
			jolted.setFromEuler(
				jolt.set(
					tremor * Math.sin(shakeTime * 71) + recoil * 0.075 + drop * 0.22,
					tremor * Math.sin(shakeTime * 59 + 2) + knockSide * recoil * 0.055,
					tremor * Math.sin(shakeTime * 47 + 4) +
						knockSide * (recoil * 0.14 + drop * 0.95),
				),
			),
		)
		camera.fov = 72 - aim * 22
		camera.updateProjectionMatrix()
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
		motes.position.y = Math.sin(run.time * 0.28) * 0.38
		motes.position.x = Math.cos(run.time * 0.17) * 0.42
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
		drawRobots(run, dt)
		blast.update(dt, camera)
		const weapon = WEAPONS[run.weapon]
		const shot = run.time - run.lastShot
		const kick =
			run.weapon === 'shotgun'
				? Math.exp(-shot * 15) * run.cooldown
				: Math.exp(-shot * 18) * 0.055 * weapon.kick
		const loading =
			run.weapon === 'shotgun'
				? Math.sin((run.reload / weapon.loadTime) * Math.PI)
				: 0
		const held = [0, 0, 0, 0, 0, 0]
		const available = availableRifles(run)
		shotgun.gun.visible = run.weapon === 'shotgun'
		for (const { weapon } of RIFLES) {
			const model = rifles[weapon]
			model.pickup.visible = available.some((rifle) => rifle.weapon === weapon)
			model.gun.visible = run.weapon === weapon
			if (!model.gun.visible) continue
			const { mag, hand, action } = model
			// Each shot throws the bolt back and returns it before the next.
			let bolt = Math.max(0, 1 - Math.abs(shot / 0.035 - 1))
			place(mag, held)
			place(hand, REST)
			if (run.reload) {
				const elapsed = reloadTime(run) - run.reload
				const empty = !run.ammo[weapon].loaded
				const pose = reloadPose(weapon, elapsed, empty)
				bolt = pose.bolt
				place(mag, pose.mag)
				place(hand, pose.hand)
				pose.gun.forEach((value, i) => (held[i] = value))
				if (pose.holding) {
					// The palm stays on the magazine, whichever way it turns.
					mag.updateMatrix()
					hand.position.applyMatrix4(mag.matrix)
					hand.quaternion.premultiply(mag.quaternion)
				}
			}
			action.position.z = weapon === 'ak47' ? 0.1 * bolt : 0
		}
		gun.position.set(
			(0.18 + Math.sin(stride) * 0.007) * (1 - aim) + held[0],
			-0.207 +
				aim * 0.115 -
				loading * 0.057 +
				held[1] +
				Math.cos(stride * 2) * 0.004 * (1 - aim),
			-0.46 + kick * 0.1 + aim * 0.052 + held[2],
		)
		gun.position.y -= drop * 0.42
		gun.rotation.set(
			0.045 * (1 - aim) + kick * 0.24 + held[3],
			0.149 * (1 - aim) + held[4],
			-loading * 0.68 + held[5] - 0.068 * (1 - aim),
		)
		shotgun.pump.position.z =
			0.119 * Math.sin(Math.PI * T.MathUtils.clamp((shot - 0.24) / 0.38, 0, 1))
		grip.position.copy(camera.position)
		grip.quaternion.copy(camera.quaternion)
		sightCamera.position.copy(camera.position)
		sightCamera.quaternion.copy(camera.quaternion)
		flashLight.position.copy(gun.position)
		flashLight.position.z -= 0.89
		shotgun.shells.forEach(
			(shell, i) => (shell.visible = i < run.ammo.shotgun.reserve),
		)
		flashLight.intensity = discharge(run, camera, dt) ? 1.8 : 0
		gore.update(dt, run.health, run.time)
		renderer.setRenderTarget(optics.target)
		renderer.clear()
		renderer.render(scene, camera)
		renderer.shadowMap.autoUpdate = false
		renderer.setRenderTarget(optics.gun)
		renderer.clear()
		renderer.render(foreground, sightCamera)
		renderer.shadowMap.autoUpdate = true
		optics.present()
		// The game owns the viewing direction. Never let the shake accumulate.
		camera.quaternion.copy(facing)
	}
	return {
		camera,
		draw,
		explode,
		rifle,
		scatter: blast.scatter,
		thud,
		wound,
	}
}
