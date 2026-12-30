import { Ray, Vector3 } from 'three'
import { distanceToCover, heading } from '../src/arena.ts'
import { HOUND_SCALE, SENTINEL_SCALE } from '../src/ground.ts'
import {
	type Difficulty,
	SWITCHES,
	fire,
	movePlayer,
	reload,
	startRun,
	update,
} from '../src/simulation.ts'

type Skill = {
	/** Seconds before noticing a new threat. */
	reaction: number
	/** Aiming error in radians. */
	error: number
	/** Chance of noticing an attack in time to sidestep it. */
	dodge: number
	seed?: number
}

/** Play a complete run with human limits. Used to check that the game stays winnable. */
export function playthrough(difficulty: Difficulty, skill: Skill) {
	const run = startRun(difficulty)
	let seed = skill.seed ?? 1
	function random() {
		seed = (seed * 16807) % 2147483647
		return seed / 2147483647
	}
	const seen = new Map<object, number>()
	const attacks = new Map<object, boolean>()
	// Stand in front of each power box, not inside it.
	const goals = [
		SWITCHES[1].clone().setX(10.4),
		SWITCHES[0].clone().setX(-10.4),
		new Vector3(0, 0, -16.6),
	]
	const direction = new Vector3()
	const DT = 1 / 60
	for (let t = 0; t < 180 && !run.won && run.health; t += DT) {
		const visible = [
			...run.drones.map((drone) => ({
				enemy: drone as object,
				point: drone.position.clone(),
				reach: 10,
				danger: drone.attackIn < 1.4 ? 3 : drone.attackIn < 2 ? 1 : 0,
			})),
			...run.hounds.map((hound) => ({
				enemy: hound as object,
				point: hound.position
					.clone()
					.setY(hound.position.y + 0.55 * HOUND_SCALE),
				reach: 6.5,
				danger: hound.state === 'crouch' ? 4 : 2,
			})),
			...run.sentinels.map((sentinel) => ({
				enemy: sentinel as object,
				point: sentinel.position
					.clone()
					.setY(sentinel.position.y + 1.42 * SENTINEL_SCALE),
				// A laser gives the shooter away across the whole hall.
				reach: ['aim', 'burst'].includes(sentinel.state) ? 22 : 8.5,
				danger: sentinel.state === 'aim' ? 3 : 1.5,
			})),
		].filter(({ enemy, point, reach, danger }) => {
			const offset = point.clone().sub(run.player)
			const distance = offset.length()
			const open =
				distanceToCover(
					new Ray(run.player, offset.normalize()),
					run.obstacles,
				) > distance
			if (!open || distance > reach || !danger) {
				if (!open || distance > 22) seen.delete(enemy)
				return false
			}
			if (!seen.has(enemy)) seen.set(enemy, t)
			return t - (seen.get(enemy) ?? t) > skill.reaction
		})
		visible.sort((a, b) => b.danger - a.danger)
		const [target] = visible
		if (target && !run.cooldown && run.shells) {
			const aim = target.point.sub(run.player).normalize()
			for (const axis of ['x', 'y', 'z'] as const)
				aim[axis] += (random() - 0.5) * 2 * skill.error
			fire(run, aim.normalize(), true)
		} else if (!target && run.shells < 4) reload(run)
		else if (!run.shells) reload(run)

		const goal = goals[run.powered[1] ? (run.powered[0] ? 2 : 1) : 0]
		const range = Math.hypot(run.player.x - goal.x, run.player.z - goal.z)
		const box = run.drops[0]
		const destination =
			box && run.shells + run.reserve < 9 ? box.position : goal
		heading(run.player, destination, direction, run.obstacles)
		const holding = goal !== goals[2] && range < 1.2 && destination === goal
		const arrived = goal === goals[2] && range < 0.5
		let speed =
			holding || (arrived && destination === goal) ? 0 : target ? 2.45 : 5
		// Sidestep a locked laser, a jumping hound or a launched drone.
		const shooter = run.sentinels.find(
			(s) => (s.state === 'aim' && s.timer > 0.85) || s.state === 'burst',
		)
		const jumper = run.hounds.find((h) => h.state === 'leap')
		const diver = run.drones.find((d) => d.dive)
		const threat = shooter ?? jumper ?? diver
		if (!shooter) for (const s of run.sentinels) attacks.delete(s)
		if (threat && !attacks.has(threat))
			attacks.set(threat, random() < skill.dodge)
		if (!jumper) for (const h of run.hounds) attacks.delete(h)
		if (threat && attacks.get(threat)) {
			const offset = threat.position.clone().sub(run.player).setY(0).normalize()
			const side = Math.floor(run.time / 3) % 2 ? 1 : -1
			direction.set(offset.z * side, 0, -offset.x * side)
			speed = 3.85
		}
		movePlayer(run, direction.multiplyScalar(speed * DT))
		update(run, DT, holding)
	}
	return run
}
