# Dead Air

A desktop first-person survival game in a disused train depot. Start with a pump shotgun, find rifles, restore power to two switch boxes and reach gate 07. The gate takes 22 seconds to open. Drones, robo dogs and armed humanoids try to stop you.

## Play locally

Use Node 24 and pnpm 10. Run `pnpm install --frozen-lockfile` and `pnpm dev`, then open [the game](http://127.0.0.1:5194/) in a desktop browser with WebGL 2 and floating-point color buffers. All assets are local. The game works independently of ComputeSDK.

| Action              | Controls                                                            |
| ------------------- | ------------------------------------------------------------------- |
| Walk / sprint       | WASD / hold Shift                                                   |
| Look                | Mouse or arrow keys                                                 |
| Fire / aim          | Left click or J / hold right click                                  |
| Take rifle          | Press E next to a marked rifle stand                                |
| Switch weapon       | 1 shotgun / 2 M4 / 3 AK-47 after pickup                             |
| Reload              | R. Shooting interrupts shotgun loading. Switching cancels a reload. |
| Restore power       | Stand near A or B and hold E                                        |
| Collect four shells | Walk up to an orange case, or one dropped by a sentinel             |
| Pause               | P or Esc                                                            |
| Restart             | R while paused, or Restart run in the pause menu                    |
| Sound / fullscreen  | M / F                                                               |

You start with only the shotgun. Restoring the first switch unlocks the M4 on the low crate to the right of the starting aisle. Restoring the second unlocks the AK-47, farther down on the left, in time to defend the gate. Press E to equip a rifle and keep it for the rest of the run. Hold left click or J for automatic fire. The M4 fires faster with less recoil. The AK-47 hits harder but takes longer to reload. Both deal less damage than the shotgun: a drone takes four M4 rounds or three from the AK-47, and only a shell can stagger a sentinel. Aim down the sights, stand still and fire in short bursts: holding the trigger spreads your shots and pulls the view upwards. From the hip, the crosshair ring shows how far rounds can stray. Reload before the magazine runs dry, because an empty rifle also needs its bolt worked. Each comes with 30 rounds loaded and 30 spare. Orange cases and wave bonuses replenish only the shotgun.

A briefing explains the three objectives and the controls before each run. Nothing moves until you press Start run. During play, a checklist in the top left highlights the current objective.

A warning appears for four seconds when one more drone hit would end the run, and again when the weapon in hand is down to three shells or eight rifle rounds, counting loaded and spare. After that, the health or ammo panel stays orange. While shells are low, the remaining cases are marked at any range.

The first drone comes alone, then a pair, then two hounds. The first restored switch brings a sentinel, and mixed groups of up to three attack while the gate opens. Destroy a whole group to earn a shell for every enemy after the first. Use the countdown between waves to reload.

| Enemy    | Attack                                                       | How to beat it                                                                                                                                  |
| -------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Drone    | Dives at you                                                 | One hit. Change direction as it launches, or put a crate in its path.                                                                           |
| Hound    | Runs around cover, crouches, then jumps and bites            | One good shot. Sidestep the jump.                                                                                                               |
| Sentinel | Aims a red laser for about a second, then fires three rounds | With the shotgun, three body shots or one close headshot. Break the line of sight, or sidestep once the laser locks. A solid hit interrupts it. |

A flashing eye and double chirp warn you that a drone is lining up a dive. It anticipates your movement, even at a sprint. Change direction when the eye flares and the pitch drops. Once launched, a drone flies straight.

On Normal, you have five shells loaded and seven spare. Three drone hits are fatal; a bite or a single rifle round does less damage. Best escape time is saved in this browser. If the browser declines mouse capture, turn using the arrow keys or move the mouse near either side of the window.

## Development

- `pnpm test` exercises the simulation and an extraction route with limited ammunition.
- `pnpm build` typechecks and creates a static site in `dist/`. Serve it at the root of an HTTP origin.
- `node scripts/bake.ts` regenerates the included `public/bounce.bin` and `public/ground.bin`. Run it if you change the sun, roof openings or cover. The bake approximates one diffuse bounce from sunlit patches to the walls, and estimates floor visibility using the major cover volumes. The renderer uses dynamic shadow maps, a mirrored floor view, depth-based light shafts and an HDR intermediate buffer tone-mapped for SDR displays.

The title artwork was generated for this project. The playable scene, drone, robots, shotgun and rifles use original Three.js geometry. The two rifle shots and magazine sounds were generated with Sound, then trimmed and faded for gameplay. Sound effects play the WAV recordings in `sounds/`, named as in [`sounds/PROMPTS.md`](sounds/PROMPTS.md), with a different take each time where there are several. Most sounds without a recording are synthesized with Web Audio. An original industrial score in `sounds/combat-loop.mp3` plays continuously throughout each run, including breaks between waves. The rifles' walnut texture was generated for this project, and `node scripts/gunmetal.ts` bakes their metal finish (it needs ffmpeg). Other textures are [CC0 Poly Haven materials](https://polyhaven.com/license) from the local asset library, including [weathered planks](https://polyhaven.com/a/weathered_planks), [green metal](https://polyhaven.com/a/green_metal_rust), [concrete layers](https://polyhaven.com/a/concrete_layers_02) and [damaged concrete](https://polyhaven.com/a/concrete_floor_damaged_01). Anton and IBM Plex Mono are bundled through Fontsource.

## Rendering study

With the dev server running, open the [fixed camera](http://127.0.0.1:5194/scripts/study.html), [close pass](http://127.0.0.1:5194/scripts/study.html?view=near), [iron sights](http://127.0.0.1:5194/scripts/study.html?view=aim) or [sunlit bay](http://127.0.0.1:5194/scripts/study.html?view=bay). Add `&weapon=m4` or `&weapon=ak47` to a view URL to inspect a rifle, and `&reload=0.6` to freeze its reload that many seconds in. Add `&empty` for the longer reload. These are staged poses drawn by the game renderer without the HUD. Add `&export` to a view URL to save a JPEG of the drawing buffer. The [timing view](http://127.0.0.1:5194/scripts/study.html?view=timing) reports a short moving-camera sample in the tab title. It uses a single drone and excludes the HUD and gameplay simulation.

Freeze the damage effects at any moment with [blast](http://127.0.0.1:5194/scripts/study.html?view=blast&t=0.3), [wound](http://127.0.0.1:5194/scripts/study.html?view=wound&t=0.6) or [death](http://127.0.0.1:5194/scripts/study.html?view=death&t=1.6). `t` is the time in seconds. Add `&stress` to the timing view to overlap close explosions.

Inspect a robot in any pose with the [robot study](http://127.0.0.1:5194/scripts/robots.html?kind=sentinel&state=aim&t=0.9&d=2). `kind` is `sentinel` or `hound`. `state` is any state listed in `src/ground.ts`, `d` is the distance in meters and `turn` is the heading in radians.

Explosions combine noise-eroded smoke, cooling flame, streaked sparks and wreckage that collides with cover. Blood on the lens is a height field: the film shader derives its absorption, refraction and highlights from thickness. Camera shake is reduced when the system asks for reduced motion.

The sun casts into a shared 4096-pixel shadow map. A half-resolution pass integrates visible sunlight along each viewing ray. The weapon has its own projection and depth buffer to avoid intersecting nearby cover. It uses the same sun shadow and filtered reflection probe as the room. One static probe approximates glossy reflections throughout the hall. Floor puddles use a separate live reflection. The floor bake adds 384 cosine-weighted rays per texel for diffuse light from windows and walls. The geometry used for baking omits small fittings and moving objects.

The blued steel and damaged plaster textures were generated for this game. Additional CC0 material scans from Poly Haven include [steel plate](https://polyhaven.com/a/metal_plate_02), [painted sheet metal](https://polyhaven.com/a/rusty_metal_sheet), [leather](https://polyhaven.com/a/fabric_leather_01) and the [Industrial Sunset panorama](https://polyhaven.com/a/industrial_sunset).

## License

The code is available under the [MIT License](LICENSE). It does not cover the audio in `sounds/`, the title artwork or the textures in `public/`, which keep the terms of their sources.
