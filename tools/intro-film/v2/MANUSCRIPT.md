# Mazerunner intro v2: manuscript and asset pack

Status: draft for review. Nothing here is built yet.

## 1. Review of the current intro (v1)

What works and should stay:
- 15.6 seconds, Horror only, "Click to enter" first, any key skips.
- Cuts land on the song's two loud hits (2.2 s and 11.7 s). The song stays unedited.
- The song carries on into the menu.

What is weak:
- The Speedster is on screen for only 3 seconds, at the very end. The viewer never meets it before it attacks.
- Its reveal is a pop-in: it is hidden, then suddenly standing there. The planned "eyes in the dark, then a blink" beat was never delivered.
- Shots 2 to 4 are all first-person walks. Together they read as gameplay footage, not a film.
- Every shot is from the player's eyes. There are no wide shots, low angles or close-ups.
- There are no sound effects, only the song. Footsteps, breath and a scream would do a lot.
- The title card is plain text on black.

## 2. New manuscript (v2), built around the new Speedster

Same length and same two hits, so it still fits the song and the game.

| Time | Shot | Picture | Speedster | Sound effects (on top of the song) |
|---|---|---|---|---|
| 0.0-2.2 | Darkness | Black. A flashlight clicks on and flickers twice over hedge leaves. | Not seen. | Flashlight click. A heavy breath. |
| 2.2-4.2 | Garden, wide | First hit: the camera swoops low over the hedge maze at night, fog, fireflies, moon. | A dark shape runs between two hedge rows, too fast to see clearly. | Wind. A fast rustle as it passes. |
| 4.2-5.4 | Garden, close | The camera drops to ground level. A footprint in the mud, still steaming. | Only its footprint. | One low thump. |
| 5.4-8.5 | Crypt | Slow push along the vaulted hall. Candles go out one by one toward the camera. | Its shadow slides across the wall, then its top hat rolls into view and stops. | Candle puffs, a far-off giggle, chains. |
| 8.5-10.0 | Cave, wide | Ice corridor in blue mist. The camera stops. Silence in the picture. | Not seen. | Ice creaking. Dripping water. |
| 10.0-11.7 | Cave, eyes | The beam finds two glowing eyes far ahead. They blink. The flashlight flickers out. | Eyes only, then it smiles. | Heartbeat starts. Flashlight dies with a click. |
| 11.7-13.1 | Attack | Second hit: the light snaps back on. It is already running at the camera. The smile tears open into the horror mouth. Camera shake. | Full body, run, horror face, fills the frame. | Scream or roar, fast footsteps, impact. |
| 13.1-13.3 | Cut | Hard black. | - | Silence for a beat. |
| 13.3-15.6 | Title | "Mazerunner" glows in, made of ice cracks or hedge, then "RUN. HIDE. SURVIVE." | Its eyes open for a moment behind the title, then vanish. | Low hum, a final tiny giggle. |

## 3. Spec for the new Speedster model

The game already animates the Speedster from its part names. If the new model keeps these names, it works in the game and in the film with no code change.

Must have (for the game):
- File type: .glb, one file, under 2 MB.
- Size: about 2.1 m tall including the hat. Feet at height 0. Facing forward along the +Z axis.
- Separate parts named exactly: HipL, KneeL, FootL, ShoulderL, ElbowL, and the same ending in R. Each part's pivot sits at its joint.
- Eye pupils as separate meshes whose names start with "Iris". The game colours them by mood.
- A mouth mesh with a shape key named exactly "Horror". 0 is the smile, 1 is the open horror mouth.
- Under about 20,000 triangles.

Nice to have (for the film):
- A separate hat object, so it can roll in the crypt shot.
- Eyes that can glow (an emission colour) and close, for the blink.
- Slightly more detail on the face and hands, since the close-up fills the screen.

Current model for reference: reference/05_speedster_closeup.jpg.

## 4. Asset list

Already in the project (ready):
- Song: sounds/the_garden_watches_back.mp3.
- Levels: garden, crypt and ice cave, with props (graves, candelabras, chains, crystals, frozen lanterns, dead trees, lamp posts).
- Reference stills of every v1 shot in reference/.

Needs to be made:
- The new Speedster model (spec above).
- A top hat as a separate model, if the new Speedster does not have one.
- A muddy footprint (a simple decal picture is enough).

Needs to be found (free sound effects, no credit required):
Search on Pixabay Sound Effects or Freesound with the "CC0" filter.
| Sound | Search words |
|---|---|
| Flashlight click | flashlight switch click |
| Breath | scared breath close |
| Wind | night wind ambience |
| Fast rustle | bush rustle fast |
| Thump | low impact thud |
| Candle puff | candle blow out |
| Giggle | creepy child giggle |
| Chains | chain rattle |
| Ice creak | ice crack creak |
| Drip | cave water drip |
| Heartbeat | heartbeat slow |
| Scream | monster scream |
| Running footsteps | running footsteps stone |
| Impact | horror hit impact |
| Hum | dark drone low |

Rule: keep the licence page link for every sound in sounds/LICENSES.txt.

## 5. Open decisions

1. Length: keep 15.6 s to match the song, or make a longer 30 s trailer for sharing.
2. Look: rendered from the game (fast, matches the game), or a separate film scene in Blender (nicer, hours of work).
3. Sound effects: inside the video file, or played by the game next to the song.
