# Sound for 3D worlds

Contents: plan · getting recordings · placing sounds · room echo · mix · checks · having ChatGPT listen · mistakes

## Plan the sounds before the code

List every event as one row: name, where it comes from, dry or with echo, length, number of takes, loop or not, and what the player should learn from it. Sounds that carry information (an enemy aiming, a dive, a door) must win over decoration. Let the player hear a place before seeing it, such as machinery or running water around a corner.

## Getting recordings

**The user makes the sounds in ChatGPT; you write the prompts.** Don't generate sounds through paid tools or APIs unless asked to. Follow the project's existing sound list and names, then hand over a list that can be worked through without thinking:

- One copyable code block per sound, holding only the prompt, so nothing needs editing before it's pasted.
- Above each block: the file name to save it as, the length, the number of takes, and **loop** if it is one.
- Say once where to save the files, and which sounds matter most, so that the user can stop early.
- Start with three to five sounds. Check those before writing prompts for the rest, because the first takes show what the wording gets wrong.
- Save the prompts in the project too (such as `sounds/PROMPTS.md`), so that a sound can be made again.

Example:

> **`step-metal-1.wav` to `step-metal-4.wav`** · 0.4 s · 4 takes
>
> ```text
> Generate a sound effect: one heavy steel robot foot landing on concrete. Single dull clank with a short servo click. Very close microphone, dry, mono, no echo. Starts immediately. No music, no voice, no second step. 0.4 seconds.
> ```

Write each prompt like this:

- **Say what it is physically**: object, material, action, speed. "Pump-action shotgun racked once, two heavy steel clacks about 0.2 s apart."
- **Say how it's recorded**: "very close microphone, dry, mono, no echo". The game adds the room; an echo in the recording can't be removed.
- **Say what must be absent**: no music, no voices, no slow fade in, no second hit.
- **Give the length**, and for loops "constant volume and distance, seamless".
- **3 or 4 takes** of anything heard often. Pick, don't average.
- Two sounds in one recording? Ask for a second of silence between them, so they can be split.
- Change one thing per retry. Too quiet: "loud, clear, close-up, microphone right beside it".

When the user says the files are saved, run `check-sounds.mjs <folder> --pictures spectrograms` and look at the pictures. A hit should start at the left edge, and a hum should be level lines. Trim, crossfade or convert files yourself. For a take that must be made again, give the corrected prompt, ready to paste, with one line on what was wrong.

## Placing sounds

Copy `assets/spatial-audio.ts` into the game. Create it after the first click, since browsers block sound before that.

```ts
const sound = makeAudio(new AudioContext())
sound.setRoom({ size: [24, 10, 36], absorption: 0.08, open: 0.15 })
sound.add('step', buffer) // repeat for each take
// every frame
sound.listen(camera.position, forward, up)
sound.loop('motor', { id: 'drone-1', at: drone.position, volume: 0.3, rate: 0.9 + thrust * 0.2 })
// on events
const occlusion = occlusionBetween(camera.position, enemy.position, clear)
sound.play('step', { at: enemy.position, occlusion, reach: 1, rolloff: 0.2, volume: 0.5 })
```

- **HRTF** gives front, back and height over headphones. It costs more than stereo panning, so voices are limited, and quiet ones give way first. Raise `priority` for warnings.
- **Player's own sounds and the interface have no position.** A gun 40 cm from the ear through an HRTF swings around as the head moves.
- **`rolloff` 1 is physical** and makes a threat at 15 m almost silent. For gameplay, 0.1 to 0.3 keeps enemies audible across a hall, while the echo still tells distance.
- **Occlusion** uses four rays, so sound opens up gradually around a corner. Update it for loops about ten times a second, not every frame. Never mute an enemy fully because of cover, or hits will feel unfair.
- **One loop per object**, each with its own `id`, with pitch and volume driven by thrust or speed. Call `stopLoop` when the object dies.
- **Water:** record above and below separately and crossfade over about 8 cm of ear height. Low-pass the room while submerged.
- **Steps** follow the distance really moved, as does head bob.

## Room echo

`setRoom` builds the echo from size, absorption and openings, and `reverbTime` tells you how long it lasts. Real values: living room 0.5 s, workshop 1–2 s, tiled pool hall 3–6 s. Beyond about 2.5 s, an action game turns to mud; raise `open` or lower `wet`.

- Recordings that already contain a room (gunshots, explosions) need `wet: 0` or close to it. Two rooms on top of each other sound like a cave.
- Call `setRoom` when crossing into another space. The old echo rings out while the new one fades in.

## Mix

Start from these levels, relative to the loudest event, then adjust by ear:

| | Level |
| --- | --- |
| Explosion, own gun | 0 dB |
| Attack warnings | −4 to −8 dB |
| Enemy movement | −10 to −14 dB |
| Music | −14 to −18 dB, dipped another 4 to 6 dB by big hits (`dip`) |
| Own footsteps | −18 to −22 dB |
| Room tone | −26 to −32 dB |

- Footsteps are the usual offender, because they never stop and mask machinery and warnings. Lower them first.
- Bass-only sounds vanish on laptop speakers. Add overtones with gentle overdrive.
- With HRTF, left and right differ less in level than with stereo panning, often 3 to 6 dB rather than 10, because timing and tone carry the direction. That's correct on headphones and subtler on speakers.
- Leave silence. One second of near quiet makes the next event land.
- When replacing an existing mix, **measure the old one first** and match it. Someone tuned it by ear, and you can't.

## Checks

1. `check-sounds.mjs` for the files.
2. `test-audio.mjs [path/to/your/copy]` for the engine: ears, distance, cover, echo length, ceiling and voice limit. It renders offline, so it needs no speakers.
3. `compare-mix.mjs <origin> <events.mjs>` when changing a mix that already exists. It plays the same events through the old and the new audio module and lists level, side and peak for each. Keep the old module beside the new one while you work (`git show HEAD:src/audio.ts > src/audio-old.ts`), and delete it afterwards.
   - A shift that is the same for every event is overall loudness: correct it once, at the master.
   - An outlier is a sound the old compressor was squashing, or a different take. Correct that sound alone.
4. ChatGPT listens to the result; see below.
5. A person with headphones: Can you point at the enemy with your eyes shut? Does anything mask a warning? Does anything click or repeat? Say that this hasn't been done until it has.

## Having ChatGPT listen

Coding agents usually can't hear, and GPT-6.3 Astra in ChatGPT can. Give the user a prompt to paste and the clips to attach:

1. Render the clips: `node compare-mix.mjs <origin> events.mjs --save mix` writes every event as "<name> before.wav" and "<name> after.wav". For new recordings, use the files themselves.
2. Copy up to eight of them into one folder as `clip-1.wav`, `clip-2.wav` and so on. Neutral names matter, because a model that reads "step after" tends to hear what the name says. Keep the key to yourself until the answer is back.
3. Give the folder and a prompt such as:

   ```text
   Listen to the attached clips. 1 and 2 are the same moment in a game mixed two ways, then 3 and 4, and so on. The place is a large disused train hall. For each pair, say which sounds more natural there or "no real difference", the main audible difference, and any fault with its clip number. Say when you are unsure. Don't use scripts or measurements.
   ```

4. Ask for a second round with the order swapped, in a new chat. Act only on verdicts that stay the same; the reasons vary more than the verdicts.

In a blind test on a real game, it named sources, counted events, and told dry from echoing reliably. Its limits:

- **It couldn't tell left from right.** `test-audio.mjs` measures direction, and a person with headphones confirms it.
- It once called a clean beep "cut short". Check reported faults with `check-sounds.mjs`.
- Two different recordings of one sound look like a mixing fault. Compare the same take.

`listen.mjs` does the same without pasting, through the user's Codex login. Use it only when the user asks for that: it uploads the clips to OpenAI and uses their plan. If it answers "NO AUDIO", that copy of Codex drops audio (0.172 did; 0.180 alpha in the ChatGPT app for Mac works, and is picked by itself).

## Mistakes seen in practice

- The browser's `DynamicsCompressorNode` is not a limiter. It adds make-up gain and lets the first milliseconds through: 24 loud sounds at once peaked at 2.3 times full scale. The kit adds a soft ceiling after it.
- Changing a gain or a position without `setTargetAtTime` clicks.
- Converting distance and pan arguments to positions: pass the sound's real height too. Feet at floor level are hidden by every low crate.
- Giving the echo to every sound. Sort recordings into dry and already echoing first; the prompts usually say which is which.
- Judging peaks after mixing down to mono invents clipping that isn't in the file.
- Fetching the same file on every play. Decode once.
