import * as C from 'cannon-es'
import * as T from 'three'
import { OBSTACLES, SHIPPING_BOXES } from './arena.ts'
import type { Impact, Robot, Zone } from './ground.ts'
import type { Drone } from './simulation.ts'
import { shatter, type Cut } from './shatter.ts'

export type Piece = {
	body: C.Body
	model: T.Group
	life: number
	chip: boolean
	wood: boolean
	radius: number
}

type Rig = {
	root: T.Group
	armor: Partial<Record<Zone, T.Group>>
	limbs: Partial<
		Record<Zone, { upper: T.Group; lower?: T.Group; fist?: T.Group }>
	>
	gun?: T.Group
	/** How the body breaks up. Without it, the wreck stays in one piece. */
	cut?: Cut
}

const STEP = 1 / 120
const MAX_PARTS = 72
const LIFETIME = 30
const CHIP_LIFETIME = 5
const SCENERY = 1
const METAL = 2
const WOOD = 4
const DARK = new T.MeshStandardMaterial({ color: 0x171719, metalness: 0.6 })
// Shared torn metal and wood fragments. Each hit reuses the source finish.
const CHIP = new T.DodecahedronGeometry(0.5)

function vector({ x, y, z }: T.Vector3) {
	return new C.Vec3(x, y, z)
}

/** Freeze the visible meshes in the joint's local frame, sharing the GPU assets.
 * Hidden parts have already separated and must never appear in a later wreck.
 */
function snapshot(source: T.Group, cut?: Cut, section = 0) {
	source.updateWorldMatrix(true, true)
	const local = source.matrixWorld.clone().invert()
	const model = new T.Group()
	source.traverseVisible((child) => {
		if (!(child instanceof T.Mesh)) return
		const geometry = cut
			? shatter(child.geometry, cut)[section]
			: child.geometry
		if (!geometry) return
		const mesh = child.clone(false)
		mesh.geometry = geometry
		if (mesh.material instanceof T.MeshBasicMaterial) mesh.material = DARK
		local
			.clone()
			.multiply(child.matrixWorld)
			.decompose(mesh.position, mesh.quaternion, mesh.scale)
		model.add(mesh)
	})
	const bounds = new T.Box3().setFromObject(model)
	const center = bounds.getCenter(new T.Vector3())
	const size = bounds.getSize(new T.Vector3())
	for (const mesh of model.children) mesh.position.sub(center)
	source.matrixWorld.decompose(model.position, model.quaternion, model.scale)
	model.position.copy(center.applyMatrix4(source.matrixWorld))
	size.multiply(model.scale)
	return { model, size }
}

/** Metres, kilograms and seconds. Only the detached objects use rigid bodies. */
export function makeDebris() {
	const root = new T.Group()
	const world = new C.World({
		gravity: new C.Vec3(0, -9.81, 0),
		allowSleep: true,
	})
	world.defaultContactMaterial.friction = 0.52
	world.defaultContactMaterial.restitution = 0.16
	const pieces: Piece[] = []
	let elapsed = 0
	let nextSound = 0
	let clatter:
		{ position: T.Vector3; wood: boolean; strength: number } | undefined
	function recordImpact({
		body,
		contact,
	}: {
		body: C.Body
		contact: C.ContactEquation
	}) {
		if (body.mass || world.time < nextSound) return
		const part = contact.bi === body ? contact.bj : contact.bi
		const speed = Math.abs(contact.getImpactVelocityAlongNormal())
		if (speed < 1.6) return
		const strength = Math.min(1, (speed * Math.sqrt(part.mass)) / 9)
		if (clatter && strength <= clatter.strength) return
		const { x, y, z } = part.position
		clatter = {
			position: new T.Vector3(x, y, z),
			wood: part.collisionFilterGroup === WOOD,
			strength,
		}
	}

	function solid(
		x: number,
		y: number,
		z: number,
		w: number,
		h: number,
		d: number,
	) {
		const body = new C.Body({
			position: new C.Vec3(x, y, z),
			shape: new C.Box(new C.Vec3(w / 2, h / 2, d / 2)),
		})
		world.addBody(body)
		return body
	}
	function obstacle(bounds: T.Box3) {
		const center = bounds.getCenter(new T.Vector3())
		const size = bounds.getSize(new T.Vector3())
		return solid(center.x, center.y, center.z, size.x, size.y, size.z)
	}
	solid(0, -0.49, 0, 26, 1, 38)
	solid(0, 10.5, 0, 26, 1, 38)
	for (const side of [-1, 1]) {
		solid(side * 12.5, 5, 0, 1, 10, 36)
		solid(0, 5, side * 18.5, 24, 10, 1)
	}
	for (const track of [-7, 0, 7]) {
		for (const side of [-1, 1])
			solid(track + side * 0.79, 0.043, 0, 0.104, 0.086, 36)
	}
	for (const bounds of OBSTACLES) obstacle(bounds)
	const boxes = new Map(SHIPPING_BOXES.map((box) => [box, obstacle(box)]))

	function disconnect(piece: Piece, hitPoint?: C.Vec3) {
		let connected = false
		for (const joint of [...world.constraints]) {
			if (joint.bodyA !== piece.body && joint.bodyB !== piece.body) continue
			joint.bodyA.wakeUp()
			joint.bodyB.wakeUp()
			world.removeConstraint(joint)
			if (hitPoint) {
				// Let the broken joint push the two sides apart. Heavy sections
				// recoil less than the hand or leg that came loose.
				const other = joint.bodyA === piece.body ? joint.bodyB : joint.bodyA
				const away = other.position.vsub(hitPoint).unit()
				const kick = away.scale(Math.min(3, other.mass, piece.body.mass))
				other.applyImpulse(kick)
				piece.body.applyImpulse(kick.negate())
			}
			connected = true
		}
		return connected
	}

	/** Cannon leaves sleeping bodies in the air when their support disappears. */
	function removeSupport(body: C.Body) {
		world.removeBody(body)
		for (const piece of pieces) piece.body.wakeUp()
	}

	function remove(piece: Piece) {
		disconnect(piece)
		pieces.splice(pieces.indexOf(piece), 1)
		removeSupport(piece.body)
		root.remove(piece.model)
	}

	function release(
		source: T.Group,
		mass: number,
		velocity: T.Vector3,
		impact?: Impact,
		{
			wood = false,
			chip = false,
			cut,
			section,
		}: { wood?: boolean; chip?: boolean; cut?: Cut; section?: number } = {},
	) {
		if (pieces.length >= MAX_PARTS)
			remove(pieces.find((part) => part.chip) ?? pieces[0])
		const { model, size } = snapshot(source, cut, section)
		if (!cut) source.visible = false
		const radius = size.length() / 2
		const half = size.multiplyScalar(0.47).clampScalar(0.014, 1)
		const body = new C.Body({
			mass,
			// Adjacent joints and split boards have overlapping bounds. Give the
			// parts a moment to separate before they can collide with each other.
			collisionFilterGroup: wood ? WOOD : METAL,
			collisionFilterMask: wood ? SCENERY | METAL : SCENERY | WOOD,
			position: vector(model.position),
			velocity: vector(velocity),
			shape: new C.Box(vector(half)),
			angularDamping: 0.22,
			linearDamping: 0.055,
			sleepSpeedLimit: 0.22,
			sleepTimeLimit: 0.6,
		})
		const q = model.quaternion
		body.quaternion.set(q.x, q.y, q.z, q.w)
		body.updateInertiaWorld(true)
		if (impact) {
			// Limit the lever arm to the piece. Offset strikes impart spin.
			const offset = impact.point
				.clone()
				.sub(model.position)
				.clampLength(0, half.length() * 0.7)
			const impulse = vector(impact.direction).scale(Math.min(11, mass * 4))
			body.applyImpulse(impulse, vector(offset))
			const spin = body.angularVelocity.length()
			if (spin > 20) body.angularVelocity.scale(20 / spin, body.angularVelocity)
		}
		body.addEventListener('collide', recordImpact)
		root.add(model)
		world.addBody(body)
		pieces.push({
			body,
			model,
			life: chip ? CHIP_LIFETIME : LIFETIME,
			chip,
			wood,
			radius,
		})
		return body
	}

	/** Break an assembly into its sections, thrown outward from its middle. */
	function breakUp(
		source: T.Group,
		mass: number,
		velocity: T.Vector3,
		impact: Impact | undefined,
		cut: Cut,
	) {
		const middle = source.getWorldPosition(new T.Vector3())
		const bodies = []
		for (let section = 0; section < cut.sections; section++) {
			const body = release(source, mass / cut.sections, velocity, impact, {
				cut,
				section,
			})
			const { x, y, z } = body.position
			const away = new T.Vector3(x, y, z).sub(middle).normalize()
			const push = vector(away.multiplyScalar(1.3))
			body.velocity.vadd(push, body.velocity)
			bodies.push(body)
		}
		source.visible = false
		return bodies
	}

	// The collision boxes span empty spaces such as a fan duct. Use the actual
	// triangles for shots, after cheaply rejecting pieces outside the ray.
	const picker = new T.Raycaster()
	function pick(ray: T.Ray, limit: number, minMass = 0) {
		let piece: Piece | undefined
		picker.ray.copy(ray)
		picker.far = limit
		for (const part of pieces) {
			if (part.body.mass < minMass) continue
			if (ray.distanceSqToPoint(part.model.position) > part.radius ** 2)
				continue
			part.model.updateWorldMatrix(true, true)
			const [hit] = picker.intersectObject(part.model)
			if (!hit || hit.distance >= picker.far) continue
			picker.far = hit.distance
			piece = part
		}
		return { piece, distance: picker.far }
	}

	/** One impulse per shell. Tear a joint loose first, then fragment free parts. */
	function strikePiece(piece: Piece, impact: Impact, pellets: number) {
		if (!pieces.includes(piece)) return
		const { body, model, wood } = piece
		if (piece.chip) {
			remove(piece)
			return
		}
		body.wakeUp()
		const impulse = vector(impact.direction).scale(
			Math.min(14, pellets * 2, body.mass * 8),
		)
		const point = vector(impact.point)
		const offset = point.vsub(body.position)
		body.applyImpulse(impulse, offset)
		if (disconnect(piece, point)) return
		const mesh = model.children.find((child) => child instanceof T.Mesh)
		if (!mesh) return
		remove(piece)
		const size = Math.min(wood ? 0.24 : 0.12, body.boundingRadius)
		const count = Math.min(7, 3 + Math.floor(size * 16))
		for (let i = 0; i < count; i++) {
			const fragment = new T.Group()
			const shell = new T.Mesh(CHIP, mesh.material)
			shell.castShadow = shell.receiveShadow = true
			shell.scale.set(
				size,
				size * (wood ? 0.12 : 0.36),
				size * (wood ? 0.24 : 0.6),
			)
			fragment.add(shell)
			const away = new T.Vector3().randomDirection()
			fragment.position.copy(model.position).addScaledVector(away, size * 0.4)
			fragment.position.y = Math.max(size * 0.24, fragment.position.y)
			fragment.quaternion.random()
			const { x, y, z } = body.velocity
			const velocity = new T.Vector3(x, y, z)
				.clampLength(0, 6)
				.addScaledVector(away, 2)
			velocity.y += 1.4
			const chip = release(fragment, body.mass / count, velocity, undefined, {
				wood,
				chip: true,
			})
			chip.angularVelocity.set(away.x * 14, away.y * 14, away.z * 14)
		}
	}

	function smash(box: T.Box3, crate: T.Group, impact: Impact) {
		const collider = boxes.get(box)
		if (collider) removeSupport(collider)
		for (const board of crate.children) {
			if (!(board instanceof T.Group)) continue
			const away = board.getWorldPosition(new T.Vector3()).sub(impact.point)
			const strength = 1 / (0.32 + away.length())
			away
				.normalize()
				.multiplyScalar(strength)
				.addScaledVector(impact.direction, strength)
			away.x += T.MathUtils.randFloatSpread(1.2)
			away.y += 0.9 + Math.random()
			const body = release(board, 0.65, away, undefined, { wood: true })
			body.angularVelocity.set(away.z * 3, Math.random() * 5 - 2.5, -away.x * 3)
		}
	}

	function crash(
		drone: Drone,
		hull: T.Group,
		fans: T.Group[],
		cuts?: { hull: Cut; fan: Cut },
	) {
		for (const fan of fans) {
			const away = fan
				.getWorldPosition(new T.Vector3())
				.sub(drone.position)
				.normalize()
			away.multiplyScalar(2.6).addScaledVector(drone.velocity, 0.78)
			away.y += 1.4
			const bodies = cuts
				? breakUp(fan, 0.55, away, drone.impact, cuts.fan)
				: [release(fan, 0.55, away, drone.impact)]
			for (const body of bodies)
				body.angularVelocity.y +=
					Math.sign(fan.position.z * fan.position.x) * 10
		}
		if (cuts) breakUp(hull, 3.8, drone.velocity, drone.impact, cuts.hull)
		else release(hull, 3.8, drone.velocity, drone.impact)
	}

	function damage(robot: Robot, rig: Rig) {
		const { impact, velocity } = robot
		if (impact && robot.broken.has(impact.zone)) {
			const hand =
				impact.zone === 'leftHand'
					? rig.limbs.leftArm?.fist
					: impact.zone === 'rightHand'
						? rig.limbs.rightArm?.fist
						: undefined
			if (hand?.visible) release(hand, 1.1, velocity, impact)
			const plate = rig.armor[impact.zone]
			if (
				plate?.visible &&
				!(robot.state === 'dead' && rig.limbs[impact.zone])
			) {
				// Deflected guards peel away on the entry side.
				const outward = impact.point
					.clone()
					.sub(robot.position)
					.setY(0)
					.normalize()
				const kick = velocity.clone()
				kick.y += 1
				release(plate, 0.55, kick, { point: impact.point, direction: outward })
			}
		}
		const joints = []
		for (const [zone, { upper, lower, fist }] of Object.entries(rig.limbs)) {
			if (!upper.visible) continue
			const severed =
				impact?.zone === zone &&
				(robot.state === 'dead' ||
					(robot.broken.has(impact.zone) && !rig.armor[impact.zone]))
			if (!severed && robot.state !== 'dead') continue
			const pivot = vector(upper.getWorldPosition(new T.Vector3()))
			const mass = robot.kind === 'hound' ? 2 : 6
			// Snapshot from the extremity inward. Keep knees and elbows hinged
			// even on a severed limb, with the bend axis taken from the pose.
			const lowerHit =
				lower &&
				severed &&
				impact &&
				impact.point.distanceToSquared(
					lower.getWorldPosition(new T.Vector3()),
				) <
					impact.point.distanceToSquared(
						upper.getWorldPosition(new T.Vector3()),
					)
			const hand = fist?.visible && release(fist, 1.1, velocity)
			const distal =
				lower &&
				release(lower, mass * 0.4, velocity, lowerHit ? impact : undefined)
			if (fist && hand && distal) {
				const wrist = vector(fist.getWorldPosition(new T.Vector3()))
				const joint = new C.PointToPointConstraint(
					distal,
					distal.pointToLocalFrame(wrist),
					hand,
					hand.pointToLocalFrame(wrist),
				)
				joint.collideConnected = false
				world.addConstraint(joint)
			}
			const body = release(
				upper,
				lower ? mass * 0.6 : mass,
				velocity,
				severed && !lowerHit ? impact : undefined,
			)
			if (lower && distal) {
				const bend = vector(lower.getWorldPosition(new T.Vector3()))
				const axis = new C.Vec3(1, 0, 0)
				const worldAxis = body.vectorToWorldFrame(axis)
				world.addConstraint(
					new C.HingeConstraint(body, distal, {
						pivotA: body.pointToLocalFrame(bend),
						pivotB: distal.pointToLocalFrame(bend),
						axisA: axis,
						axisB: distal.vectorToLocalFrame(worldAxis),
						collideConnected: false,
					}),
				)
			}
			if (!severed) joints.push({ body, pivot })
		}
		if (robot.state !== 'dead') return
		if (rig.gun) release(rig.gun, 3.5, velocity)
		if (rig.cut) {
			breakUp(rig.root, 14, velocity, impact, rig.cut)
			return
		}
		const core = release(
			rig.root,
			robot.kind === 'hound' ? 14 : 39,
			velocity,
			impact,
		)
		for (const { body, pivot } of joints) {
			const axis = body.position.vsub(pivot).unit()
			world.addConstraint(
				new C.ConeTwistConstraint(core, body, {
					pivotA: core.pointToLocalFrame(pivot),
					pivotB: body.pointToLocalFrame(pivot),
					axisA: core.vectorToLocalFrame(axis),
					axisB: body.vectorToLocalFrame(axis),
					angle: 1.15,
					twistAngle: 1.3,
					collideConnected: false,
				}),
			)
		}
	}

	function update(dt: number) {
		if (!pieces.length) return
		elapsed += Math.min(dt, 0.1)
		while (elapsed >= STEP) {
			for (const piece of pieces) {
				piece.life -= STEP
				const lifetime = piece.chip ? CHIP_LIFETIME : LIFETIME
				if (piece.life < lifetime - 0.12) piece.body.collisionFilterMask = -1
			}
			world.step(STEP)
			elapsed -= STEP
		}
		for (const { body, model } of pieces) {
			const { x, y, z } = body.position
			model.position.set(x, y, z)
			const q = body.quaternion
			model.quaternion.set(q.x, q.y, q.z, q.w)
		}
		for (let i = pieces.length - 1; i >= 0; i--)
			if (pieces[i].life <= 0) remove(pieces[i])
		if (!clatter) return
		const sound = clatter
		clatter = undefined
		nextSound = world.time + 0.085
		return sound
	}
	return { root, damage, crash, smash, update, pick, strikePiece }
}
