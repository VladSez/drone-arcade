import * as T from 'three'
import { ENAMEL, GRAPHITE, ORANGE, SLEEVE } from './drone.ts'

const MAX_PUFFS = 220
const MAX_STREAKS = 700
const SHARDS_PER_KIND = 24
const MAX_STAINS = 72
const FLOOR = 0.022

const between = (low: number, high: number) =>
	low + Math.random() * (high - low)
const scratch = new T.Vector3()

/** Tiling fractal noise. One lookup in the shader replaces many octaves of hashing. */
function turbulence() {
	const size = 256
	const data = new Uint8Array(size * size * 4)
	for (let channel = 0; channel < 4; channel++) {
		const total = new Float32Array(size * size)
		let weight = 0
		for (let octave = 0; octave < 6; octave++) {
			const cells = 4 << octave
			const gain = 0.56 ** octave
			const lattice = Float32Array.from({ length: cells * cells }, Math.random)
			weight += gain
			for (let y = 0; y < size; y++) {
				const v = (y / size) * cells
				const row = Math.floor(v)
				const fy = T.MathUtils.smoothstep(v - row, 0, 1)
				for (let x = 0; x < size; x++) {
					const u = (x / size) * cells
					const column = Math.floor(u)
					const fx = T.MathUtils.smoothstep(u - column, 0, 1)
					const right = (column + 1) % cells
					const above = ((row + 1) % cells) * cells
					const here = row * cells
					total[y * size + x] +=
						gain *
						T.MathUtils.lerp(
							T.MathUtils.lerp(
								lattice[here + column],
								lattice[here + right],
								fx,
							),
							T.MathUtils.lerp(
								lattice[above + column],
								lattice[above + right],
								fx,
							),
							fy,
						)
				}
			}
		}
		for (let i = 0; i < total.length; i++) {
			const value = T.MathUtils.clamp(
				(total[i] / weight - 0.5) * 1.9 + 0.5,
				0,
				1,
			)
			data[i * 4 + channel] = value * 255
		}
	}
	const map = new T.DataTexture(data, size, size)
	map.wrapS = map.wrapT = T.RepeatWrapping
	map.minFilter = T.LinearMipmapLinearFilter
	map.magFilter = T.LinearFilter
	map.generateMipmaps = true
	map.needsUpdate = true
	return map
}

/** Premultiplied output lets one draw both emit light and block what is behind it. */
const PREMULTIPLIED = {
	transparent: true,
	depthWrite: false,
	blending: T.CustomBlending,
	blendSrc: T.OneFactor,
	blendDst: T.OneMinusSrcAlphaFactor,
} as const

function quads(capacity: number, names: string[]) {
	const geometry = new T.InstancedBufferGeometry()
	const plane = new T.PlaneGeometry(2, 2)
	geometry.index = plane.index
	geometry.setAttribute('position', plane.getAttribute('position'))
	const attributes = names.map((name) => {
		const attribute = new T.InstancedBufferAttribute(
			new Float32Array(capacity * 4),
			4,
		)
		attribute.setUsage(T.DynamicDrawUsage)
		geometry.setAttribute(name, attribute)
		return attribute
	})
	geometry.instanceCount = 0
	return { geometry, attributes }
}

const PUFF_VERTEX = `
	attribute vec4 place,state;
	varying vec2 tile;
	varying vec4 puff;
	varying float fade,height;
	void main(){
		tile=position.xy;
		puff=state;
		vec4 view=viewMatrix*vec4(place.xyz,1.);
		// Thin out before the camera enters a puff, so a blast never becomes a flat card.
		fade=smoothstep(.45,2.5,-view.z);
		view.xy+=position.xy*place.w;
		height=(inverse(viewMatrix)*view).y;
		gl_Position=projectionMatrix*view;
	}`

// state: age 0-1, seed, heat 0-1, opacity
const PUFF_FRAGMENT = `
	varying vec2 tile;
	varying vec4 puff;
	varying float fade,height;
	uniform sampler2D noise;
	uniform vec3 sun;
	vec3 fire(float t){
		// Soot cools from yellow-white through orange to a dull red.
		vec3 c=mix(vec3(.42,.035,.004),vec3(2.5,.52,.05),smoothstep(.12,.5,t));
		return mix(c,vec3(7.4,3.5,.98),smoothstep(.56,1.,t))*smoothstep(.06,.27,t);
	}
	void main(){
		float r=length(tile);
		if(r>1.)discard;
		float turn=puff.y*6.283+puff.x*(puff.y-.5)*1.4;
		mat2 spin=mat2(cos(turn),-sin(turn),sin(turn),cos(turn));
		vec2 p=spin*tile*.19+vec2(puff.y*7.31,puff.y*3.77);
		vec4 broad=texture2D(noise,p);
		vec2 q=p*2.1+(broad.rg-.5)*.21-vec2(0.,puff.x*.07);
		vec4 fine=texture2D(noise,q);
		float n=broad.b*.58+fine.r*.42;
		float body=1.-r*r+(n-.5)*1.65-puff.x*.42;
		float density=smoothstep(.04,.72,body);
		float alpha=density*puff.w*fade*smoothstep(0.,.32,height);
		if(alpha<.003)discard;
		vec3 normal=normalize(vec3(tile+(transpose(spin)*(fine.gb-.5))*1.7,.35+sqrt(1.-r*r)));
		float direct=max(0.,dot(normal,sun)*.72+.28);
		float soot=mix(.065,.19,smoothstep(.0,.7,puff.x));
		vec3 smoke=soot*(vec3(2.3,1.62,1.04)*direct*direct+vec3(.33,.38,.43)*(.55+.45*normal.y));
		smoke*=.55+.75*n;
		// Negative heat marks pale concrete dust instead of soot.
		smoke*=puff.z<0.?vec3(2.5,2.25,1.95):vec3(1.);
		// Flame survives longest in the dense folds, leaving glowing seams in the smoke.
		float folds=smoothstep(.22,.78,fine.a*.6+broad.a*.4);
		float heat=clamp(max(puff.z,0.)*(.3+1.05*folds)-(1.-body)*.16,0.,1.);
		vec3 glow=fire(heat);
		float opacity=alpha*mix(1.,.86,heat);
		gl_FragColor=vec4(smoke*opacity+glow*alpha,opacity);
	}`

const STREAK_VERTEX = `
	attribute vec4 head,trail;
	varying vec2 tile;
	varying float heat,wet;
	void main(){
		tile=position.xy;
		wet=step(1.5,head.w);
		heat=wet>.5?1.:head.w;
		vec4 a=viewMatrix*vec4(head.xyz,1.);
		vec4 b=viewMatrix*vec4(head.xyz-trail.xyz,1.);
		// Clip the tail in front of the eye to keep its perspective finite.
		if(b.z>-.06&&a.z<-.08)b=mix(a,b,(-.06-a.z)/(b.z-a.z));
		vec2 along=a.xy/max(.06,-a.z)-b.xy/max(.06,-b.z);
		along=length(along)>.00001?normalize(along):vec2(0.,1.);
		vec4 view=mix(b,a,position.y*.5+.5);
		float width=max(trail.w,-view.z*.0008);
		view.xy+=(vec2(along.y,-along.x)*position.x+along*position.y)*width;
		gl_Position=a.z>-.08?vec4(2.,2.,2.,1.):projectionMatrix*view;
	}`

const STREAK_FRAGMENT = `
	varying vec2 tile;
	varying float heat,wet;
	void main(){
		float core=1.-tile.x*tile.x;
		float edge=1.-tile.y*tile.y;
		if(wet>.5){
			float alpha=smoothstep(0.,.4,1.-dot(tile,tile));
			vec3 blood=vec3(.17,.0035,.002)*(.35+core)+vec3(.6,.4,.35)*pow(max(0.,1.-length(tile-vec2(-.35,.4))),7.);
			gl_FragColor=vec4(blood*alpha,alpha);
			return;
		}
		if(heat<0.){
			// Negative heat marks a laser beam, which does not taper.
			gl_FragColor=vec4(vec3(6.5,.075,.02)*core*core*-heat,0.);
			return;
		}
		vec3 c=mix(vec3(2.2,.14,.01),vec3(17.,7.4,1.9),heat*heat);
		gl_FragColor=vec4(c*core*core*(tile.y*.5+.5)*smoothstep(0.,.2,heat),0.);
	}`

type Puff = {
	position: T.Vector3
	velocity: T.Vector3
	age: number
	life: number
	size: number
	growth: number
	seed: number
	heat: number
	burn: number
	opacity: number
	lift: number
}
type Streak = {
	position: T.Vector3
	velocity: T.Vector3
	age: number
	life: number
	width: number
	wet: boolean
}
type Shard = {
	kind: number
	slot: number
	position: T.Vector3
	velocity: T.Vector3
	rotation: T.Quaternion
	axis: T.Vector3
	spin: number
	size: number
	age: number
	hot: number
	resting: boolean
}

/** Bend a box into a torn plate so no two faces catch the light together. */
function plate(w: number, h: number, d: number, tear: number) {
	const geometry = new T.BoxGeometry(w, h, d, 3, 1, 3)
	const points = geometry.getAttribute('position')
	for (let i = 0; i < points.count; i++) {
		const x = points.getX(i)
		const y = points.getY(i)
		const z = points.getZ(i)
		// Hash the position so vertices shared by two faces stay together.
		const wave = Math.sin(x * 91 + z * 57) * tear
		points.setXYZ(
			i,
			x + Math.sin(z * 83 + 1) * tear,
			y + wave + x * x * 1.8,
			z + Math.sin(x * 71 + 2) * tear,
		)
	}
	const flat = geometry.toNonIndexed()
	flat.computeVertexNormals()
	return flat
}

function stainMap() {
	const size = 256
	const canvas = document.createElement('canvas')
	canvas.width = canvas.height = size
	const ctx = canvas.getContext('2d')
	if (!ctx) throw new Error('Canvas unavailable')
	ctx.fillStyle = '#000'
	ctx.fillRect(0, 0, size, size)
	ctx.fillStyle = '#fff'
	// Overlapping lobes keep the pool rounded and uneven.
	for (let i = 0; i < 16; i++) {
		const angle = between(0, Math.PI * 2)
		const reach = between(0, 36)
		ctx.beginPath()
		ctx.arc(
			128 + Math.cos(angle) * reach,
			128 + Math.sin(angle) * reach,
			between(12, 31),
			0,
			Math.PI * 2,
		)
		ctx.fill()
	}
	for (let i = 0; i < 34; i++) {
		const angle = between(0, Math.PI * 2)
		const reach = between(58, 118)
		ctx.beginPath()
		ctx.ellipse(
			128 + Math.cos(angle) * reach,
			128 + Math.sin(angle) * reach,
			between(2, 9),
			between(1, 3.4),
			angle,
			0,
			Math.PI * 2,
		)
		ctx.fill()
	}
	return new T.CanvasTexture(canvas)
}

/** Settle on crates and rebound from their sides and the depot walls. */
function collide(
	position: T.Vector3,
	velocity: T.Vector3,
	dt: number,
	obstacles: T.Box3[],
) {
	let ground = FLOOR
	for (const box of obstacles) {
		if (
			position.x < box.min.x ||
			position.x > box.max.x ||
			position.z < box.min.z ||
			position.z > box.max.z ||
			position.y > box.max.y
		)
			continue
		if (position.y - velocity.y * dt >= box.max.y - 0.01) {
			ground = box.max.y + FLOOR
			continue
		}
		position.addScaledVector(velocity, -dt)
		velocity.x *= -0.35
		velocity.z *= -0.35
	}
	for (const [axis, limit] of [
		['x', 11.8],
		['z', 17.8],
	] as const) {
		if (Math.abs(position[axis]) < limit) continue
		position[axis] = Math.sign(position[axis]) * limit
		velocity[axis] *= -0.35
	}
	if (position.y > ground) return false
	position.y = ground
	return true
}

export function makeBlast(scene: T.Scene, sunPosition: T.Vector3) {
	const puffs: Puff[] = []
	const streaks: Streak[] = []
	const shards: Shard[] = []

	const sun = new T.Vector3()
	const cloud = quads(MAX_PUFFS, ['place', 'state'])
	const smoke = new T.Mesh(
		cloud.geometry,
		new T.ShaderMaterial({
			...PREMULTIPLIED,
			vertexShader: PUFF_VERTEX,
			fragmentShader: PUFF_FRAGMENT,
			uniforms: { noise: { value: turbulence() }, sun: { value: sun } },
		}),
	)
	const rain = quads(MAX_STREAKS, ['head', 'trail'])
	const sparks = new T.Mesh(
		rain.geometry,
		new T.ShaderMaterial({
			...PREMULTIPLIED,
			vertexShader: STREAK_VERTEX,
			fragmentShader: STREAK_FRAGMENT,
			side: T.DoubleSide,
		}),
	)
	smoke.frustumCulled = sparks.frustumCulled = false
	smoke.renderOrder = 2
	sparks.renderOrder = 3
	const flash = new T.PointLight(0xffa04d, 0, 17, 1.7)
	scene.add(smoke, sparks, flash)

	const models = [
		new T.InstancedMesh(
			new T.TorusGeometry(0.2, 0.021, 5, 9, 1.5),
			GRAPHITE,
			SHARDS_PER_KIND,
		),
		new T.InstancedMesh(
			plate(0.17, 0.012, 0.13, 0.014),
			ENAMEL,
			SHARDS_PER_KIND,
		),
		new T.InstancedMesh(
			plate(0.08, 0.03, 0.11, 0.009),
			ORANGE,
			SHARDS_PER_KIND,
		),
		new T.InstancedMesh(
			plate(0.06, 0.04, 0.05, 0.012),
			SLEEVE,
			SHARDS_PER_KIND,
		),
	]
	const next = models.map(() => 0)
	const matrix = new T.Matrix4()
	const size = new T.Vector3()
	for (const model of models) {
		model.castShadow = model.receiveShadow = true
		model.frustumCulled = false
		for (let i = 0; i < SHARDS_PER_KIND; i++)
			model.setMatrixAt(i, matrix.makeScale(0, 0, 0))
		scene.add(model)
	}

	const stains = new T.InstancedMesh(
		new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
		new T.MeshStandardMaterial({
			color: 0x4d0403,
			roughness: 0.17,
			alphaMap: stainMap(),
			transparent: true,
			depthWrite: false,
			polygonOffset: true,
			polygonOffsetFactor: -4,
		}),
		MAX_STAINS,
	)
	stains.frustumCulled = false
	stains.receiveShadow = true
	stains.renderOrder = 1
	stains.count = 0
	scene.add(stains)
	let spilled = 0

	let glare = 0

	function addPuff(puff: Puff) {
		if (puffs.length === MAX_PUFFS) puffs.shift()
		puffs.push(puff)
	}
	function addStreak(streak: Streak) {
		if (streaks.length < MAX_STREAKS) streaks.push(streak)
	}

	function scatter(position: T.Vector3, count: number, speed = 6) {
		for (let i = 0; i < count; i++) {
			addStreak({
				position: position.clone(),
				velocity: new T.Vector3()
					.randomDirection()
					.multiplyScalar(between(0.12, 1) ** 1.4 * speed),
				age: 0,
				life: between(0.15, 0.5),
				width: between(0.0025, 0.005),
				wet: false,
			})
		}
	}

	/** Momentum carries wreckage forward when a drone is shot during its dive. */
	function explode(position: T.Vector3, momentum?: T.Vector3, force = 1) {
		const drift = momentum?.clone().multiplyScalar(0.3) ?? new T.Vector3()
		glare = Math.max(glare, force)
		flash.position.copy(position)
		// A few hot lobes break the silhouette before the main cloud expands.
		const lobes = Array.from({ length: 5 }, () =>
			new T.Vector3().randomDirection(),
		)
		for (let i = 0; i < 46 * force; i++) {
			const burning = i < 28 * force
			const velocity = new T.Vector3().randomDirection()
			if (burning) velocity.lerp(lobes[i % 5], 0.55)
			velocity
				.multiplyScalar(between(1.4, burning ? 7.2 : 4) * force)
				.add(drift)
			addPuff({
				position: position
					.clone()
					.add(scratch.randomDirection().multiplyScalar(between(0, 0.2))),
				velocity,
				age: 0,
				life: between(burning ? 0.75 : 1.4, burning ? 1.7 : 2.6),
				size: between(0.13, 0.29) * (0.3 + 0.7 * force),
				growth: between(0.28, 0.68) * (0.3 + 0.7 * force),
				seed: Math.random(),
				heat: burning ? between(0.82, 1.15) : 0.35,
				burn: between(0.13, 0.4),
				opacity: burning ? 0.95 : 0.72,
				lift: between(0.35, 1.15),
			})
		}
		for (let i = 0; i < 130 * force; i++) {
			const velocity = new T.Vector3()
				.randomDirection()
				.multiplyScalar(2.5 + 13 * Math.random() ** 2)
				.add(drift)
			velocity.y += 1.2
			addStreak({
				position: position.clone(),
				velocity,
				age: 0,
				life: between(0.25, 1.35),
				width: between(0.003, 0.0075),
				wet: false,
			})
		}
		// A drone bursts into light scraps. The other machines leave physical
		// wreckage, so a few small hot chips fill the gaps between their parts.
		const bursts = force >= 1
		for (let i = 0; i < (bursts ? 20 : 9) * force; i++) {
			const kind = !bursts ? i % 4 : i < 4 ? 0 : i < 10 ? 1 : i < 14 ? 2 : 3
			const slot = next[kind]++ % SHARDS_PER_KIND
			const old = shards.findIndex((s) => s.kind === kind && s.slot === slot)
			if (old >= 0) shards.splice(old, 1)
			const velocity = new T.Vector3()
				.randomDirection()
				.multiplyScalar(between(2, 7.5))
				.add(drift)
			velocity.y += 1.8
			shards.push({
				kind,
				slot,
				position: position.clone().addScaledVector(velocity, 0.025),
				velocity,
				rotation: new T.Quaternion().random(),
				axis: new T.Vector3().randomDirection(),
				spin: between(7, 25),
				size: bursts ? between(0.6, 1.35) : between(0.3, 0.7),
				age: 0,
				hot: i % 3 === 0 ? between(0.5, 1.1) : 0,
				resting: false,
			})
		}
	}

	/** Pale powder from concrete, for landings, footfalls and stray rounds. */
	function dust(position: T.Vector3, count: number, spread: number) {
		for (let i = 0; i < count; i++) {
			const angle = between(0, Math.PI * 2)
			addPuff({
				position: position.clone(),
				velocity: new T.Vector3(
					Math.cos(angle) * spread * between(1, 4),
					between(0.2, 1.4) * spread,
					Math.sin(angle) * spread * between(1, 4),
				),
				age: 0,
				life: between(0.6, 1.7),
				size: between(0.05, 0.14) * (0.4 + spread),
				growth: between(0.14, 0.42) * (0.3 + spread),
				seed: Math.random(),
				heat: -1,
				burn: 1,
				opacity: between(0.22, 0.5),
				lift: 0.12,
			})
		}
	}

	/** Muzzle flash, tracer and impact for one rifle round. */
	function shot(from: T.Vector3, end: T.Vector3, hit: boolean) {
		const path = end.clone().sub(from)
		const distance = path.length()
		path.normalize()
		if (glare < 0.3) {
			glare = 0.24
			flash.position.copy(from)
		}
		for (let i = 0; i < 3; i++)
			addPuff({
				position: from.clone().addScaledVector(path, 0.05 + i * 0.07),
				velocity: path.clone().multiplyScalar(between(1, 5)),
				age: 0,
				life: between(0.1, 0.28),
				size: 0.045 - i * 0.008,
				growth: 0.14,
				seed: Math.random(),
				heat: 1.2,
				burn: 0.05,
				opacity: 0.75,
				lift: 0.2,
			})
		addStreak({
			position: from.clone(),
			velocity: path.clone().multiplyScalar(95),
			age: 0,
			life: distance / 95,
			width: 0.007,
			wet: false,
		})
		if (hit) return
		scatter(end, 14, 5)
		dust(end, 4, 0.3)
	}

	const beams: { from: T.Vector3; to: T.Vector3; power: number }[] = []
	/** Queue a laser for this frame only. */
	function beam(from: T.Vector3, to: T.Vector3, power: number) {
		beams.push({ from: from.clone(), to: to.clone(), power })
	}

	function stain(position: T.Vector3, width: number) {
		matrix.compose(
			position,
			new T.Quaternion().setFromAxisAngle(
				new T.Vector3(0, 1, 0),
				between(0, Math.PI * 2),
			),
			size.set(width, 1, width * between(0.65, 1)),
		)
		stains.setMatrixAt(spilled++ % MAX_STAINS, matrix)
		stains.count = Math.min(spilled, MAX_STAINS)
		stains.instanceMatrix.needsUpdate = true
	}

	/** Throw droplets away from the impact. Those reaching the floor leave a stain. */
	function bleed(eye: T.Vector3, forward: T.Vector3, from: T.Vector3) {
		const away = eye.clone().sub(from).setY(0).normalize()
		for (let i = 0; i < 75; i++) {
			const position = eye
				.clone()
				.addScaledVector(forward, between(0.25, 0.5))
				.add(scratch.randomDirection().multiplyScalar(0.16))
			position.y -= 0.16
			const velocity = new T.Vector3()
				.randomDirection()
				.multiplyScalar(between(0.4, 2.7))
				.addScaledVector(forward, between(0.3, 2.6))
				.addScaledVector(away, between(0, 1.4))
			velocity.y += 0.8
			addStreak({
				position,
				velocity,
				age: 0,
				life: 2,
				width: 0.0025 + 0.0085 * Math.random() ** 3,
				wet: true,
			})
		}
	}

	function clear() {
		puffs.length = streaks.length = shards.length = 0
		stains.count = spilled = glare = 0
		for (const model of models) {
			for (let i = 0; i < SHARDS_PER_KIND; i++)
				model.setMatrixAt(i, matrix.makeScale(0, 0, 0))
			model.instanceMatrix.needsUpdate = true
		}
	}

	function update(dt: number, camera: T.Camera, obstacles: T.Box3[]) {
		glare *= Math.exp(-dt * 8.5)
		flash.intensity = glare < 0.004 ? 0 : 150 * glare * between(0.86, 1.08)

		for (let i = shards.length - 1; i >= 0; i--) {
			const shard = shards[i]
			shard.age += dt
			const model = models[shard.kind]
			if (shard.resting && shard.position.y > FLOOR) {
				const foot = scratch.copy(shard.position).setY(0)
				shard.resting = obstacles.some((box) => box.containsPoint(foot))
			}
			if (!shard.resting) {
				shard.velocity.y -= 9.81 * dt
				shard.velocity.multiplyScalar(Math.exp(-dt * 0.35))
				shard.position.addScaledVector(shard.velocity, dt)
				shard.rotation.premultiply(
					new T.Quaternion().setFromAxisAngle(shard.axis, shard.spin * dt),
				)
				if (collide(shard.position, shard.velocity, dt, obstacles)) {
					shard.velocity.y *= -0.34
					shard.velocity.x *= 0.62
					shard.velocity.z *= 0.62
					shard.spin *= 0.55
					if (Math.abs(shard.velocity.y) < 0.45) {
						shard.resting = true
						// Lie flat. The curved duct section needs its own ring axis upright.
						shard.rotation.setFromEuler(
							new T.Euler(
								shard.kind ? between(-0.1, 0.1) : Math.PI / 2,
								shard.kind ? between(0, 6.28) : 0,
								shard.kind ? between(-0.1, 0.1) : between(0, 6.28),
							),
						)
					}
				}
				if (shard.age < shard.hot && Math.random() < dt * 34) {
					addPuff({
						position: shard.position.clone(),
						velocity: shard.velocity.clone().multiplyScalar(0.12),
						age: 0,
						life: between(0.45, 0.95),
						size: 0.035,
						growth: between(0.11, 0.22),
						seed: Math.random(),
						heat: 0.75 * (1 - shard.age / shard.hot),
						burn: 0.16,
						opacity: 0.5,
						lift: 0.4,
					})
				}
			}
			const shrink = 1 - T.MathUtils.smoothstep(shard.age, 16, 18)
			// A plate passing the lens must not hide the next drone.
			const clearance = T.MathUtils.smoothstep(
				shard.position.distanceTo(camera.position),
				0.55,
				1.5,
			)
			matrix.compose(
				shard.position,
				shard.rotation,
				size.setScalar(shard.size * shrink * clearance),
			)
			model.setMatrixAt(shard.slot, matrix)
			model.instanceMatrix.needsUpdate = true
			if (!shrink) shards.splice(i, 1)
		}

		for (let i = streaks.length - 1; i >= 0; i--) {
			const streak = streaks[i]
			streak.age += dt
			streak.velocity.y -= 9.81 * dt
			streak.velocity.multiplyScalar(Math.exp(-dt * (streak.wet ? 0.5 : 1.7)))
			streak.position.addScaledVector(streak.velocity, dt)
			if (collide(streak.position, streak.velocity, dt, obstacles)) {
				if (streak.wet) {
					if (streak.width > 0.0034)
						stain(streak.position, between(9, 24) * streak.width)
					streak.age = streak.life
				}
				streak.velocity.y *= -0.42
				streak.velocity.x *= 0.7
				streak.velocity.z *= 0.7
			}
			if (streak.age >= streak.life) streaks.splice(i, 1)
		}
		const [head, trail] = rain.attributes
		streaks.forEach(({ position, velocity, age, life, width, wet }, i) => {
			head.setXYZW(
				i,
				position.x,
				position.y,
				position.z,
				wet ? 2 : 1 - age / life,
			)
			const exposure = wet ? 0.011 : 0.021
			trail.setXYZW(
				i,
				velocity.x * exposure,
				velocity.y * exposure,
				velocity.z * exposure,
				width,
			)
		})
		let lines = streaks.length
		for (const { from, to, power } of beams) {
			if (lines >= MAX_STREAKS) break
			head.setXYZW(lines, from.x, from.y, from.z, -power)
			trail.setXYZW(
				lines++,
				from.x - to.x,
				from.y - to.y,
				from.z - to.z,
				0.0028,
			)
		}
		beams.length = 0
		head.needsUpdate = trail.needsUpdate = true
		rain.geometry.instanceCount = lines

		for (let i = puffs.length - 1; i >= 0; i--) {
			const puff = puffs[i]
			puff.age += dt
			if (puff.age >= puff.life) {
				puffs.splice(i, 1)
				continue
			}
			puff.velocity.multiplyScalar(Math.exp(-dt * 5.4))
			puff.velocity.y += puff.lift * dt * 3
			puff.position.addScaledVector(puff.velocity, dt)
		}
		camera.updateMatrixWorld()
		const depth = (puff: Puff) =>
			scratch.copy(puff.position).applyMatrix4(camera.matrixWorldInverse).z
		const sorted = puffs
			.map((puff) => ({ puff, z: depth(puff) }))
			.sort((a, b) => a.z - b.z)
		const [place, state] = cloud.attributes
		sorted.forEach(({ puff }, i) => {
			const age = puff.age / puff.life
			const { x, y, z } = puff.position
			const spread = 1 - Math.exp(-puff.age * 4.6)
			place.setXYZW(i, x, y, z, puff.size + puff.growth * spread + age * 0.16)
			state.setXYZW(
				i,
				age,
				puff.seed,
				puff.heat < 0
					? -1
					: Math.min(1, puff.heat * Math.exp(-((puff.age / puff.burn) ** 1.5))),
				puff.opacity * (1 - T.MathUtils.smoothstep(age, 0.35, 1)),
			)
		})
		place.needsUpdate = state.needsUpdate = true
		cloud.geometry.instanceCount = sorted.length
		sun.copy(sunPosition).transformDirection(camera.matrixWorldInverse)
	}

	return { beam, bleed, clear, dust, explode, scatter, shot, update }
}
