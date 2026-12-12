# Sunfall Key

**A tiny top-down crime sandbox that runs in your browser.** Steal a car, rob a store, outrun the cops, sell the car to a chop shop and sleep it off at your safehouse on a sun-bleached island town.

### ▶ [Play it now](https://xandertaylorx.github.io/sunfall-key/)

No install and no build step. It runs in any modern desktop browser with a keyboard and mouse.

| Day | Night | The island |
|---|---|---|
| ![Main Strip in the afternoon](docs/day.jpg) | ![Real headlights at night](docs/night.jpg) | ![The island map](docs/map.jpg) |

---

## What's in it

**A living town**
- An island of about 70 blocks split into districts: Downtown, the Main Strip, Old Town, Palm Heights, Portside, Westside, Southside, the Dockyards, Sunset Beach and the Marina
- Landmarks: a lighthouse on a long sand spit, a pier with a big wheel, a rocky cove and an islet you can swim to
- Traffic follows real routes. Drivers stop at lights, keep their distance, give way before turning left, use indicators and run errands (they park, go inside, then drive off). Each driver is calm, normal or pushy
- Pedestrians walk to real places such as shops, benches, bus stops and the beach. They wait for the crossing signal, stop to chat, and flee or fight back when trouble starts
- A full day/night cycle with sunsets, lit windows, street lamps and headlights that actually light the road

**Driving**
- Tyre-slip physics: drift with the handbrake, power oversteer in fast cars, and a light stability assist so you slide instead of spinning out
- Grip changes with the surface: road, pavement, pier boards, grass and sand
- Damage: cars smoke, catch fire and explode. Bins, hydrants, phone booths and other street props go flying when you hit them
- Press **P** to auto-park in the nearest free bay (parallel parking included), or set a map waypoint and press **G** to autodrive there

**Trouble**
- A 6-star wanted level. Crimes only count if a cop sees them or a witness finishes a phone call
- Patrol cars, pursuits, roadblocks, a helicopter with a searchlight and SWAT vans at higher wanted levels
- Guns with magazines, reloads, light aim assist and drive-by shooting, plus ragdolls and lost limbs

**Places to go and things to buy**
- 20 kinds of interiors: diners, stores you can rob, gun shops, bars and a club, a casino, a bank vault, a clinic, a motel, the police station and your safehouse
- Buy guns, ammo and body armor, change your outfit, buy a car, or sell stolen cars at a chop shop
- **The sea is the edge of the world.** Drive off the island and your car sinks. Swim out too far and a rip current drags you back, sea mist closes in and something with a fin starts circling

**Saving**
- Progress saves in your browser: cash, guns, armor, outfit, the cars you own and your stats. It autosaves while you're not wanted, and when you sleep at home

## Controls

| Key | Action |
|---|---|
| **W A S D** | Walk / drive |
| **Shift** | Sprint |
| **E** | Get in, steal or exit a car · enter doors · use things inside |
| **Space** | Handbrake |
| **H** | Horn · sell a car at an AUTO garage |
| **Mouse / Click** | Aim / shoot or punch |
| **1–4, mouse wheel, Tab** | Weapons (Tab opens a slow-motion weapon wheel) |
| **R** | Reload |
| **M** | Map: click to set a waypoint, right-click to clear it |
| **G** | Autodrive to the waypoint |
| **P** | Auto-park |
| **F** | Repair and respray at an AUTO garage |
| **T** | Skip 2 hours |
| **Esc** | Pause, save, stats |

## Run it locally

It's plain HTML and JavaScript modules, but browsers won't load modules from `file://`, so serve the folder:

```bash
git clone https://github.com/xandertaylorx/sunfall-key.git
cd sunfall-key
python3 serve.py        # http://localhost:8123 (no-cache dev server)
```

Any static server works too, for example `npx serve` or `python3 -m http.server`.

## How it's made

- **Three.js** (bundled in `vendor/`, no npm needed), with an orthographic camera tilted over the scene. Everything is real 3D made from boxes, so lighting, shadows and headlights all work.
- The scene is rendered small and then scaled up by a whole number with nearest-neighbour filtering. A post-processing shader adds one-pixel ink outlines and a light rim on top edges. The camera snaps to the low-res pixel grid and slides by the leftover fraction, so scrolling stays smooth without the pixels shimmering.
- Characters are blocky 3D figures with posed limbs. Each one is built from a random outfit (body type, skin, hair, clothes, hats, glasses), so the crowd is varied.
- The water is a custom shader driven by a distance-to-shore field. It handles depth colour, swells, foam, glints and the sea mist at the edge of the world.
- Everything is procedural: road grid, buildings, signs, props, interiors and textures. There are no image assets.

```
index.html        HUD, menus, import map
src/main.js       game loop, player, camera, shops, saving glue
src/engine.js     renderer, pixel camera, post shader, particles, audio
src/world.js      island, roads, buildings, props, water, collision
src/vehicles.js   car physics, damage, traffic AI, parking
src/people.js     pedestrians, combat, ragdolls
src/police.js     wanted level, patrols, pursuits, helicopter, roadblocks
src/interiors.js  every building interior and what you can do in it
src/sea.js        swimming, rip currents, the shark
src/hud.js        radar, big map, weapon wheel, HUD
src/save.js       localStorage saves
```

## Credits and license

All code, art and names in the game are original. [Three.js](https://threejs.org) is © the three.js authors (MIT, see `vendor/three/LICENSE`).

Sunfall Key is released under the [MIT License](LICENSE).
