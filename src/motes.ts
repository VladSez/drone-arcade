import * as T from 'three'

const VERTEX = `
	attribute float seed;
	uniform highp sampler2DShadow shadowDepth;
	uniform mat4 lightMatrix;
	uniform vec3 sunDirection;
	uniform float time,height;
	varying float strength;
	void main(){
		// Each speck wanders on its own slow path.
		vec3 p=position;
		vec3 phase=seed*vec3(41.,67.,89.);
		p+=vec3(.34,.22,.3)*sin(time*(.13+.17*fract(seed*vec3(7.,13.,19.)))+phase);
		p.y+=.05*sin(time*.9+phase.x);
		vec4 view=viewMatrix*vec4(p,1.);
		gl_Position=projectionMatrix*view;
		float dist=max(.05,-view.z);
		float size=mix(.005,.013,fract(seed*31.)*fract(seed*31.));
		float pixels=size*height*.5*projectionMatrix[1][1]/dist;
		// Close specks are out of focus. Never draw one smaller than a soft dot,
		// and dim it as it spreads, so distant specks fade instead of flickering.
		float spread=max(pixels+height*.0022/dist,2.6);
		gl_PointSize=spread;
		strength=min(1.3,pixels*pixels/(spread*spread)*15.);
		strength*=smoothstep(.25,.9,dist);
		// Sunlight picks out the dust, most of all when looking towards the sun.
		float lit=texture(shadowDepth,(lightMatrix*vec4(p,1.)).xyz);
		float facing=max(0.,dot(normalize(p-cameraPosition),sunDirection));
		strength*=.1+lit*(.75+1.6*facing*facing*facing);
	}`

const FRAGMENT = `
	varying float strength;
	void main(){
		vec2 d=gl_PointCoord*2.-1.;
		float edge=max(0.,1.-dot(d,d));
		gl_FragColor=vec4(vec3(1.,.86,.64)*strength*edge*edge,1.);
	}`

/** Dust hanging in the hall, lit by the same sun and shadows as the light shafts. */
export function makeMotes(sun: T.DirectionalLight) {
	T.MathUtils.seededRandom(727)
	const random = () => T.MathUtils.seededRandom()
	const points = Array.from(
		{ length: 2700 },
		() => new T.Vector3(random() * 24 - 12, random() * 10, random() * 36 - 18),
	)
	const geometry = new T.BufferGeometry().setFromPoints(points)
	const seeds = Float32Array.from(points, random)
	geometry.setAttribute('seed', new T.BufferAttribute(seeds, 1))
	const shadowDepth: T.IUniform<T.DepthTexture | null> = { value: null }
	const uniforms = {
		shadowDepth,
		lightMatrix: { value: sun.shadow.matrix },
		sunDirection: { value: sun.position.clone().normalize() },
		time: { value: 0 },
		height: { value: 1 },
	}
	const material = new T.ShaderMaterial({
		vertexShader: VERTEX,
		fragmentShader: FRAGMENT,
		uniforms,
		blending: T.AdditiveBlending,
		transparent: true,
		depthWrite: false,
	})
	const motes = new T.Points(geometry, material)
	motes.frustumCulled = false
	const size = new T.Vector2()
	motes.onBeforeRender = (renderer) => {
		// The floor reflection draws the same dust at its own resolution.
		const target = renderer.getRenderTarget()
		uniforms.height.value =
			target?.height ?? renderer.getDrawingBufferSize(size).y
		shadowDepth.value = sun.shadow.map?.depthTexture ?? null
		material.uniformsNeedUpdate = true
	}
	return { motes, time: uniforms.time }
}
