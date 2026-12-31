import * as T from 'three'
import { BARREL } from './lens.ts'

const VERTEX = `
	varying vec2 coord;
	void main(){coord=uv; gl_Position=vec4(position.xy,0.,1.);}
`

// A half-resolution light volume. The shadow map already contains the depot,
// the shutter and the moving drones, so all of them interrupt the same beams.
const SCATTER = `
	varying vec2 coord;
	uniform mat4 world,inverseProjection,lightMatrix;
	uniform sampler2D depthMap;
	uniform highp sampler2DShadow shadowDepth;
	uniform vec3 sunDirection;
	void main(){
		float depth=texture2D(depthMap,coord).r;
		vec4 view=inverseProjection*vec4(coord*2.-1.,depth*2.-1.,1.);
		vec3 ray=mat3(world)*(view.xyz/view.w);
		float dist=min(length(ray),43.);
		vec3 origin=(lightMatrix*world[3]).xyz;
		vec3 stepRay=mat3(lightMatrix)*ray/40.;
		float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
		vec3 p=origin+jitter*stepRay;
		float lit=0.;
		for(int i=0;i<40;i++){
			// Sample the solar disc so a grazing truss casts a soft penumbra.
			float phase=(float(i)+jitter)*2.39996;
			vec2 radius=vec2(cos(phase),sin(phase))*.0021;
			lit+=texture(shadowDepth,p+vec3(radius,0.));
			p+=stepRay;
		}
		float facing=max(0.,dot(normalize(ray),sunDirection));
		vec3 sun=vec3(1.,.762,.48)*(.0031+.037*pow(facing,4.));
		gl_FragColor=vec4(sun*lit*dist/40.,dist);
	}`

// Estimate small-scale occlusion using neighbouring positions reconstructed
// from linear view depth. Handle the foreground and depot in their own units.
const FINISH = `
	varying vec2 coord;
	uniform sampler2D frame,depthMap,weapon,weaponDepth,shafts;
	uniform vec2 pixel;
	uniform mat4 inverseProjection,inverseSight;
	uniform float shaftLight,contactShade;
	float noise(vec2 p){return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))));}
	vec3 unproject(sampler2D depth,mat4 proj,vec2 uv){
		vec4 pos=proj*vec4(uv*2.-1.,texture2D(depth,uv).r*2.-1.,1.);
		return pos.xyz/pos.w;
	}
	float occlusion(sampler2D depth,mat4 proj,vec3 p,float radius){
		vec3 dx=unproject(depth,proj,coord+vec2(pixel.x,0.))-p;
		vec3 dy=unproject(depth,proj,coord+vec2(0.,pixel.y))-p;
		vec3 normal=normalize(cross(dx,dy));
		float scale=min(.086,radius/(-p.z*proj[1][1]*2.));
		float a=noise(gl_FragCoord.xy)*6.283;
		vec2 offset=vec2(cos(a),sin(a));
		float sum=0.;
		for(int i=0;i<12;i++){
			float reach=(float(i)+1.)/12.;
			vec2 delta=offset*reach*scale*vec2(pixel.x/pixel.y,1.);
			vec3 diff=unproject(depth,proj,coord+delta)-p;
			float len=max(length(diff),.00001);
			sum+=max(0.,dot(normal,diff)/len-.11)*(1.-smoothstep(.0,radius,len));
			offset=mat2(-.737,.675,-.675,-.737)*offset;
		}
		return max(.29,1.-sum*contactShade);
	}
	void main(){
		vec4 foreground=texture2D(weapon,coord);
		vec3 color;
		if(foreground.a==1.){
			vec3 p=unproject(weaponDepth,inverseSight,coord);
			color=foreground.rgb*occlusion(weaponDepth,inverseSight,p,.058);
		}else{
			vec3 p=unproject(depthMap,inverseProjection,coord);
			color=texture2D(frame,coord).rgb*occlusion(depthMap,inverseProjection,p,.85);
			vec3 air=vec3(0.);
			float total=.0;
			for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
				vec4 s=texture2D(shafts,coord+vec2(float(i),float(j))*pixel*2.);
				float w=1./(.4+abs(length(p)-s.a));
				air+=s.rgb*w;
				total+=w;
			}
			color+=shaftLight*air/total;
			// The resolved foreground already includes sample coverage.
			color=foreground.rgb+color*(1.-foreground.a);
		}
		gl_FragColor=vec4(color,1.);
	}`

const FILM = `
	varying vec2 coord;
	uniform sampler2D image,blood;
	uniform vec2 pixel;
	uniform vec4 wound;
	uniform float mirror,bodycam,bloom,saturation,vignette,grainAmount;
	float luma(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
	vec3 lens(vec2 uv,float level){
		return max(textureLod(image,uv,level).rgb-vec3(.47),vec3(0.));
	}
	float wet(vec2 uv){
		vec2 b=texture2D(blood,uv).rg;
		float arrived=smoothstep(b.g,b.g+.14,wound.x+.14);
		return max(0.,b.r*arrived-(1.-wound.y)*1.2);
	}
	void main(){
		// Fit the splatter over any window shape without stretching its drops.
		float shape=pixel.y/pixel.x/1.7778;
		vec2 fit=shape>1.?vec2(1.,1./shape):vec2(shape,1.);
		vec2 spot=(coord-.5)*fit+.5;
		spot.x=mix(spot.x,1.-spot.x,mirror);
		float film=0.;
		vec2 slope=vec2(0.);
		if(wound.y>0.){
			vec2 d=vec2(1.5/1024.,1.5/576.);
			film=wet(spot);
			slope=vec2(wet(spot+vec2(d.x,0.))-wet(spot-vec2(d.x,0.)),wet(spot+vec2(0.,d.y))-wet(spot-vec2(0.,d.y)));
			slope.x*=1.-2.*mirror;
		}
		// Bend the picture slightly, like a small wide lens. The centre stays put, so
		// the sights still point where the shot goes, and the corners stay filled.
		float aspect=pixel.y/pixel.x;
		vec2 corner=vec2(aspect,1.)/max(aspect,1.);
		vec2 arm=(coord*2.-1.)*corner;
		float squeeze=(1.+BARREL*dot(arm,arm))/(1.+BARREL*dot(corner,corner));
		vec2 seen=(coord-.5)*mix(1.,squeeze,bodycam)+.5;
		vec2 at=seen-slope*vec2(pixel.x/pixel.y,1.)*.035;
		vec3 c=texture2D(image,at).rgb;
		// Blend across edges with a high contrast gradient at sub-pixel scale.
		vec3 n=texture2D(image,at+vec2(0.,pixel.y)).rgb;
		vec3 s=texture2D(image,at-vec2(0.,pixel.y)).rgb;
		vec3 e=texture2D(image,at+vec2(pixel.x,0.)).rgb;
		vec3 w=texture2D(image,at-vec2(pixel.x,0.)).rgb;
		vec2 axis=vec2(luma(n-s),luma(w-e));
		float strength=smoothstep(.04,.44,length(axis));
		vec2 shift=pixel*.58*axis/max(length(axis),.0001);
		c=mix(c,.5*(texture2D(image,at-shift).rgb+texture2D(image,at+shift).rgb),strength*.71);
		c+=bloom*(.063*lens(seen,2.)+.07*lens(seen,3.65)+.084*lens(seen,5.1)+.12*lens(seen,6.7));
		float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
		c=mix(vec3(luma(c)),c,saturation);
		c*=mix(vec3(.86,1.015,1.11),vec3(1.055,1.,.93),smoothstep(.035,.55,luma(c)));
		c*=1.-vignette*dot(coord-.5,coord-.5);
		float rim=smoothstep(.2,.78,length((coord-.5)*vec2(1.08,1.16)));
		float red=clamp(rim*(wound.z*1.25+wound.w*.8)+wound.z*wound.z*.42,0.,.94);
		c=mix(c,vec3(luma(c)*1.15+.035,luma(c)*.035,luma(c)*.022),red);
		if(film>0.){
			// Blood absorbs green and blue first: thin smears stay red, deep drops turn black.
			vec3 room=textureLod(image,coord,6.).rgb;
			float light=.1+.6*luma(room);
			float cover=smoothstep(.03,.2,film);
			vec3 through=c*exp(-film*vec3(2.1,13.,15.));
			vec3 body=vec3(.27,.005,.004)*light*(1.-exp(-film*4.));
			vec3 normal=normalize(vec3(-slope*2.4,1.));
			float shine=pow(max(0.,dot(normal,normalize(vec3(-.45,.62,.64)))),42.);
			float fresnel=pow(1.-normal.z,2.)*.16;
			c=mix(c,through+body+(room+.12)*(shine*.5+fresnel),cover);
		}
		gl_FragColor=vec4(max(c,vec3(0.)),1.);
		#include <tonemapping_fragment>
		#include <colorspace_fragment>
		gl_FragColor.rgb+=(grain-.5)*grainAmount;
	}`

function hdrTarget() {
	return new T.WebGLRenderTarget(1, 1, {
		type: T.HalfFloatType,
		depthTexture: new T.DepthTexture(1, 1),
	})
}

export function makeOptics(
	renderer: T.WebGLRenderer,
	camera: T.PerspectiveCamera,
	sight: T.PerspectiveCamera,
	sun: T.DirectionalLight,
	gore: Record<string, T.IUniform>,
) {
	const target = hdrTarget()
	const gun = hdrTarget()
	const gl = renderer.getContext()
	const canSmoothGun =
		gl instanceof WebGL2RenderingContext &&
		gl
			.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)
			.includes(4)
	const volume = new T.WebGLRenderTarget(1, 1, {
		type: T.HalfFloatType,
		depthBuffer: false,
	})
	const combined = new T.WebGLRenderTarget(1, 1, {
		type: T.HalfFloatType,
		depthBuffer: false,
		generateMipmaps: true,
		minFilter: T.LinearMipmapLinearFilter,
	})
	const pixel = new T.Vector2()
	const scene = new T.Scene()
	const shadowDepth: T.IUniform<T.DepthTexture | null> = { value: null }
	/** The grade, as numbers the playground can change while the game runs. */
	const look = {
		bloom: { value: 1 },
		shaftLight: { value: 1 },
		contactShade: { value: 0.195 },
		saturation: { value: 0.89 },
		vignette: { value: 0.91 },
		grainAmount: { value: 0.026 },
	}
	const uniforms = {
		frame: { value: target.texture },
		depthMap: { value: target.depthTexture },
		weapon: { value: gun.texture },
		weaponDepth: { value: gun.depthTexture },
		shafts: { value: volume.texture },
		image: { value: combined.texture },
		world: { value: camera.matrixWorld },
		inverseProjection: { value: camera.projectionMatrixInverse },
		inverseSight: { value: sight.projectionMatrixInverse },
		pixel: { value: pixel },
		lightMatrix: { value: sun.shadow.matrix },
		sunDirection: { value: sun.position.clone().normalize() },
		shadowDepth,
		bodycam: { value: 0 },
		...look,
		...gore,
	}
	function pass(fragmentShader: string) {
		return new T.ShaderMaterial({
			vertexShader: VERTEX,
			fragmentShader,
			uniforms,
			defines: { BARREL },
			depthTest: false,
			depthWrite: false,
		})
	}
	const scatter = pass(SCATTER)
	const finish = pass(FINISH)
	const film = pass(FILM)
	const quad = new T.Mesh(new T.PlaneGeometry(2, 2), scatter)
	quad.frustumCulled = false
	scene.add(quad)
	function resize(width: number, height: number) {
		target.setSize(width, height)
		// Smooth subpixel thread and metal edges without a full-resolution
		// multisample buffer on high-density displays.
		gun.samples = canSmoothGun && width * height <= 2_100_000 ? 4 : 0
		gun.setSize(width, height)
		volume.setSize(Math.ceil(width / 2), Math.ceil(height / 2))
		combined.setSize(width, height)
		pixel.set(1 / width, 1 / height)
	}
	function present() {
		shadowDepth.value = sun.shadow.map?.depthTexture ?? null
		quad.material = scatter
		renderer.setRenderTarget(volume)
		renderer.render(scene, camera)
		quad.material = finish
		renderer.setRenderTarget(combined)
		renderer.render(scene, camera)
		quad.material = film
		renderer.setRenderTarget(null)
		renderer.render(scene, camera)
	}
	return { target, gun, resize, present, uniforms, look }
}
