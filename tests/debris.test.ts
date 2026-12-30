import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Group, Mesh, Ray, Vector3 } from 'three'
import { startRun, fire, update } from '../src/simulation.ts'
import { damageRobot, drop, trace } from '../src/ground.ts'
import { OBSTACLES, SHIPPING_BOXES, distanceToCover } from '../src/arena.ts'

function fallingPart() {
	const run = startRun('Normal')
	const { debris } = run
	const scene = debris.root
	drop(run, 'sentinel', 0)
	const robot = run.sentinels[0]
	robot.position.set(0, 0, 0)
	robot.velocity.set(1, 0, 0)
	const root = new Group()
	const arm = new Group()
	arm.position.set(0, 2, 0)
	arm.add(new Mesh(new BoxGeometry(0.1, 0.5, 0.1)))
	root.add(arm)
	damageRobot(run, robot, 4, {
		zone: 'leftArm',
		point: new Vector3(0, 2.2, 0),
		direction: new Vector3(0, 0, -1),
	})
	debris.damage(robot, { root, limbs: { leftArm: { upper: arm } }, armor: {} })
	assert.equal(arm.visible, false)
	assert.equal(scene.children.length, 1)
	return { debris, scene, part: scene.children[0] }
}

test('a detached part carries momentum, spins off-center and settles on the floor', () => {
	const { debris, scene, part } = fallingPart()
	assert.deepEqual(part.position.toArray(), [0, 2, 0])
	debris.update(0.1)
	assert.ok(part.position.x > 0.09)
	assert.ok(part.position.z < -0.15)
	assert.ok(Math.abs(part.position.y - 1.95) < 0.01)
	assert.ok(Math.abs(part.quaternion.x) > 0.1)
	const sounds = Array.from({ length: 60 }, () => debris.update(0.1))
	assert.ok(sounds.some((sound) => sound && !sound.wood && sound.strength > 0))
	assert.ok(part.position.y > 0 && part.position.y < 0.27)
	const rest = part.position.clone()
	debris.update(0.1)
	assert.ok(rest.distanceTo(part.position) < 0.005)
	for (let i = 0; i < 250; i++) debris.update(0.1)
	assert.equal(scene.children.length, 0)
})

test('rigid body steps agree across frame rates and runs have independent wreckage', () => {
	const slow = fallingPart()
	const fast = fallingPart()
	for (let i = 0; i < 5; i++) slow.debris.update(0.1)
	for (let i = 0; i < 30; i++) fast.debris.update(1 / 60)
	assert.ok(slow.part.position.distanceTo(fast.part.position) < 1e-6)
	assert.equal(startRun('Normal').debris.root.children.length, 0)
	assert.equal(slow.scene.children.length, 1)
})

function block(width: number, height: number, depth: number) {
	const group = new Group()
	group.add(new Mesh(new BoxGeometry(width, height, depth)))
	return group
}

const still = new Vector3()

test('shooting loose wreckage splits it without awarding another kill', () => {
	const run = startRun('Normal')
	update(run, 0.01)
	const drone = run.drones[0]
	drone.position.set(0, 1.66, 11)
	const forward = new Vector3(0, 0, -1)
	fire(run, forward, true)
	const hull = block(0.7, 0.4, 0.45)
	hull.position.copy(drone.position)
	run.debris.release(hull, 3.8, still)
	const [wreck] = run.debris.root.children
	run.cooldown = 0
	const hits = fire(run, forward, true)
	assert.ok(hits?.every((hit) => hit.piece?.model === wreck))
	assert.equal(wreck.parent, null)
	assert.ok(run.debris.root.children.length > 1)
	assert.equal(run.kills, 1)
	assert.equal(run.hits, 1)
	assert.equal(run.shells, 3)
})

test('shooting a fallen hound frees a hinged part before a second hit breaks it apart', () => {
	const run = startRun('Normal')
	drop(run, 'hound', 0)
	const hound = run.hounds[0]
	hound.position.set(0, 0, 10)
	const root = block(0.2, 0.3, 0.6)
	root.position.set(0, 0.5, 10)
	const upper = block(0.15, 0.3, 0.15)
	upper.position.set(0.26, 0, 0)
	const lower = block(0.13, 0.24, 0.15)
	lower.position.y = -0.26
	upper.add(lower)
	root.add(upper)
	damageRobot(run, hound, 10)
	run.debris.damage(hound, {
		root,
		limbs: { leftLeg: { upper, lower } },
		armor: {},
	})
	run.player.set(0.26, 0.24, 11)
	const aim = new Vector3(0, 0, -1)
	const first = fire(run, aim, true)?.[0].piece
	assert.ok(first)
	assert.equal(first.model.parent, run.debris.root)
	assert.ok(first.body.velocity.z < 0)
	run.cooldown = 0
	fire(run, aim, true)
	assert.equal(first.model.parent, null)
	assert.equal(run.kills, 0)
	assert.equal(run.hits, 0)
})

test('a piece shields the player from the rifle and a crate protects the piece', () => {
	const run = startRun('Normal')
	run.player.set(0, 1.66, 12)
	drop(run, 'sentinel', 0)
	const sentinel = run.sentinels[0]
	sentinel.position.set(0, 0, 7)
	sentinel.state = 'burst'
	sentinel.yaw = 0
	sentinel.aim.copy(run.player).setY(1.28)
	const cover = block(1, 1, 0.2)
	cover.position.set(0, 1.35, 10)
	run.debris.release(cover, 3.8, still)
	assert.ok(trace(run, sentinel).piece)
	update(run, 0.01)
	assert.equal(run.health, 100)
	assert.ok(run.debris.root.children.length > 1)

	const second = block(1, 1, 0.2)
	second.position.set(-6, 1.4, 6)
	run.debris.release(second, 3.8, still)
	run.player.set(-6, 1.4, 10)
	const hits = fire(run, new Vector3(0, 0, -1), true)
	assert.ok(hits?.every((hit) => !hit.piece && hit.position.z >= 9))
})

test('wreckage resting on a shipping box falls when the box breaks', () => {
	const { debris } = startRun('Normal')
	const [box] = SHIPPING_BOXES
	const hull = block(0.3, 0.15, 0.3)
	box.getCenter(hull.position).setY(box.max.y + 0.3)
	debris.release(hull, 3.8, still)
	const [part] = debris.root.children
	for (let i = 0; i < 40; i++) debris.update(0.1)
	assert.ok(part.position.y > box.max.y)
	debris.smash(box, new Group(), {
		point: box.getCenter(new Vector3()),
		direction: new Vector3(0, 0, -1),
	})
	for (let i = 0; i < 20; i++) debris.update(0.1)
	assert.ok(part.position.y < box.min.y + 0.2)
})

test('a wreck breaks into sections that fly apart and keep the whole surface', () => {
	const { debris } = startRun('Normal')
	const hull = new Group()
	const beam = new BoxGeometry(1, 0.1, 0.1)
	hull.add(new Mesh(beam))
	hull.position.set(0, 2, 0)
	const cut = { sections: 2, at: ({ x }: Vector3) => Number(x > 0) }
	debris.breakUp(hull, 3.8, still, undefined, cut)
	const parts = debris.root.children.map(({ children }) => {
		const { geometry } = children[0] as Mesh
		geometry.computeBoundingBox()
		return geometry
	})
	assert.equal(parts.length, 2)
	for (const { boundingBox } of parts)
		assert.ok(boundingBox && boundingBox.max.x - boundingBox.min.x < 0.7)
	// Halving a long beam's faces must not open a gap or add surface.
	const surface = parts.reduce((sum, { attributes: { position } }) => {
		for (let i = 0; i < position.count; i += 3) {
			const [a, b, c] = [0, 1, 2].map((n) =>
				new Vector3().fromBufferAttribute(position, i + n),
			)
			sum += b.sub(a).cross(c.sub(a)).length() / 2
		}
		return sum
	}, 0)
	assert.ok(Math.abs(surface - 0.42) < 1e-6)
	assert.equal(hull.visible, false)
	debris.update(0.1)
	const [left, right] = debris.root.children
	assert.ok(right.position.x - left.position.x > 0.6)
})

test('a dive ignores light debris and stops at heavy wreckage', () => {
	for (const heavy of [false, true]) {
		const run = startRun('Normal')
		update(run, 0.01)
		const [drone] = run.drones
		drone.position.set(0, 1.66, 5)
		drone.dive = new Vector3(0, 0, 13)
		const part = block(0.3, 0.3, 0.1)
		part.position.set(0, 1.66, 8)
		run.debris.release(part, heavy ? 3.8 : 0.55, still)
		for (let i = 0; i < 90 && run.drones.includes(drone); i++)
			update(run, 1 / 90)
		assert.equal(run.health, heavy ? 100 : 66)
	}
})

test('light reaches the floor right beside a crate', () => {
	for (const { min, max } of OBSTACLES) {
		const beside = new Vector3((min.x + max.x) / 2, 0.002, max.z + 0.05)
		assert.ok(distanceToCover(new Ray(beside, new Vector3(0, 1, 0))) > 9)
	}
})

test('only wreckage resting on the broken half loses support', () => {
	const run = startRun('Normal')
	const { debris } = run
	for (const x of [-6.75, -5.25]) {
		const part = block(0.2, 0.15, 0.2)
		part.position.set(x, 2.5, 7.5)
		debris.release(part, 3.8, still)
	}
	for (let i = 0; i < 40; i++) debris.update(0.1)
	const [left, right] = debris.root.children
	assert.ok(left.position.y > 2 && right.position.y > 2)
	run.player.set(-6.75, 1.66, 11)
	fire(run, new Vector3(0, 0, -1), true)
	for (const [bounds, impact] of run.smashed)
		debris.smash(bounds, new Group(), impact)
	for (let i = 0; i < 20; i++) debris.update(0.1)
	assert.ok(left.position.y < 0.2)
	assert.ok(right.position.y > 2)
})
