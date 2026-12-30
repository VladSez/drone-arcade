import * as T from 'three'

const loader = new T.TextureLoader()
const textures = new Map<string, T.Texture>()
const pending: Promise<void>[] = []

/** Where a file from `public/` is served, also when the game is in a subfolder. */
export function asset(path: string) {
	return import.meta.env.BASE_URL + path
}

/** Share image memory across parts, retaining each material's own UV scale. */
export function texture(path: string, x = 1, y = 1, color = false) {
	const key = [path, x, y, color].join(':')
	const cached = textures.get(key)
	if (cached) return cached
	const map = new T.Texture()
	pending.push(
		loader.loadAsync(asset(path)).then((source) => {
			map.image = source.image
			map.needsUpdate = true
		}),
	)
	map.wrapS = map.wrapT = T.RepeatWrapping
	map.repeat.set(x, y)
	map.anisotropy = 8
	if (color) map.colorSpace = T.SRGBColorSpace
	textures.set(key, map)
	return map
}

export async function finishTextures(onProgress?: (share: number) => void) {
	let done = 0
	await Promise.all(
		pending.map((image) =>
			image.then(() => onProgress?.(++done / pending.length)),
		),
	)
}

export function scanned(file: string, x = 1, y = 1) {
	const prefix = 'materials/' + file
	const original = [
		'concrete_floor_damaged_01',
		'concrete_layers_02',
		'weathered_planks',
		'green_metal_rust',
	].includes(file)
	return {
		map: texture(
			original ? file + '.jpg' : prefix + '_diffuse.jpg',
			x,
			y,
			true,
		),
		normalMap: texture(prefix + '_nor_gl.jpg', x, y),
		roughnessMap: texture(prefix + '_rough.jpg', x, y),
	}
}

/** Let highlights break up over the oxide, and expose brighter metal on worn bevels. */
export function bluedMetal(tint: number, finish: number) {
	const steel = texture('materials/bluing.png')
	const metal = new T.MeshStandardMaterial({
		map: steel,
		color: tint,
		metalness: 0.83,
		roughness: finish,
		bumpMap: steel,
		bumpScale: 0.00012,
		envMapIntensity: 1.55,
	})
	metal.onBeforeCompile = (shader) => {
		shader.vertexShader =
			'varying float bevel;\n' +
			shader.vertexShader.replace(
				'#include <beginnormal_vertex>',
				`
			#include <beginnormal_vertex>
			vec3 n=abs(objectNormal);
			bevel=smoothstep(.02,.23,1.-max(max(n.x,n.y),n.z));
		`,
			)
		shader.fragmentShader =
			'varying float bevel;\n' +
			shader.fragmentShader
				.replace(
					'#include <map_fragment>',
					`
			vec3 oxide=texture2D(map,vMapUv).rgb;
			float nick=smoothstep(.23,.44,oxide.g);
			float exposed=max(nick,bevel*smoothstep(.155,.245,oxide.g));
			diffuseColor.rgb*=pow(oxide*4.9,vec3(1.65));
			diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.49,.48,.44),.76*exposed);
		`,
				)
				.replace(
					'#include <roughnessmap_fragment>',
					`
			float roughnessFactor=clamp(roughness+.88*(.19-oxide.g)-.09*exposed,.18,.62);
		`,
				)
	}
	return metal
}

/** Thick paint over steel. It chips along the bevels, then rust runs from the chips. */
export function armorPaint(tint: number) {
	const paint = new T.MeshStandardMaterial({
		...scanned('metal_plate_02'),
		color: tint,
		metalness: 0.3,
		roughness: 1,
		envMapIntensity: 1.25,
	})
	paint.normalScale.setScalar(0.45)
	paint.onBeforeCompile = (shader) => {
		shader.vertexShader =
			'attribute float edge;\nvarying float vEdge;\n' +
			shader.vertexShader.replace(
				'#include <begin_vertex>',
				'#include <begin_vertex>\nvEdge=edge;',
			)
		shader.fragmentShader =
			'varying float vEdge;\nfloat bare;\n' +
			shader.fragmentShader
				.replace(
					'#include <map_fragment>',
					`
			vec3 stain=texture2D(map,vMapUv).rgb;
			float grain=smoothstep(.035,.17,texture2D(map,vMapUv*2.7+.31).g);
			float chip=smoothstep(.15,.21,stain.g)*smoothstep(.35,.7,grain);
			bare=clamp(vEdge*(.35+.65*smoothstep(.1,.45,grain))+.7*chip,0.,1.);
			float rust=smoothstep(.02,.075,stain.r-stain.b);
			diffuseColor.rgb*=.5*(.6+.7*smoothstep(.03,.17,stain.g));
			diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.17,.065,.024),.42*rust);
			diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.62,.6,.56),.9*bare);
		`,
				)
				.replace(
					'#include <roughnessmap_fragment>',
					`
			float roughnessFactor=mix(.42+.4*texture2D(roughnessMap,vRoughnessMapUv).g,.3,bare);
		`,
				)
				.replace(
					'#include <metalnessmap_fragment>',
					'float metalnessFactor=mix(metalness,.92,bare);',
				)
	}
	return paint
}
