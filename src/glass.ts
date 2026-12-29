import * as T from 'three'

/** Pattern the glass in world space so the panes align with the steel frames. */
export function dirtyGlass(
	grime: T.Texture,
	skyline: T.Texture,
	ceiling: boolean,
) {
	return new T.ShaderMaterial({
		side: T.DoubleSide,
		uniforms: {
			grime: { value: grime },
			skyline: { value: skyline },
			ceiling: { value: ceiling },
		},
		vertexShader: `
			varying vec3 world;
			void main(){
				world=(modelMatrix*vec4(position,1.)).xyz;
				gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
			}`,
		fragmentShader: `
			uniform sampler2D grime,skyline;
			uniform bool ceiling;
			varying vec3 world;
			float hash(vec2 p){
				vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));
				q+=dot(q,q.yzx+33.33);
				return fract((q.x+q.y)*q.z);
			}
			void main(){
				float along=abs(world.x)>11.8?world.z:world.x;
				float bay=floor(along/6.);
				vec2 panel=vec2((mod(along,6.)-3.)/.95+bay*6.,(world.y-4.)/1.25);
				if(ceiling) panel=world.xz/vec2(1.,1.5);
				vec2 cell=floor(panel);
				vec2 st=fract(panel);
				float seed=hash(cell);
				vec3 dirt=texture2D(grime,panel*vec2(.165,.23)).rgb;
				float streaks=texture2D(grime,panel*vec2(1.7,.095)).r;
				vec2 edge=min(st,1.-st);
				float clear=smoothstep(.01,.17,min(edge.x,edge.y)+dirt.g*.065);
				vec2 center=.5+vec2(hash(cell+17.),hash(cell-53.))*.65-.325;
				vec2 radial=st-center;
				float angle=atan(radial.y,radial.x);
				float sector=floor(angle*1.91);
				float shard=hash(cell+sector);
				float tip=hash(cell+sector+1.);
				float jagged=mix(shard,tip,fract(angle*1.91));
				float rim=length(radial)-.025-jagged*.47-.064*shard-.061*dirt.g;
				bool broken=seed>.865 || (seed>.697 && rim<0.);
				vec3 dir=normalize(world-cameraPosition);
				vec2 uv=vec2(fract(atan(dir.z,dir.x)*.15915+.713),.49+asin(dir.y)*.31831);
				vec3 sky=min(texture2D(skyline,uv).rgb,vec3(19.));
				float clearSky=ceiling?1.45:world.x>11.8?2.45:.66;
				float transmittance=clamp(.24+1.6*(dirt.g-.45)+.28*streaks,.07,.87)*(.22+.78*clear);
				if(seed<.14) transmittance*=.075;
				float fracture=seed>.697 && seed<.865 && abs(rim)<.008?1.:0.;
				vec3 color=sky*clearSky*(broken?1.68:transmittance*(.4+seed*.8))+fracture*vec3(2.);
				vec3 air=vec3(.042,.056,.067);
				gl_FragColor=vec4(mix(color,air,1.-exp(-.00065*dot(world-cameraPosition,world-cameraPosition))),1.);
			}`,
	})
}
