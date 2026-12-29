import * as T from 'three'
import { glow } from './models.ts'
import { makeBrass } from './rifles.ts'
import { texture } from './materials.ts'
import type { Run } from './simulation.ts'

export function makeDischarge(scene: T.Scene, gun: T.Group, hull: T.Group) {
	const flash = glow(scene, 0xffbc53, 0.69, 0, 0, 0)
	const core = glow(scene, 0xffe6c6, 0.32, 0, 0, 0)
	const lamp = new T.PointLight(0xff9a42, 0, 9)
	const smoke = new T.Mesh(
		new T.PlaneGeometry(1, 1),
		new T.ShaderMaterial({
			transparent: true,
			depthWrite: false,
			uniforms: {
				age: { value: 0 },
				noise: { value: texture('/concrete_layers_02.jpg') },
			},
			vertexShader: `
			varying vec2 tile;
			void main(){
				tile=uv;
				gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
			}`,
			fragmentShader: `
			uniform sampler2D noise;
			uniform float age;
			varying vec2 tile;
			void main(){
				vec2 p=tile*vec2(.5,.4)+vec2(age*.15,-age*.18);
				float density=texture2D(noise,p).r*texture2D(noise,tile*.8-age*.21).r;
				float fade=1.-smoothstep(.06,.48,length(tile-.5));
				gl_FragColor=vec4(mix(vec3(.81,.52,.25),vec3(.3,.35,.37),smoothstep(.04,.18,age)),density*fade*(1.-age)*.86);
			}`,
		}),
	)
	const brass = makeBrass()
	const cases = Array.from({ length: 12 }, () => ({
		mesh: new T.Group().add(hull.clone(), brass.clone()),
		velocity: new T.Vector3(),
	}))
	for (const spent of cases) {
		spent.mesh.visible = false
		scene.add(spent.mesh)
	}
	scene.add(smoke, lamp)
	let shots = 0
	let lastCycle = 0
	let firedAt = -10
	let shell = true
	const muzzle = new T.Vector3()
	const drift = new T.Vector3()
	function update(run: Run, camera: T.Camera, dt: number) {
		if (run.shots < shots || run.time < firedAt) {
			for (const spent of cases) spent.mesh.visible = false
			shots = lastCycle = 0
			firedAt = -10
		}
		if (run.shots > shots) {
			shots = run.shots
			firedAt = run.time
			shell = run.weapon === 'shotgun'
			gun.localToWorld(muzzle.set(0, shell ? 0.023 : 0, -0.86))
			camera.getWorldDirection(drift).multiplyScalar(0.69)
			drift.y += 0.49
			core.position.copy(muzzle)
			flash.position.copy(muzzle)
			lamp.position.copy(muzzle)
		}
		const age = run.time - firedAt
		core.visible = flash.visible = age < (shell ? 0.066 : 0.03)
		lamp.intensity = (shell ? 55 : 22) * Math.exp(-age * 39)
		smoke.visible = age < 1
		if (smoke.visible) {
			smoke.position.copy(muzzle).addScaledVector(drift, age)
			smoke.quaternion.copy(camera.quaternion)
			smoke.scale.setScalar(0.23 + Math.sqrt(age) * 0.93)
			smoke.material.uniforms.age.value = age
		}
		if (shots > lastCycle && age >= (shell ? 0.31 : 0)) {
			lastCycle = shots
			const spent = cases[shots % cases.length]
			spent.mesh.visible = true
			spent.mesh.children[0].visible = shell
			spent.mesh.children[1].visible = !shell
			gun.localToWorld(spent.mesh.position.set(0.056, 0.026, -0.07))
			spent.velocity.set(1.95, 1.22, -0.86).applyQuaternion(camera.quaternion)
		}
		for (const { mesh, velocity } of cases) {
			if (!mesh.visible || velocity.lengthSq() === 0) continue
			velocity.y -= 9.81 * dt
			mesh.position.addScaledVector(velocity, dt)
			mesh.rotation.x += dt * 13
			mesh.rotation.z += dt * 21
			if (mesh.position.y < 0.03) {
				mesh.position.y = 0.03
				velocity.multiplyScalar(0.32)
				velocity.y *= -1
				if (velocity.y < 0.36) {
					mesh.rotation.set(0, mesh.rotation.y, Math.PI / 2)
					velocity.setScalar(0)
				}
			}
		}
		return flash.visible
	}
	return update
}
