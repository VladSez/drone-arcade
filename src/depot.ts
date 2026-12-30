import * as T from 'three'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { asset, scanned, texture } from './materials.ts'
import { dirtyGlass } from './glass.ts'
import { Reflector } from 'three/addons/objects/Reflector.js'
import { box, combine, cylinder, line } from './models.ts'
import { makeAmmoCase, makeMedkit, makeStation } from './equipment.ts'
import {
	BOX_SIZE,
	WAGONS,
	LID_HEIGHT,
	SECTIONS,
	SHIPPING_BOXES,
} from './arena.ts'
import { CACHE, MEDKITS, SWITCHES } from './simulation.ts'

function sign(
	parent: T.Group,
	text: string,
	width: number,
	height: number,
	x: number,
	y: number,
	z: number,
	angle = 0,
	background = '#19262a',
) {
	const canvas = document.createElement('canvas')
	canvas.width = 768
	canvas.height = Math.round((768 * height) / width)
	const ctx = canvas.getContext('2d')
	if (!ctx) throw new Error('Canvas unavailable')
	ctx.fillStyle = background
	ctx.fillRect(0, 0, 768, canvas.height)
	ctx.fillStyle = '#ffedd0'
	ctx.textAlign = 'center'
	ctx.textBaseline = 'middle'
	ctx.font = 'bold ' + canvas.height * 0.75 + 'px Anton, sans-serif'
	ctx.fillText(text, 384, canvas.height * 0.51, 704)
	for (let i = 0; i < 4300; i++) {
		ctx.fillStyle = i % 3 ? '#1f151139' : '#7b573546'
		ctx.fillRect(
			(i * 439.47) % canvas.width,
			(i * 67.301) % canvas.height,
			1 + (i % 11) * 0.27,
			1 + (i % 4),
		)
	}
	const map = new T.CanvasTexture(canvas)
	map.colorSpace = T.SRGBColorSpace
	map.anisotropy = 8
	const mesh = new T.Mesh(
		new T.PlaneGeometry(width, height),
		new T.MeshStandardMaterial({
			map,
			roughness: 0.8,
			emissiveMap: map,
			emissive: 0xffffff,
			emissiveIntensity: height < 0.3 ? 0.09 : 0.27,
		}),
	)
	mesh.position.set(x, y, z)
	mesh.rotation.y = angle
	parent.add(mesh)
}

/** Matching jagged ends along a fracture in the grain. */
function splitSlat(width: number, side: number, split: number) {
	const geometry = new T.BoxGeometry(width / 2, 0.176, 0.038, 1, 10, 1)
	const { position, uv } = geometry.attributes
	for (let i = 0; i < position.count; i++) {
		const x = position.getX(i)
		const y = position.getY(i)
		if (x * side > 0) continue
		const tooth = 0.044 * Math.sin(y * 232) + 0.025 * Math.cos(y * 65)
		position.setX(i, x + split + tooth)
		uv.setX(
			i,
			uv.getX(i) + ((split + tooth) * Math.sign(position.getZ(i)) * 2) / width,
		)
	}
	geometry.computeVertexNormals()
	return geometry
}

function plank(
	boards: T.Group,
	wood: T.Material,
	x: number,
	y: number,
	z: number,
	width: number,
	height: number,
	depth: number,
	bevel = 0,
) {
	const part = new T.Group()
	part.position.set(x, y, z)
	box(part, wood, 0, 0, 0, width, height, depth, bevel)
	boards.add(part)
	return part
}

/** The label and nails stay on their boards when the box breaks. */
function shippingBox(wood: T.Material, steel: T.Material, paint: T.Material) {
	const boards = new T.Group()
	const { x: w, y: h, z: d } = BOX_SIZE
	for (const side of [-1, 1]) {
		for (let i = -1; i <= 1; i++) {
			const z = side * (d / 2 - 0.058)
			if (i === 0) {
				const slat = plank(boards, wood, 0, 0, z, w, 0.176, 0.038, 0.004)
				sign(
					slat,
					'↑↑  /  08',
					0.28,
					0.11,
					0,
					0,
					side * 0.02,
					side > 0 ? 0 : Math.PI,
					'#433829',
				)
			} else {
				for (const end of [-1, 1]) {
					const half = new T.Group()
					half.position.set((end * w) / 4, i * 0.18, z)
					half.add(new T.Mesh(splitSlat(w, end, i * side * 0.09), wood))
					boards.add(half)
				}
			}
			plank(
				boards,
				wood,
				(w / 2 - 0.02) * side,
				i * 0.18,
				0,
				0.04,
				0.176,
				d - 0.156,
				0.004,
			)
		}
		plank(boards, wood, 0, (h / 2 - 0.02) * side, 0, w, 0.04, d - 0.076, 0.004)
		for (const edge of [-1, 1]) {
			const batten = plank(
				boards,
				wood,
				edge * (w / 2 - 0.09),
				0,
				side * (d / 2 - 0.019),
				0.079,
				h,
				0.038,
				0.004,
			)
			box(batten, paint, 0, 0.125, side * 0.02, 0.078, 0.06, 0.003)
			for (const y of [-0.245, 0, 0.245])
				cylinder(batten, steel, 0, y, side * 0.02, 0.008, 0.004, 8).rotation.x =
					Math.PI / 2
		}
	}
	return batchBoards(boards)
}

/** The boards on each side of the centre seam support their own half of the lid. */
function crateSection(
	bounds: T.Box3,
	side: number,
	wood: T.Material,
	steel: T.Material,
	paint: T.Material,
) {
	const boards = new T.Group()
	const size = bounds.getSize(new T.Vector3())
	const w = size.x - 0.012
	const h = size.y - LID_HEIGHT
	const d = size.z
	for (const face of [-1, 1]) {
		const z = face * (d / 2 - 0.04)
		for (let i = 0; i < 4; i++) {
			const y = (h * (i + 0.5)) / 4
			const panel = plank(boards, wood, 0, y, z, w, h / 4 - 0.006, 0.08)
			if (i === 0 || i === 3) {
				box(
					panel,
					steel,
					0,
					(i === 0 ? 1 : -1) * (0.09 - h / 8),
					face * 0.045,
					w,
					0.12,
					0.06,
				)
			}
			if (i === 2) box(panel, paint, 0, h * 0.035, face * 0.045, w, 0.11, 0.045)
			if (face === 1 && i === 1)
				sign(
					panel,
					'↑↑  /  ' + String(Math.abs(bounds.min.z + d / 2)).padStart(2, '0'),
					0.44,
					0.16,
					side * w * 0.13,
					-0.035,
					0.045,
					0,
					'#38352c',
				)
		}
		const brace = plank(
			boards,
			wood,
			0,
			h * 0.54,
			face * (d / 2 + 0.075),
			w * 0.96,
			0.135,
			0.055,
		)
		brace.rotation.z = side * face * 0.62
		for (const end of [-1, 1]) {
			cylinder(
				brace,
				steel,
				end * w * 0.38,
				0,
				face * 0.03,
				0.027,
				0.012,
				6,
			).rotation.x = Math.PI / 2
		}
		for (let i = 0; i < 3; i++) {
			const wall = plank(
				boards,
				wood,
				face * (w / 2 - 0.04),
				(h * (i + 0.5)) / 3,
				0,
				0.08,
				h / 3 - 0.006,
				d - 0.16,
			)
			for (const end of [-1, 1])
				box(
					wall,
					steel,
					face * 0.013,
					0,
					end * (d / 2 - 0.04),
					0.08,
					h / 3,
					0.14,
				)
		}
	}
	for (let i = 0; i < 4; i++)
		plank(
			boards,
			wood,
			0,
			h + LID_HEIGHT - 0.028,
			(i - 1.5) * 0.49,
			w,
			0.056,
			0.465,
		)
	return batchBoards(boards)
}

// Batch intact boxes by material, keeping the individual planks for physics.
function batchBoards(boards: T.Group) {
	const intact = new T.Group()
	for (const part of boards.children) {
		part.updateMatrix()
		for (const mesh of part.children) {
			mesh.castShadow = mesh.receiveShadow = true
			const copy = mesh.clone()
			copy.applyMatrix4(part.matrix)
			intact.add(copy)
		}
	}
	combine(intact)
	return { boards, intact }
}

function puddles(floor: T.Texture) {
	const reflection = new Reflector(new T.PlaneGeometry(24, 36), {
		textureWidth: 1440,
		textureHeight: 900,
		multisample: 0,
		clipBias: 0.002,
		shader: {
			uniforms: {
				tDiffuse: { value: null },
				textureMatrix: { value: null },
				color: { value: null },
				stone: { value: null },
			},
			vertexShader: `
				uniform mat4 textureMatrix;
				varying vec4 projected;
				varying vec2 tile;
				varying vec3 world;
				void main(){
					tile=uv*vec2(4.,6.);
					projected=textureMatrix*vec4(position,1.);
					world=(modelMatrix*vec4(position,1.)).xyz;
					gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
				}`,
			fragmentShader: `
				uniform sampler2D tDiffuse,stone;
				varying vec4 projected;
				varying vec2 tile;
				varying vec3 world;
				void main(){
					float h=texture2D(stone,tile).g;
					float wet=texture2D(stone,tile*.36+vec2(.21,.1)).g;
					float coverage=1.-smoothstep(.052,.074,wet*.58+h*.42+.009*sin(world.x*3.+sin(world.z*2.)));
					float ripple=texture2D(stone,tile*3.1).g;
					float grain=texture2D(stone,tile*6.).r;
					vec2 distort=vec2(dFdx(h),dFdy(h))*.11+vec2(ripple-.075,grain-.1)*(.018+.17*(1.-coverage));
					vec3 image=texture2D(tDiffuse,projected.xy/projected.w+distort).rgb;
					float grazing=1.-abs(normalize(cameraPosition-world).y);
					gl_FragColor=vec4(image*.88,(.052+.72*coverage)*(.065+.87*pow(grazing,2.7)));
					#include <tonemapping_fragment>
					#include <colorspace_fragment>
				}`,
		},
	})
	reflection.rotation.x = -Math.PI / 2
	reflection.position.y = 0.009
	if (reflection.material instanceof T.ShaderMaterial) {
		reflection.material.uniforms.stone.value = floor
		reflection.material.transparent = true
		reflection.material.depthWrite = false
	}
	return reflection
}

export async function makeDepot(
	scene: T.Scene,
	onDownload?: (share: number) => void,
) {
	const [response, floorResponse, skyline] = await Promise.all([
		fetch(asset('bounce.bin')),
		fetch(asset('ground.bin')),
		new HDRLoader().loadAsync(
			asset('materials/industrial_sunset.hdr'),
			({ loaded, total }) => total && onDownload?.(loaded / total),
		),
	])
	if (!response.ok || !floorResponse.ok)
		throw new Error('Lighting data unavailable')
	const bake = new Uint8Array(await response.arrayBuffer())
	const floorLight = new Uint8Array(await floorResponse.arrayBuffer())
	if (bake.length !== 23040 || floorLight.length !== 144 * 216 * 4)
		throw new Error('Incomplete lighting data')
	await document.fonts.load('36px Anton')
	scene.background = new T.Color(0xffefd2).multiplyScalar(3)
	scene.fog = new T.FogExp2(0x384851, 0.022)
	const sun = new T.DirectionalLight(0xffcf97, 9.8)
	sun.position.set(34, 40, -22)
	sun.castShadow = true
	Object.assign(sun.shadow.camera, {
		left: -24,
		right: 24,
		top: 24,
		bottom: -24,
		near: 18,
		far: 90,
	})
	sun.shadow.mapSize.set(4096, 4096)
	sun.shadow.normalBias = 0.025
	sun.shadow.bias = -0.00008
	scene.add(sun, new T.HemisphereLight(0xc0daff, 0x9e7958, 0.48))
	const architecture = new T.Group()
	const steel = new T.MeshStandardMaterial({
		...scanned('metal_plate_02', 1, 1),
		color: 0x9cadb6,
		roughness: 0.89,
		metalness: 0.63,
	})
	const black = new T.MeshStandardMaterial({ color: 0x181d1e })
	const paint = new T.MeshStandardMaterial({
		...scanned('rusty_metal_sheet'),
		color: new T.Color(1.95, 0.49, 0.15),
		roughness: 0.92,
		metalness: 0.38,
	})
	const yellow = new T.MeshStandardMaterial({
		...scanned('rusty_metal_sheet'),
		color: new T.Color(2.4, 1.63, 0.32),
	})
	const rust = new T.MeshStandardMaterial({
		...scanned('green_metal_rust', 2, 1),
		metalness: 0.24,
		color: 0xa9aea5,
	})
	const wood = new T.MeshStandardMaterial({
		...scanned('weathered_planks'),
		color: new T.Color(1.65, 1.51, 1.35),
	})
	const lamp = new T.MeshBasicMaterial({ color: new T.Color(4, 3.8, 3.2) })
	const sky = new T.MeshBasicMaterial({
		color: new T.Color(3.2, 2.9, 2.5),
		side: T.DoubleSide,
	})
	const glass = new T.Group()
	const grime = texture('concrete_layers_02.jpg')
	const windowGlass = dirtyGlass(grime, skyline, false)
	const skylight = dirtyGlass(grime, skyline, true)
	const floorMaps = scanned('concrete_floor_damaged_01', 4, 6)
	const returnLight = new T.DataTexture(floorLight, 144, 216)
	returnLight.magFilter = returnLight.minFilter = T.LinearFilter
	returnLight.needsUpdate = true
	const floor = new T.Mesh(
		new T.PlaneGeometry(24, 36),
		new T.MeshStandardMaterial({
			lightMap: returnLight,
			lightMapIntensity: 1.75,
			...floorMaps,
			normalScale: new T.Vector2(0.74, 0.74),
			roughness: 0.97,
			color: 0xe6e1d8,
		}),
	)
	floor.rotation.x = -Math.PI / 2
	floor.receiveShadow = true
	const water = puddles(floorMaps.map)
	scene.add(floor, water)

	for (let side = 0; side < 4; side++) {
		const pixels = new Uint8Array(144 * 40 * 4)
		for (let i = 0; i < 144 * 40; i++) {
			const b = bake[side * 144 * 40 + i]
			pixels.set([b, b * 0.73, b * 0.46, 255], i * 4)
		}
		const lightMap = new T.DataTexture(pixels, 144, 40)
		lightMap.magFilter = lightMap.minFilter = T.LinearFilter
		lightMap.needsUpdate = true
		const material = new T.MeshStandardMaterial({
			...scanned('concrete_layers_02', side % 2 ? 7 : 5, 2),
			lightMap,
			lightMapIntensity: 2.35,
		})

		const wall = new T.Group()
		wall.rotation.y = (-side * Math.PI) / 2
		const z = side % 2 ? -12 : -18
		const width = side % 2 ? 36 : 24
		const panel = new T.Mesh(new T.PlaneGeometry(width, 10), material)
		panel.position.set(0, 5, z)
		panel.receiveShadow = true
		panel.castShadow = side !== 1
		wall.add(panel)
		const plaster = material.clone()
		plaster.map = texture('materials/plaster.png', width / 12, 1, true)
		const skirt = new T.PlaneGeometry(width, 4)
		// The paint spans just the lower four metres. Retain the full wall UVs
		// for its baked illumination and tile only the paint.
		const uv = skirt.attributes.uv.clone()
		for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * 0.4)
		skirt.setAttribute('uv1', uv)
		lightMap.channel = 1
		panel.geometry.setAttribute('uv1', panel.geometry.attributes.uv)
		const lower = new T.Mesh(skirt, plaster)
		lower.position.set(0, 2, z + 0.015)
		lower.receiveShadow = true
		wall.add(lower)
		// Window panels sit just in front of the interior wall. The opaque
		// parapet and headers still block sunlight on the east facade.
		if (side === 1) {
			box(architecture, steel, 12.12, 2, 0, 0.18, 4, 36)
			box(architecture, steel, 12.12, 9.5, 0, 0.18, 1, 36)
		}
		for (let a = -width / 2 + 3; a < width / 2; a += 6) {
			const windowPane = new T.Mesh(
				new T.PlaneGeometry(5.72, 4.93),
				windowGlass,
			)
			windowPane.position.set(a, 6.5, z + 0.05)
			wall.add(windowPane)
			for (let j = -3; j <= 3; j++)
				box(wall, steel, a + j * 0.95, 6.5, z + 0.11, 0.062, 5, 0.11)
			for (let j = 0; j <= 4; j++)
				box(wall, steel, a, 4 + 1.25 * j, z + 0.12, 5.84, 0.06, 0.1)
			box(wall, black, a, 3.96, z + 0.13, 6, 0.17, 0.33)
			box(wall, steel, a - 3, 5, z + 0.19, 0.32, 10, 0.38)
			box(wall, paint, a - 3, 1.15, z + 0.22, 0.34, 2.3, 0.4)
			box(wall, steel, a, 0.1, z + 0.04, 6, 0.2, 0.1)
			box(wall, black, a, 3.62, z + 0.17, 2.1, 0.19, 0.2)
			box(wall, lamp, a, 3.6, z + 0.28, 1.8, 0.046, 0.08)
		}
		scene.add(wall)
		// Keep the window panes out of the sun shadow pass.
		const bars = new T.Group()
		for (const part of [...wall.children])
			if (part instanceof T.Mesh && part.geometry instanceof T.BoxGeometry)
				bars.add(part)
		combine(bars)
		wall.add(bars)
	}

	for (let x = -12; x <= 12; x += 8)
		box(architecture, rust, x, 10, 0, 4, 0.18, 36)
	for (let x = -8; x <= 8; x += 8) {
		box(glass, skylight, x, 10.16, 0, 4, 0.05, 36)
		for (let j = -2; j <= 2; j++)
			box(architecture, steel, x + j, 9.98, 0, 0.068, 0.18, 36)
		for (let z = -18; z <= 18; z += 1.5)
			box(architecture, steel, x, 9.96, z, 4, 0.12, 0.066)
	}
	for (let z = -18; z <= 18; z += 6) {
		for (const h of [8.35, 9.77])
			box(architecture, steel, 0, h, z, 24, 0.19, 0.22)
		for (let i = 0; i < 16; i++) {
			box(
				architecture,
				steel,
				-11.25 + 1.5 * i,
				9.05,
				z,
				2.1,
				0.12,
				0.13,
			).rotation.z = (i % 2 ? 1 : -1) * 0.756
		}
		for (const x of [-9, 9]) {
			box(architecture, steel, x, 8.35, z, 0.3, 0.45, 36 / 7)
			box(
				architecture,
				steel,
				Math.sign(x) * 10.7,
				7.2,
				z,
				0.22,
				3.7,
				0.19,
			).rotation.z = Math.sign(x) * 0.81
		}
	}
	for (const side of [-1, 1]) {
		box(architecture, paint, side * 8.6, 7.9, 0, 0.28, 0.46, 36)
		for (let i = 0; i < 4; i++)
			box(
				architecture,
				steel,
				side * 11.62,
				2.55 + i * 0.14,
				0,
				0.14,
				0.082,
				36,
			)
	}
	for (let z = -15; z <= 15; z += 6) {
		const curve = new T.CatmullRomCurve3([
			new T.Vector3(-11, 8, z),
			new T.Vector3(-5, 5.4 + Math.sin(z), z + 1),
			new T.Vector3(2, 7.9, z),
			new T.Vector3(9, 7.7, z),
		])
		architecture.add(new T.Mesh(new T.TubeGeometry(curve, 40, 0.033, 5), black))
	}
	const rail = new T.MeshStandardMaterial({
		...scanned('rusty_metal_sheet', 0.18, 13),
		roughness: 0.46,
		metalness: 0.78,
		envMapIntensity: 1.25,
	})
	for (const track of [-7, 0, 7]) {
		for (const side of [-1, 1]) {
			const x = track + side * 0.79
			box(architecture, black, x, 0.006, 0, 0.27, 0.024, 36)
			box(architecture, steel, x, 0.034, 0, 0.088, 0.068, 36)
			box(architecture, rail, x, 0.073, 0, 0.104, 0.028, 36, 0.009)
			box(architecture, yellow, track + side * 1.72, 0.013, 0, 0.064, 0.008, 36)
			for (let z = -17.8; z < 18; z += 1.2) {
				box(architecture, steel, x, 0.023, z, 0.33, 0.04, 0.145)
				for (const s of [-1, 1])
					cylinder(
						architecture,
						steel,
						x + s * 0.108,
						0.056,
						z,
						0.027,
						0.037,
						6,
					)
			}
		}
	}
	for (let i = 0; i < 2; i++) {
		const z = i === 0 ? -10 : 11
		box(architecture, paint, 0, 7.44, z, 18, 0.64, 0.66)
		for (const side of [-1, 1])
			box(architecture, steel, 0, 7.44 + side * 0.36, z, 18.3, 0.09, 0.87)
		for (let j = -8; j <= 8; j++)
			box(architecture, black, j, 7.45, z, 0.074, 0.72, 0.74)
		box(architecture, steel, i === 0 ? 4 : -5, 7.02, z, 1.46, 0.51, 1.18)
		for (const side of [-1, 1])
			box(
				architecture,
				black,
				(i === 0 ? 4 : -5) + side * 0.18,
				6.03,
				z,
				0.037,
				2.08,
				0.037,
			)
		box(architecture, yellow, i === 0 ? 4 : -5, 5.03, z, 0.55, 0.31, 0.36)
		sign(architecture, '07     /     12 t', 1.64, 0.52, 0, 7.44, z + 0.38)
	}
	function contactShadow(x: number, z: number, w: number, d: number) {
		const base = new T.Mesh(
			new T.PlaneGeometry(w + 0.95, d + 0.95),
			new T.ShaderMaterial({
				transparent: true,
				depthWrite: false,
				uniforms: { size: { value: new T.Vector2(w, d) } },
				vertexShader:
					'varying vec2 p; void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
				fragmentShader:
					'uniform vec2 size;varying vec2 p;void main(){float d=length(max(abs(p)-size*.5,0.));gl_FragColor=vec4(0.,0.,0.,.77*exp(-d*7.));}',
			}),
		)
		base.position.set(x, 0.019, z)
		base.rotation.x = -Math.PI / 2
		base.renderOrder = 1
		return base
	}

	const breakables = new Map<T.Box3, { intact: T.Group; boards: T.Group }>()
	SECTIONS.forEach((bounds, index) => {
		const section = crateSection(bounds, index % 2 ? 1 : -1, wood, steel, paint)
		bounds.getCenter(section.intact.position).setY(0)
		section.intact.add(
			contactShadow(
				0,
				0,
				bounds.max.x - bounds.min.x,
				bounds.max.z - bounds.min.z,
			),
		)
		scene.add(section.intact)
		breakables.set(bounds, section)
	})
	for (const [x, z, w, h, d] of WAGONS) {
		scene.add(contactShadow(x, z, w, d))
		box(architecture, rust, x, h / 2, z, w, h, d)
		for (const s of [-1, 1]) {
			for (const t of [-1, 1]) {
				box(
					architecture,
					steel,
					x + (s * w) / 2,
					h / 2,
					z + (t * d) / 2,
					0.12,
					h + 0.06,
					0.12,
				)
				box(
					architecture,
					steel,
					x,
					t * (h / 2 - 0.09) + h / 2,
					z + (s * d) / 2,
					w,
					0.12,
					0.07,
				)
				box(
					architecture,
					steel,
					x + (s * w) / 2,
					t * (h / 2 - 0.09) + h / 2,
					z,
					0.07,
					0.12,
					d,
				)
			}
			for (let j = 0; j < d; j += 0.34)
				box(
					architecture,
					steel,
					x + (s * w) / 2,
					h / 2,
					z - d / 2 + j,
					0.088,
					h,
					0.07,
				)
		}
	}
	for (const x of [-7, 0, 7]) {
		if (x !== 0) box(architecture, rust, x, 2, -17.74, 4.8, 4, 0.24)
		for (const side of [-1, 1])
			box(architecture, steel, x + side * 2.35, 2, -17.56, 0.27, 4, 0.36)
		sign(
			architecture,
			x === 0 ? 'EXIT    /    07' : x < 0 ? '06' : '08',
			3.3,
			0.82,
			x,
			4.41,
			-17.45,
			0,
			x === 0 ? '#006858' : '#1f2729',
		)
	}
	box(glass, sky, 0, 1.95, -17.91, 4.6, 3.9, 0.03)
	const gate = new T.Group()
	box(gate, rust, 0, 0, 0, 4.6, 4, 0.16)
	for (let j = -1.95; j < 2; j += 0.16)
		box(gate, steel, 0, j, 0.09, 4.58, 0.046, 0.08)
	box(gate, yellow, 0, -1.89, 0.16, 4.52, 0.16, 0.06)
	gate.position.set(0, 2, -17.65)
	combine(gate)
	scene.add(gate)
	const switches = SWITCHES.map((p, i) => {
		const station = makeStation(i ? 'B' : 'A')
		station.group.position.copy(p)
		station.group.rotation.y = i ? -Math.PI / 2 : Math.PI / 2
		scene.add(station.group)
		return station
	})
	const ammo = makeAmmoCase()
	const crates = CACHE.map((p) => {
		const group = ammo.clone()
		group.position.set(p.x, 0.21, p.z)
		scene.add(group)
		return group
	})
	const kit = makeMedkit()
	const medkits = MEDKITS.map((p) => {
		const group = kit.clone()
		group.position.set(p.x, 0.227, p.z)
		// Turn the front towards the middle of the hall, where the player comes from.
		group.rotation.y = p.x < 0 ? 0.7 : -0.6
		scene.add(group)
		return group
	})
	// Sagging services at different depths break up the repeating roof bays.
	for (const side of [-1, 1]) {
		for (let j = 0; j < 5; j++) {
			const x = side * (8.16 - j * 0.23)
			const z = -15 + j * 6
			const low = 4.8 + 0.91 * Math.sin(j * 39 + side)
			line(
				architecture,
				black,
				[
					[x, 7.86, z - 2.8],
					[x - 0.57, low, z],
					[x + 0.6, low + 0.77, z + 1.6],
					[x, 7.86, z + 3.1],
				],
				0.026,
			)
			line(
				architecture,
				steel,
				[
					[x, 7.81, z - 2.8],
					[x - 0.6, low + 0.16, z],
					[x, 7.78, z + 3.1],
				],
				0.014,
			)
			if (j % 2 === 0)
				line(
					architecture,
					black,
					[
						[x, 7.82, z + 0.7],
						[x - 0.11, 6.21, z + 0.52],
						[x + 0.14, 4.35, z + 0.48],
						[x + 0.18, 4.18, z + 0.31],
					],
					0.018,
				)
			const wallX = side * 11.54
			cylinder(architecture, steel, wallX, 2.05, z, 0.11, 4.1)
			for (let k = 0; k < 4; k++)
				cylinder(architecture, rust, wallX, 0.35 + k * 1.1, z, 0.143, 0.092, 16)
			box(architecture, steel, wallX, 2.13, z + 0.54, 0.31, 0.86, 0.54, 0.035)
			for (let k = 0; k < 7; k++)
				box(
					architecture,
					black,
					wallX - side * 0.165,
					2.16 + k * 0.036,
					z + 0.54,
					0.019,
					0.016,
					0.32,
				)
		}
	}
	for (const z of [-8, 3, 10]) {
		const x = z === 3 ? 1 : -1
		line(
			architecture,
			black,
			[
				[x * 11.55, 1.42, z],
				[x * 11.07, 0.08, z + 0.02],
				[x * 8.83, 0.061, z + 0.24],
				[x * 7.7, 0.117, z + 1.5],
				[x * 6.16, 0.11, z + 1.95],
				[x * 5, 0.052, z + 0.36],
				[x * 3.47, 0.05, z - 0.7],
				[x * 2.9, 0.05, z],
				[x * 4.02, 0.049, z + 0.91],
				[x * 7, 0.121, z + 1.1],
				[x * 11.6, 0.049, z + 2],
			],
			0.035,
		)
	}
	// Larger fragments collect near the edges of the service lanes.
	for (let i = 0; i < 1200; i++) {
		const x = 12 * Math.sin(i * 37.66)
		const z = 18 * Math.cos(i * 57.43)
		const scale =
			(0.024 + (0.105 * (i % 9)) / 9) * (Math.abs(x) > 8 ? 1.8 : 0.7)
		box(
			architecture,
			i % 3 ? steel : rust,
			x,
			0.024,
			z,
			scale,
			scale * 0.41,
			scale * 1.6,
		).rotation.set(i, 0.7 * i, i * 0.2)
	}
	combine(architecture)
	scene.add(architecture, glass)
	const pine = wood.clone()
	pine.color.setRGB(3.2, 2.5, 1.65)
	pine.emissiveMap = pine.map
	pine.emissive.setRGB(0.32, 0.24, 0.14)
	const { boards, intact } = shippingBox(pine, steel, yellow)
	for (const bounds of SHIPPING_BOXES) {
		const crate = intact.clone()
		bounds.getCenter(crate.position)
		scene.add(crate)
		breakables.set(bounds, { intact: crate, boards })
	}
	return { gate, switches, crates, medkits, sun, water, breakables }
}
