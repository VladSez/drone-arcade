# Sound prompts for Dead Air

Use a text-to-sound-effects generator, not a chat, speech or music model.

- Paste one prompt at a time. Set the length in the tool as well as leaving it in the prompt.
- Make 3 or 4 takes and keep the best. Where it says "3 variants", keep three different takes and name them `-1`, `-2`, `-3`.
- If the tool's shortest length is 0.5 s, use that for the shorter sounds. The extra can be trimmed off later.
- Turn on the loop option for sounds marked **loop**.
- If a take ignores the prompt, raise the prompt influence setting.
- Export WAV if you can, otherwise the highest quality MP3. Save the files in this `sounds/` folder under the names given.
- Reject takes with music, voices, a slow fade in, or silence before the hit.

## Player rifles

The game plays one short WAV per shot, with small pitch variations. The reload cues play softly as the old magazine comes free, then in full as the new one seats. Working the bolt of an empty rifle uses `shotgun-pump`. The following descriptions summarize the Sound recordings used for these edits.

| File              | Sound                                                              |
| ----------------- | ------------------------------------------------------------------ |
| `m4-shot.wav`     | Sharp carbine crack, metallic cycling click and a short depot echo |
| `ak47-shot.wav`   | Heavier rifle bark with metallic clatter and a fast decay          |
| `m4-reload.wav`   | Light polymer magazine clicks into place, close and dry            |
| `ak47-reload.wav` | Steel magazine locks into place with a heavy double clack          |

## Do these first

### `shotgun-shot` · 3 s · 3 variants

```text
Real 12-gauge shotgun fired once indoors, loud booming gunshot with long natural reverb tail in a large empty warehouse, field recording
```

### `shotgun-pump` · 0.5 s · 3 variants

```text
Pump-action shotgun being racked once, fast and hard. Two distinct heavy steel clacks, back then forward, about 0.2 seconds apart, with metal sliding on metal. Very close microphone, dry, no echo. Starts immediately. No gunshot, no music. 0.5 seconds.
```

### `explosion-near` · 3 s · 3 variants

```text
Small quadcopter drone packed with explosives detonating five meters away inside a concrete warehouse. Instant violent crack, deep pressure thump, short roaring fireball, then metal and plastic fragments clattering on a concrete floor, with a dark indoor echo. Realistic battlefield recording, not cinematic. Starts immediately, no music, no voices. 3 seconds.
```

### `explosion-far` · 3 s · 2 variants

```text
Small explosive charge detonating at the far end of a large concrete warehouse, 25 meters away. Muffled heavy boom, soft low-end rumble, long dark indoor echo, faint debris falling. No sharp crack. Realistic field recording, starts immediately, no music, no voices. 3 seconds.
```

### `rifle-shot` · 0.8 s · 3 variants

```text
Single military rifle shot fired toward the listener from ten meters away inside a concrete warehouse. Dry supersonic snap, hard mechanical bark, short slapback echo. Harsh, tight and thin compared with a shotgun. Realistic recording, starts immediately. One shot only, no burst, no music. 0.8 seconds.
```

## Drones

### `drone-loop` · 6 s · **loop**

```text
Seamless loop of an FPV racing quadcopter hovering close by. Aggressive high-pitched electric motor whine, propellers chopping air, slight unsteady pitch wobble from constant corrections. Constant volume and distance, no fly-by. Dry recording, no music, no wind, no voices. 6 seconds.
```

### `drone-warning` · 0.6 s

```text
FPV drone about to attack: electric motors suddenly spool up from a hover to a tense, rising high-pitched whine in half a second. Close, dry, threatening, purely mechanical. No beeps, no explosion, no music. 0.6 seconds.
```

### `drone-dive` · 1 s · 2 variants

```text
FPV racing drone at full throttle diving straight at the listener. Screaming electric motors and tearing propeller noise getting rapidly louder and closer, cutting off abruptly at the loudest point. Realistic, dry. No explosion, no music. 1 second.
```

## Robo dog

### `hound-step` · 0.2 s · 4 variants

```text
Single footstep of a heavy robotic dog on dusty concrete. Hard rubber-tipped steel claw hitting the floor with a short click, a light thud and a tiny servo tick. Close, dry, very short. One step only, no music. 0.2 seconds.
```

### `hound-crouch` · 0.5 s · 2 variants

```text
Robotic attack dog loading its legs to jump. Hydraulic pressure building and electric servos straining in a low, rising mechanical growl, with grinding steel. Threatening, entirely mechanical, not an animal voice. Close, dry, no music. 0.5 seconds.
```

### `hound-leap` · 0.5 s · 2 variants

```text
Heavy robotic dog launching off concrete into a jump. Sharp pneumatic release and claws scraping the floor, then a fast rush of air passing the listener. Close, dry, starts immediately. No animal sounds, no landing, no music. 0.5 seconds.
```

### `hound-bite` · 0.5 s · 3 variants

```text
Steel mechanical jaws snapping shut on a person's sleeve and arm. Violent metallic clamp, tearing heavy fabric, dull body impact. Extremely close, dry, starts immediately. No animal sounds, no scream, no music. 0.5 seconds.
```

### `hound-land` · 0.7 s · 2 variants

```text
50-kilogram robotic dog dropping from a warehouse roof and landing on concrete. Four steel feet hitting almost together, suspension compressing, loose parts rattling, grit scattering. Realistic, starts at the impact. No animal sounds, no music. 0.7 seconds.
```

## Humanoid robot

### `sentinel-step` · 0.5 s · 4 variants

```text
Single slow footstep of a 150-kilogram bare steel humanoid robot on concrete. Deep heavy thud, hard metal foot plate contact, crunching grit, then a short hydraulic hiss and servo whir. Dry, close. One step only, no music. 0.5 seconds.
```

### `sentinel-land` · 1.5 s · 2 variants

```text
Heavy steel humanoid robot dropping from a warehouse roof and landing on its feet. Massive low concrete impact that cracks the floor, clanging steel frame, dust and rubble scattering, then hydraulics hissing as it stands up. Starts at the impact, short indoor echo. No voice, no music. 1.5 seconds.
```

### `sentinel-aim` · 1.2 s

```text
Combat robot locking its weapon on a target. Precise servo motors settling, a rifle bolt clicking, and a thin electronic capacitor whine rising steadily in pitch and tension, stopping sharply at the end. Cold, mechanical, dry. No gunshot, no voice, no music. 1.2 seconds.
```

### `sentinel-down` · 2 s · 2 variants

```text
Heavy steel humanoid robot destroyed and collapsing on concrete. Electrical short circuit and sparks, servos winding down, then a heavy metal frame crashing to the floor in several pieces that rattle and settle. Realistic, short indoor echo. No explosion, no voice, no music. 2 seconds.
```

### `metal-hit` · 0.5 s · 4 variants

```text
Shotgun pellets striking thick steel armor plate. Tight cluster of hard metallic impacts with a brief ring and one short ricochet whine. Close, dry, starts immediately. No gunshot, no music. 0.5 seconds.
```

### `bullet-miss` · 0.5 s · 3 variants

```text
Rifle bullet passing very close to the listener's head and hitting a concrete wall behind. Sharp supersonic snap, then a brittle concrete crack and small chips falling. Dry, realistic, starts immediately. No gunshot, no music. 0.5 seconds.
```

## Player

### `shell-load` · 0.4 s · 3 variants

```text
One shotgun shell being pushed by thumb into the tube magazine of a pump shotgun. Plastic shell sliding on steel, spring pressure, one firm metallic click. Extremely close, dry. One shell only, no pump, no gunshot, no music. 0.4 seconds.
```

### `shell-casing` · 0.8 s · 3 variants

```text
One empty plastic and brass shotgun shell falling on a concrete floor, bouncing twice and rolling to a stop. Light hollow plastic sound with a small brass ping. Close, dry, no gunshot, no music. 0.8 seconds.
```

### `dry-fire` · 0.2 s

```text
Trigger pulled on an empty shotgun. One small, dry, hollow steel hammer click. Very close microphone, no echo, no gunshot, no music. 0.2 seconds.
```

### `ammo-pickup` · 0.6 s · 2 variants

```text
Hand grabbing a few loose shotgun shells out of a cardboard ammunition box and stuffing them in a jacket pocket. Plastic shells knocking together, cardboard and fabric rustle. Close, dry, quick. No music. 0.6 seconds.
```

### `player-step` · 0.3 s · 4 variants

```text
Single running footstep of a person in heavy combat boots on dusty concrete, first-person perspective. Firm rubber sole impact, fine grit crunch, slight gear rustle. Dry, natural, not exaggerated. One step only, no music. 0.3 seconds.
```

### `player-hit` · 0.6 s · 3 variants

```text
Bullet hitting a person's body armor and shoulder, heard from inside their own body. Dull heavy thud, wet flesh impact, air knocked out of the lungs. Close, muffled low end, starts immediately. No gunshot, no scream, no music. 0.6 seconds.
```

### `player-blast` · 3 s

```text
Being caught in a close explosion, heard from inside the victim's head. Crushing low pressure hit, then hearing goes muffled with a thin high ringing tone that slowly fades, distant dull debris. Realistic shell shock, no music, no voices. 3 seconds.
```

### `heartbeat-loop` · 4 s · **loop**

```text
Seamless loop of a wounded person's own heartbeat heard from inside the body. Deep, muffled, natural double beat at about 75 beats per minute, with faint strained breathing through the nose. Dry, no music, no hospital monitor. 4 seconds.
```

### `player-death` · 2 s

```text
Soldier with heavy gear collapsing on concrete, first-person perspective. Knees hit, body and gear fall heavily, a shotgun clatters on the floor beside the ear, one last weak exhale. Close, realistic. No scream, no gunshot, no music. 2 seconds.
```

## Depot

### `depot-loop` · 20 s · **loop**

```text
Seamless ambient loop inside a huge abandoned concrete depot at dusk. Low wind through broken roof panels, faint creaking steel beams, a distant loose metal sheet knocking softly, rare water drips. Bleak, empty, quiet and constant. No music, no birds, no voices, no sudden sounds. 20 seconds.
```

### `switch-hold` · 1.7 s

```text
Person forcing a large rusty industrial power lever slowly downward. Stiff metal grinding, creaking hinge and rising tension, with faint electrical crackle toward the end. Close, dry. No final clunk, no music. 1.7 seconds.
```

### `power-restored` · 2 s

```text
Large industrial breaker slamming into place, followed by an electrical surge, transformer hum starting up and old fluorescent lights flickering on across a concrete warehouse. Heavy, satisfying, realistic. No electronic beeps, no music. 2 seconds.
```

### `gate-open` · 2.5 s

```text
Huge steel warehouse gate starting to open. Heavy latch releasing with a bang, electric motor straining, chain drive rattling and thick rusty metal grinding along its rail, echoing in a concrete hall. Realistic, no alarm, no music, no voices. 2.5 seconds.
```
