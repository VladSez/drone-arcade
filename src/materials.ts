import * as T from 'three'

const loader = new T.TextureLoader()
const textures = new Map<string, T.Texture>()
const pending: Promise<void>[] = []

/** Share image memory across parts, retaining each material's own UV scale. */
export function texture(path: string, x = 1, y = 1, color = false) {
	const key = [path, x, y, color].join(':')
	const cached = textures.get(key)
	if (cached) return cached
	const map = new T.Texture()
	pending.push(
		loader.loadAsync(path).then((source) => {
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
	const prefix = '/materials/' + file
	const original = [
		'concrete_floor_damaged_01',
		'concrete_layers_02',
		'weathered_planks',
		'green_metal_rust',
	].includes(file)
	return {
		map: texture(
			original ? '/' + file + '.jpg' : prefix + '_diffuse.jpg',
			x,
			y,
			true,
		),
		normalMap: texture(prefix + '_nor_gl.jpg', x, y),
		roughnessMap: texture(prefix + '_rough.jpg', x, y),
	}
}

/**
 * A rifle finish that wears through to its base on handled edges and scratches.
 * Its parts need the UVs and wear from `unwrap`, at 20 cm to a tile.
 */
export function wornFinish({
	color,
	base,
	roughness,
	metalness,
	grain,
	wear,
}: {
	color: number
	/** Colour under the finish: bare steel, alloy or scuffed polymer. */
	base: T.ColorRepresentation
	roughness: number
	metalness: number
	grain: number
	wear: number
}) {
	const material = new T.MeshStandardMaterial({
		map: texture('/materials/gunmetal_detail.jpg'),
		normalMap: texture('/materials/gunmetal_nor_gl.jpg'),
		normalScale: new T.Vector2(grain, grain),
		color,
		roughness,
		metalness,
		envMapIntensity: 1.35,
	})
	material.onBeforeCompile = (shader) => {
		shader.uniforms.base = { value: new T.Color(base) }
		shader.uniforms.wear = { value: wear }
		shader.vertexShader =
			'attribute float edge;\nvarying float vEdge;\n' +
			shader.vertexShader.replace(
				'#include <begin_vertex>',
				'#include <begin_vertex>\nvEdge=edge;',
			)
		shader.fragmentShader =
			'uniform vec3 base;\nuniform float wear;\nvarying float vEdge;\n' +
			shader.fragmentShader
				.replace(
					'#include <map_fragment>',
					`
			vec3 detail=texture2D(map,vMapUv).rgb;
			// A second, larger sample stops the pattern from visibly repeating.
			vec3 broad=texture2D(map,vMapUv*.31+.37).rgb;
			float rubbed=smoothstep(.42,.85,vEdge*(.4+.8*broad.r)+.2*detail.r);
			float bared=wear*clamp(max(rubbed,.85*smoothstep(.08,.45,max(detail.g,broad.g))),0.,1.);
			diffuseColor.rgb*=.28+.75*detail.r+.65*broad.r*broad.b;
			diffuseColor.rgb=mix(diffuseColor.rgb,base*(.8+.3*detail.r),bared);
		`,
				)
				.replace(
					'#include <roughnessmap_fragment>',
					`
			// Oil from hands polishes some patches. Dust dulls the rest.
			float roughnessFactor=clamp(roughness+.38*(broad.b-.5)+.2*(detail.r-.5)-.12*bared,.16,1.);
		`,
				)
				.replace(
					'#include <metalnessmap_fragment>',
					'float metalnessFactor=mix(metalness,max(metalness,.92*step(.01,metalness)),bared);',
				)
	}
	return material
}

/** Let highlights break up over the oxide, and expose brighter metal on worn bevels. */
export function bluedMetal(tint: number, finish: number) {
	const steel = texture('/materials/bluing.png')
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
