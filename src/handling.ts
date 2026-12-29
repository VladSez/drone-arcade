import { WEAPONS, type Weapon } from './simulation.ts'

type Rifle = Exclude<Weapon, 'shotgun'>
/** x, y, z in metres, then rotations about x, y, z in radians. */
type Pose = readonly [number, number, number, number, number, number]
/** A pose to pass through, starting with its time in seconds. */
type Key = readonly [number, ...Pose]

/** Where the palm sits on the handguard, and where it holds the magazine. */
export const REST: Pose = [-0.01, -0.085, -0.42, 0, 0, 0]
const LEVEL: Pose = [0, 0, 0, 0, 0, 0]
const HOLD: Record<Rifle, Pose> = {
	m4: [-0.012, -0.232, -0.1, 0.12, 0.1, 0.12],
	ak47: [-0.012, -0.226, -0.09, 0.3, 0.1, 0.12],
}

const CUES = {
	m4: { grab: 0.32, release: 0.42, seat: 1.5, rack: 2.0 },
	ak47: { grab: 0.36, release: 0.48, seat: 1.8, rack: 2.42 },
}

// Movement of the magazine away from its seated position.
const MAGAZINE: Record<Rifle, Key[]> = {
	// Straight out of the well, away to the vest, then up and firmly home.
	m4: [
		[0.42, 0, 0, 0, 0, 0, 0],
		[0.56, 0, -0.1, 0.01, -0.03, 0, 0],
		[0.84, -0.2, -0.58, 0.14, 0.35, 0, -0.5],
		[0.96, -0.2, -0.58, 0.14, 0.35, 0, -0.5],
		[1.3, -0.006, -0.125, 0.014, 0.06, 0, -0.03],
		[1.38, 0, -0.1, 0.006, 0, 0, 0],
		[1.5, 0, 0, 0, 0, 0, 0],
	],
	// Rock it forward off the catch. The new one hooks in front, then rocks back.
	ak47: [
		[0.48, 0, 0, 0, 0, 0, 0],
		[0.66, 0, -0.022, -0.035, -0.5, 0, 0],
		[0.98, -0.2, -0.58, 0.1, -0.25, 0, -0.5],
		[1.12, -0.2, -0.58, 0.1, -0.25, 0, -0.5],
		[1.5, 0, -0.05, -0.04, -0.62, 0, -0.03],
		[1.6, 0, -0.02, -0.035, -0.52, 0, 0],
		[1.8, 0, 0, 0, 0, 0, 0],
	],
}

// Work the action after seating a magazine in an empty rifle.
const ACTION: Record<Rifle, Key[]> = {
	// Slide up the magazine and thumb the bolt catch on the left.
	m4: [
		[1.62, -0.03, -0.25, -0.09, 0.12, 0.1, 0.12],
		[1.88, -0.075, -0.14, 0.0, 0.15, 0.1, -0.12],
		[2.0, -0.045, -0.125, 0.0, 0.15, 0.1, -0.36],
		[2.1, -0.07, -0.14, -0.02, 0.15, 0.1, -0.12],
	],
	// Reach under the receiver, haul the charging handle back and let it fly.
	ak47: [
		[1.92, -0.03, -0.27, -0.05, 0.2, 0.1, 0.1],
		[2.12, 0.06, -0.085, -0.085, 0.1, 0.1, 0.5],
		[2.2, 0.036, -0.062, -0.08, 0.1, 0.1, 0.5],
		[2.38, 0.036, -0.062, 0.02, 0.1, 0.1, 0.5],
		[2.52, 0.07, -0.13, 0.03, 0.1, 0.1, 0.4],
	],
}

// Bring the rifle in and cant the magazine well towards the empty hand.
const RAISED: Record<Rifle, Pose> = {
	m4: [-0.075, 0.085, 0.015, 0.2, 0.1, -0.5],
	ak47: [-0.065, 0.095, 0.02, 0.17, 0.12, -0.42],
}

// Roll the AK the other way to show the charging handle on its right.
const RACKING: Pose = [-0.24, 0.1, 0.0, 0.2, 0.3, 0.5]

/** Ease through keys without overshooting. Repeated keys hold still. */
function sample(keys: Key[], time: number) {
	const last = keys.length - 1
	const next = keys.findIndex(([at]) => at > time)
	if (next === 0) return keys[0].slice(1)
	if (next < 0) return keys[last].slice(1)
	const from = keys[next - 1]
	const to = keys[next]
	const span = to[0] - from[0]
	const t = (time - from[0]) / span
	const slope = (i: number, axis: number) =>
		(keys[i + 1][axis] - keys[i][axis]) / (keys[i + 1][0] - keys[i][0])
	const tangent = (i: number, axis: number) => {
		if (i === 0 || i === last) return 0
		const before = slope(i - 1, axis)
		const after = slope(i, axis)
		return before * after > 0 ? (2 * before * after) / (before + after) : 0
	}
	return from.slice(1).map((start, i) => {
		const axis = i + 1
		const a = tangent(next - 1, axis) * span
		const b = tangent(next, axis) * span
		const change = to[axis] - start
		return (
			start + t * (a + t * (3 * change - 2 * a - b + t * (a + b - 2 * change)))
		)
	})
}

function duration(weapon: Rifle, empty: boolean) {
	const { loadTime, rackTime } = WEAPONS[weapon]
	return loadTime + (empty ? rackTime : 0)
}

/** The moments of a reload that make a sound, in seconds from its start. */
export function reloadCues(weapon: Rifle, empty: boolean) {
	const { release, seat, rack } = CUES[weapon]
	return { release, seat, ...(empty && { rack }) }
}

/** Pose of the rifle, magazine and supporting hand during a reload. */
export function reloadPose(weapon: Rifle, time: number, empty: boolean) {
	const end = duration(weapon, empty)
	const { grab, release, seat, rack } = CUES[weapon]
	const hold = HOLD[weapon]
	const mag = sample(MAGAZINE[weapon], time)
	const hand = sample(
		[
			[0.04, ...REST],
			[grab, ...hold],
			[seat, ...hold],
			...(empty ? ACTION[weapon] : []),
			[end, ...REST],
		],
		time,
	)
	const raised = RAISED[weapon]
	const gun = sample(
		[
			[0, ...LEVEL],
			[grab, ...raised],
			...(empty && weapon === 'ak47'
				? ([
						[seat + 0.1, ...raised],
						[seat + 0.36, ...RACKING],
						[rack + 0.1, ...RACKING],
					] as Key[])
				: ([[end - 0.42, ...raised]] as Key[])),
			[end, ...LEVEL],
		],
		time,
	)
	// The rifle gives under each knock, then settles in the shoulder.
	const knock = (at: number) =>
		time < at ? 0 : Math.exp(-(time - at) * 13) * Math.sin((time - at) * 34)
	gun[1] += 0.022 * knock(seat) - 0.008 * knock(release)
	gun[3] += 0.05 * knock(seat) - 0.02 * knock(release)
	let bolt = 0
	if (empty) {
		gun[2] -= 0.018 * knock(rack)
		gun[3] -= 0.035 * knock(rack)
		if (weapon === 'ak47') {
			// The hand draws the bolt back. The spring returns it in an instant.
			const pull = Math.min(1, Math.max(0, (time - 2.2) / 0.18))
			bolt =
				time < 2.38
					? pull * pull * (3 - 2 * pull)
					: Math.max(0, 1 - (time - 2.38) / 0.04)
		}
	}
	return { gun, mag, hand, bolt, holding: time > grab && time < seat }
}
