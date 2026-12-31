# Dead Air

A desktop first-person survival game in a disused train depot. Take a pump shotgun, restore power to two switch boxes and reach gate 07. The gate takes 22 seconds to open. Drones, robo dogs and armed humanoids try to stop you.

## Play locally

Use Node 24 and pnpm 10. Run `pnpm install --frozen-lockfile` and `pnpm dev`, then open [the game](http://127.0.0.1:5194/) in a desktop browser with WebGL 2 and floating-point color buffers. All assets are local. The game works independently of ComputeSDK.

| Action              | Controls                                                |
| ------------------- | ------------------------------------------------------- |
| Walk / sprint       | WASD / hold Shift                                       |
| Jump                | Space                                                   |
| Look                | Mouse or arrow keys                                     |
| Fire / aim          | Left click or J / hold right click                      |
| Reload              | R. Shooting interrupts the reload.                      |
| Restore power       | Stand near A or B and hold E                            |
| Collect four shells | Walk up to an orange case, or one dropped by a sentinel |
| Restore 35 health   | Walk up to a green medkit while hurt                    |
| Pause               | P or Esc                                                |
| Restart             | R while paused, or Restart run in the pause menu        |
| Sound / fullscreen  | M / F                                                   |
| Bodycam on / off    | B, or Camera in the menu                                |

A briefing explains the three objectives and the controls before each run. Nothing moves until you press Start run. During play, a checklist in the top left highlights the current objective.

The first time a nearby enemy comes into view, play freezes for 0.35 seconds before the camera zooms in and a small tactical card shows how to dodge and where to aim. The card waits for a clear view within 7.5 m for drones, 5.5 m for hounds and 10 m for sentinels. Press Space or click anywhere to dismiss it without jumping or firing. You can move, aim and shoot immediately. Enemies stay still for another 0.6 seconds. The browser remembers which introductions you dismissed. Reduced motion skips the camera movement.

A warning appears for four seconds when one more drone hit would end the run, and again when you are down to three shells, counting loaded and spare. After that, the health or ammo panel stays orange. While ammo is low, the remaining cases are marked at any range, and while health is low, so are the two medkits.

The first drone comes alone, then a pair, then two hounds. The first restored switch brings a sentinel, and mixed groups of up to three attack while the gate opens. Destroy a whole group to earn a shell for every enemy after the first. Use the countdown between waves to reload.

| Enemy    | Attack                                                       | How to beat it                                                                                                                |
| -------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Drone    | Dives at you                                                 | One hit. Change direction as it launches, or put a crate in its path.                                                         |
| Hound    | Runs you down, crouches, then jumps and bites                | One good shot. Sidestep its leap or jump over it. A damaged leg slows it down.                                                |
| Sentinel | Aims a red laser for about a second, then fires three rounds | Three body shots or one close headshot. Break the line of sight, or sidestep once the laser locks. A solid hit interrupts it. |

Aim to either side of the centre seam on a large wooden crate. One solid shotgun blast, three rifle rounds or a drone crash breaks that half and any pale shipping box resting on it. The other half stays solid. You and the robots can use the opening. The pale boxes also break from a single pellet. A drone shot down within a metre of a box breaks it too.

Wooden crates only hide you for a while. A hound leaps at the crate you are standing behind and breaks the half it hits. A sentinel fires a burst through it. Keep moving, or use a metal wagon. Metal wagons stay intact, and ammo cases and medkits remain pickups.

Leg hits slow ground robots and shorten a hound’s leap. A glancing leg hit strips a sentinel’s shin guard. Hit that leg again or land a concentrated close shot to sever it. Losing a leg or its head brings the sentinel down. Shoot off a hand or arm to force it to fire single rounds. Disable both grips and it drops.

The red laser shows where the rifle will hit. Cover, other machines and wreckage can stop a round. A drone goes down in one hit and bursts into scraps. Keep shooting the wreckage to tear joints loose and break detached parts into fragments. These shots use ammo without awarding extra kills.

A flashing eye and double chirp warn you that a drone is lining up a dive. It anticipates your movement, even at a sprint. Change direction when the eye flares and the pitch drops. Once launched, a drone flies straight.

On Normal, you have five shells loaded and seven spare. Three drone hits are fatal; a bite or a single rifle round does less damage. Best escape time is saved in this browser. If the browser declines mouse capture, turn using the arrow keys or move the mouse near either side of the window.

## Development

- `pnpm test` exercises the simulation and an extraction route with limited ammunition.
- `pnpm build` typechecks and creates a static site in `dist/`. It uses relative paths, so it works at the root of a site or in a subfolder.
- Each push to `main` tests, builds and publishes the game to [GitHub Pages](https://vladsez.github.io/drone-arcade/) through `.github/workflows/deploy.yml`.
- Each pull request from a branch in this repo gets a playable preview, with the link posted as a comment. It is removed when the pull request closes.
- `node scripts/bake.ts` regenerates the included `public/bounce.bin` and `public/ground.bin`. Run it if you change the sun, roof openings or cover. The bake approximates one diffuse bounce from sunlit patches to the walls, and estimates floor visibility using only permanent cover. The renderer uses dynamic shadow maps, a mirrored floor view, depth-based light shafts and an HDR intermediate buffer tone-mapped for SDR displays.

The title artwork was generated for this project. The playable scene, drone, robots and shotgun use original Three.js geometry. Sound effects play the WAV recordings in `sounds/`, named as in [`sounds/PROMPTS.md`](sounds/PROMPTS.md), with a different take each time where there are several. Enemies are heard from where they are, best on headphones: in front, behind or above, muffled behind crates, with the echo of the hall. `src/spatial.ts` does the positioning and `src/audio.ts` holds the sounds and their volumes. Most sounds without a recording are synthesized with Web Audio. An original industrial score in `sounds/combat-loop.mp3` plays continuously throughout each run, including breaks between waves. Textures are [CC0 Poly Haven materials](https://polyhaven.com/license) from the local asset library, including [weathered planks](https://polyhaven.com/a/weathered_planks), [green metal](https://polyhaven.com/a/green_metal_rust), [concrete layers](https://polyhaven.com/a/concrete_layers_02) and [damaged concrete](https://polyhaven.com/a/concrete_floor_damaged_01). Anton and IBM Plex Mono are bundled through Fontsource.

## Playground

With the dev server running, open the [playground](http://127.0.0.1:5194/scripts/playground.html) to try weapons, enemies and graphics in the real depot. It uses the game's own simulation, renderer and sounds. It is not part of the published game.

- **Weapon:** change the shotgun's pellets, spread, damage, fire rate, capacity and recoil while you shoot. The top left shows what the last shot did. Copy stats gives you the numbers to paste into the code.
- **Enemies:** spawn a drone, hound or sentinel ahead of you with 1, 2 and 3. Change their health, speed and damage, or freeze them as targets. They wait 10 seconds before they attack, which you can change. A drone always goes down in one hit.
- **Models:** stand a new model on the floor and turn it in the game's light.
- **Graphics:** change light, bloom, light shafts, grain and other effects. Hold C to compare with the game's current look.
- **World:** slow time down, fly, or show the areas that can be hit.

Add your own weapons and models to `scripts/experiments.ts`. With more than one weapon, Q switches between them. The page reloads when you save and keeps your position, placed models and changed settings until you close the tab. To put a weapon in the game, move its stats to `src/simulation.ts` and pass them to `startRun`. Its model and sound need wiring into `src/main.ts`. A new kind of enemy needs its behaviour in `src/ground.ts`. Test its model here first.

## Rendering study

With the dev server running, open the [fixed camera](http://127.0.0.1:5194/scripts/study.html), [close pass](http://127.0.0.1:5194/scripts/study.html?view=near), [iron sights](http://127.0.0.1:5194/scripts/study.html?view=aim) or [sunlit bay](http://127.0.0.1:5194/scripts/study.html?view=bay). These are staged poses drawn by the game renderer without the HUD. Add `&export` to a view URL to save a JPEG of the drawing buffer. The [timing view](http://127.0.0.1:5194/scripts/study.html?view=timing) reports a short moving-camera sample in the tab title. It uses a single drone and excludes the HUD and gameplay simulation.

The [medkit](http://127.0.0.1:5194/scripts/study.html?view=medkit) view circles a pickup: `d` is the distance, `turn` the direction in radians and `y` the eye height.

Add `&bodycam` to any view to see it through the bodycam.

Scripts can place the camera and draw single frames through `window.study` on this page.

Freeze the damage effects at any moment with [blast](http://127.0.0.1:5194/scripts/study.html?view=blast&t=0.3), [wound](http://127.0.0.1:5194/scripts/study.html?view=wound&t=0.6) or [death](http://127.0.0.1:5194/scripts/study.html?view=death&t=1.6). `t` is the time in seconds. Add `&stress` to the timing view to overlap close explosions.

Inspect a robot in any pose with the [robot study](http://127.0.0.1:5194/scripts/robots.html?kind=sentinel&state=aim&t=0.9&d=2). `kind` is `sentinel` or `hound`. `state` is any state listed in `src/ground.ts`, `d` is the distance in meters and `turn` is the heading in radians.

Detached armor, hinged limbs, hound sections and broken boards use Cannon at 120 Hz. They inherit motion from the hit and collide with each other, the rails and the depot. Debris leaves walking routes clear. Up to 72 physical pieces remain for 30 seconds. Small fragments clear after five seconds. Explosions add smoke, flame and sparks. Blood on the lens is a height field: the film shader derives its absorption, refraction and highlights from thickness. Camera shake is reduced when the system asks for reduced motion.

The bodycam look is on by default and remembered in the browser. It adds sway and a slight lens bend, and leaves the colours, exposure and sharpness alone. Extra sway only rolls and shifts the camera, so shots still land on the reticle. `src/lens.ts` holds the lens curve, which also places the on-screen markers. With reduced motion, the sway shrinks.

The dust in the air is lit by the sun's shadow map, so it shows up in the light shafts and fades in the shade. Specks near the camera are out of focus.

The sun casts into a shared 4096-pixel shadow map. A half-resolution pass integrates visible sunlight along each viewing ray. The weapon has its own projection and depth buffer to avoid intersecting nearby cover. It uses the same sun shadow and filtered reflection probe as the room. One static probe approximates glossy reflections throughout the hall. Floor puddles use a separate live reflection. The floor bake adds 384 cosine-weighted rays per texel for diffuse light from windows and walls. The geometry used for baking omits small fittings and moving objects.

The blued steel and damaged plaster textures were generated for this game. Additional CC0 material scans from Poly Haven include [steel plate](https://polyhaven.com/a/metal_plate_02), [painted sheet metal](https://polyhaven.com/a/rusty_metal_sheet), [leather](https://polyhaven.com/a/fabric_leather_01) and the [Industrial Sunset panorama](https://polyhaven.com/a/industrial_sunset).

## License

The code is available under the [MIT License](LICENSE). It does not cover the audio in `sounds/`, the title artwork or the textures in `public/`, which keep the terms of their sources.
