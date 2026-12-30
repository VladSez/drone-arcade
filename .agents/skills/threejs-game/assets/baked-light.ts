/** Loads what scripts/bake.ts wrote and lights Three.js materials with it. */
import * as T from 'three'

// Written for Three.js r188. If an upgrade renames this line, stop here rather
// than silently counting the environment's light twice.
const IBL = 'irradiance += getIBLIrradiance( geometryNormal );'
const maps = T.ShaderChunk.lights_fragment_maps
if (!maps.includes(IBL)) throw new Error('baked-light.ts: lights_fragment_maps has changed in this version of Three.js')
const mapsWithoutIbl = maps.replace(IBL, '')

type Vec = [number, number, number]
type Chart = { name: string; width: number; height: number; origin: Vec; u: Vec; v: Vec; sky: number; bounce: number }
type Manifest = { version: number; charts: Chart[]; probes?: { min: Vec; max: Vec; count: Vec; bands: number[] } }

/** Pass the path without an extension, for example '/light'. */
export async function loadBakedLight(path: string) {
	const get = async (url: string) => {
		const response = await fetch(url)
		if (!response.ok) throw new Error(response.status + ' ' + url)
		return response
	}
	const [manifest, bytes] = await Promise.all([
		get(path + '.json').then((response) => response.json() as Promise<Manifest>),
		get(path + '.bin').then((response) => response.arrayBuffer()),
	])
	const maps = new Map<string, { chart: Chart; texture: T.DataTexture }>()
	for (const chart of manifest.charts) {
		const texture = new T.DataTexture(new Uint16Array(chart.width * chart.height * 4), chart.width, chart.height, T.RGBAFormat, T.HalfFloatType)
		texture.magFilter = texture.minFilter = T.LinearFilter
		texture.channel = 1
		maps.set(chart.name, { chart, texture })
	}

	/** 1 is physically right. 0 leaves only light from the sky, to show or debug the bounce. */
	function setBounce(amount: number) {
		for (const { chart, texture } of maps.values()) {
			const size = chart.width * chart.height * 4
			const sky = new Uint16Array(bytes, chart.sky, size)
			const bounce = new Uint16Array(bytes, chart.bounce, size)
			const data = texture.image.data as Uint16Array
			for (let i = 0; i < size; i++)
				data[i] = i % 4 === 3 ? 15360 : T.DataUtils.toHalfFloat(T.DataUtils.fromHalfFloat(sky[i]) + amount * T.DataUtils.fromHalfFloat(bounce[i]))
			texture.needsUpdate = true
		}
	}
	setBounce(1)

	/**
	 * Lights a flat mesh from one chart. It needs its own geometry and material:
	 * the second set of UVs comes from where the mesh stands in the world.
	 */
	function applyMap(mesh: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>, name: string) {
		const found = maps.get(name)
		if (!found) throw new Error('No baked light called ' + name)
		const { chart, texture } = found
		mesh.updateWorldMatrix(true, false)
		const u = new T.Vector3(...chart.u)
		const v = new T.Vector3(...chart.v)
		const origin = new T.Vector3(...chart.origin)
		const { position } = mesh.geometry.attributes
		const uv = new Float32Array(position.count * 2)
		const point = new T.Vector3()
		for (let i = 0; i < position.count; i++) {
			point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).sub(origin)
			uv[i * 2] = point.dot(u) / u.lengthSq()
			uv[i * 2 + 1] = point.dot(v) / v.lengthSq()
		}
		mesh.geometry.setAttribute('uv1', new T.BufferAttribute(uv, 2))
		mesh.material.lightMap = texture
		mesh.material.lightMapIntensity = 1
		patch(mesh.material, false)
	}

	const probes = manifest.probes
	const bands = probes?.bands.map((offset) => {
		const [w, h, d] = probes.count
		const texture = new T.Data3DTexture(new Uint16Array(bytes, offset, w * h * d * 4), w, h, d)
		texture.format = T.RGBAFormat
		texture.type = T.HalfFloatType
		texture.magFilter = texture.minFilter = T.LinearFilter
		texture.wrapS = texture.wrapT = texture.wrapR = T.ClampToEdgeWrapping
		texture.unpackAlignment = 1
		texture.needsUpdate = true
		return texture
	})

	/** Lights a moving object's material from the probe grid. */
	function applyProbes(material: T.MeshStandardMaterial) {
		if (!probes || !bands) throw new Error('The bake has no probes')
		patch(material, true)
	}

	/**
	 * Adds probe light, and drops the diffuse part of the environment map: the
	 * bake already holds that light, so keeping both would count it twice.
	 * Reflections from the environment map stay.
	 */
	function patch(material: T.MeshStandardMaterial, withProbes: boolean) {
		const before = material.onBeforeCompile
		material.onBeforeCompile = (shader, renderer) => {
			before.call(material, shader, renderer)
			shader.fragmentShader = shader.fragmentShader.replace(
				'#include <lights_fragment_maps>',
				mapsWithoutIbl,
			)
			if (!withProbes || !probes || !bands) return
			const [w, h, d] = probes.count
			Object.assign(shader.uniforms, {
				probe0: { value: bands[0] },
				probeX: { value: bands[1] },
				probeY: { value: bands[2] },
				probeZ: { value: bands[3] },
				probeMin: { value: new T.Vector3(...probes.min) },
				probeSpan: { value: new T.Vector3(...probes.max).sub(new T.Vector3(...probes.min)).max(new T.Vector3(1e-6, 1e-6, 1e-6)) },
				probeCount: { value: new T.Vector3(w, h, d) },
			})
			shader.vertexShader = shader.vertexShader
				.replace('#include <common>', '#include <common>\nvarying vec3 vProbePoint;')
				.replace(
					'#include <project_vertex>',
					`#include <project_vertex>
					vec4 probePoint = vec4( transformed, 1.0 );
					#ifdef USE_INSTANCING
						probePoint = instanceMatrix * probePoint;
					#endif
					vProbePoint = ( modelMatrix * probePoint ).xyz;`,
				)
			shader.fragmentShader = shader.fragmentShader
				.replace(
					'#include <common>',
					`#include <common>
					precision highp sampler3D;
					uniform sampler3D probe0, probeX, probeY, probeZ;
					uniform vec3 probeMin, probeSpan, probeCount;
					varying vec3 vProbePoint;`,
				)
				.replace(
					'#include <lights_fragment_begin>',
					`#include <lights_fragment_begin>
					#if defined( RE_IndirectDiffuse )
						// Probes sit at texel centres.
						vec3 probeAt = ( clamp( ( vProbePoint - probeMin ) / probeSpan, 0.0, 1.0 ) * ( probeCount - 1.0 ) + 0.5 ) / probeCount;
						vec3 probeNormal = inverseTransformDirection( normal, viewMatrix );
						irradiance += max( vec3( 0.0 ), texture( probe0, probeAt ).rgb
							+ texture( probeX, probeAt ).rgb * probeNormal.x
							+ texture( probeY, probeAt ).rgb * probeNormal.y
							+ texture( probeZ, probeAt ).rgb * probeNormal.z );
					#endif`,
				)
		}
		const key = material.customProgramCacheKey()
		material.customProgramCacheKey = () => key + (withProbes ? '|probes' : '|baked')
		material.needsUpdate = true
	}

	return { applyMap, applyProbes, maps, setBounce }
}
