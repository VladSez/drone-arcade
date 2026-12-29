import '../src/style.css'
import { makeView } from '../src/render.ts'
import { startRun } from '../src/simulation.ts'
import { damageRobot, drop, robots } from '../src/ground.ts'

// Inspect either robot in any state: ?kind=sentinel&state=aim&t=0.8&d=2.5&turn=0.6
const query = new URLSearchParams(location.search)
const number = (name: string, fallback: number) =>
	Number(query.get(name) ?? fallback)
const canvas = document.querySelector('canvas')
if (!canvas) throw new Error('Missing canvas')
const { camera, draw } = await makeView(canvas, true)
const run = startRun('Normal')
run.spawnIn = 999
run.player.set(-1.1, number('eye', 1.45), 13)
const kind = query.get('kind') === 'hound' ? 'hound' : 'sentinel'
drop(run, kind, 0)
const [robot] = robots(run)
const distance = number('d', 2.4)
robot.position.set(-1.1 + number('x', 0), 0, 13 - distance)
robot.yaw = number('turn', 0)
const state = query.get('state') ?? (kind === 'hound' ? 'chase' : 'walk')
const seconds = number('t', 0.8)
const aim = run.player.clone().setY(1.2)
camera.rotation.set(
	-Math.atan2(
		run.player.y - number('look', kind === 'hound' ? 0.5 : 1.0),
		distance,
	),
	0,
	0,
)
if (state === 'dead') damageRobot(run, robot, 999)
else robot.state = state as never
robot.timer = 0
for (let t = 0; t < seconds; t += 1 / 60) {
	run.time += 1 / 60
	if (robot.kind === 'sentinel') robot.aim.copy(aim)
	if (state === 'walk' || state === 'chase') {
		robot.speed = kind === 'hound' ? 5 : 1.7
		robot.travel += robot.speed / 60
	} else robot.timer += 1 / 60
	draw(run, 1 / 60, false, 0)
}
document.title = 'Ready • ' + kind + ' ' + state
