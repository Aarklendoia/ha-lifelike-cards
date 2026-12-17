# Lifelike Cards

Home Assistant dashboard cards that look like your actual devices: their real picture, and everything they can do.
Cards: **Roborock** (designed around a Qrevo Curv 2 Flow), **Energy** (the house's energy, with Tempo Planner) and **Remi** (UrbanHello's sleep trainer).

## Roborock card

<p align="center">
  <img src="docs/screenshot-light.png" alt="Roborock card, light theme, 2D map" width="420">
  <img src="docs/screenshot-dark.png" alt="Roborock card, dark theme, 3D map while cleaning" width="420">
</p>

- **2D and 3D map**, rebuilt from the integration's image: rooms, walls, furniture, rugs, dock, path.
- **Rooms** in the order you pick them, **zones** you draw (up to five), **go to a point**, one to three passes.
- **Several floors**: look at one floor without switching the robot's.
- **Live robot** while cleaning, with the current room highlighted.
- **Programs** you create, edit and delete from the card: rooms in order, floor, passes, mode, suction, water flow, route.
- **Robot maps** managed from the card, without the Roborock app: rename, back up, restore, delete, map a new floor.
- Settings, including do-not-disturb hours, dock (tanks, washing, drying, emptying), app routines, maintenance.

The card is available in English and French, and follows your Home Assistant language.

### Requirements

- the official **Roborock** integration;
- [**Roborock Custom Map**](https://github.com/Lash-L/RoborockCustomMap), which provides the map calibration.

### Installation

Add `https://github.com/Aarklendoia/ha-lifelike-cards` as a custom repository (type *Dashboard*), install **Lifelike Cards**, then reload the page.

### Configuration

Entities are found from the robot alone, whatever their names and your Home Assistant language.

```yaml
type: custom:lifelike-roborock-card
entity: vacuum.my_robot
image: /local/lifelike-cards/my-robot.webp
default_view: 3d
grid_options:
  columns: full
```

| Option | Default | Purpose |
|---|---|---|
| `entity` | required | The robot |
| `name` | entity name | Displayed name |
| `image` | none | Cut-out picture of the device |
| `default_view` | `2d` | `2d` or `3d`, until the view is switched on the card: the last choice is then kept on each device, for every floor |
| `map_height` | fits the screen | Map height, in pixels |
| `position_interval` | `5` | Seconds between two position requests while cleaning; `0` to never ask |
| `clean_script` | none | Script called to clean another floor. Unlike the card, it carries on once the page is closed |
| `clean_script_variables` | `floor`, `rooms` | Names of the script variables that receive the floor name and the list of room numbers |
| `programs` | all | App routine buttons to show, in this order (the card's own programs are always shown) |
| `room_icons` | from the name | Icon by room name |
| `entities` | detected | Forces an entity: see the roles in `src/roborock/entities.ts` |

Manufacturer pictures are copyrighted, so none are included here. Put your own in `/config/www/`.

### Programs

Routines made in the Roborock app can only be run from Home Assistant: the integration cannot create or change them.
The card has its own programs instead. **New program** opens an editor: pick the rooms on the map in cleaning order
(on the floor shown), name the program, and set what it changes; *Unchanged* keeps the robot's current setting.

Each program is saved as a Home Assistant script, `script.lifelike_<robot>_<name>`, so automations, voice assistants
and other dashboards can run it too. It switches the robot's map when needed, applies the settings, then cleans the
rooms. Edit or delete it from the card (the pencil next to it), not in the script editor: the card rebuilds the script
from the `lifelike` variable on every save.

- Creating, editing and deleting programs takes an administrator account; anyone can run them.
- Like Home Assistant's script editor, saving rewrites `scripts.yaml` and drops its comments.
- The robot does not move between floors by itself: before running a program for another floor, the card asks you to carry it there.

### Robot maps

The Roborock integration can only load a saved map. **Robot maps**, at the bottom of the card, sends the robot the
commands the Roborock app uses, so a home served by a local server (or without the app) can still manage its maps:

- **Rename**, **Back up** and **Restore the backup** act on the loaded map. The robot keeps one backup per map.
- **Delete** removes a map with its rooms, zones and walls. It cannot be undone.
- **Map a new floor** sends the robot out from its dock to map the floor it is on, without cleaning. When it is back,
  **Save the new map** keeps it. A robot holds a limited number of maps (four on the robots recorded so far): delete one first if needed.

After each change the card reloads the Roborock and Roborock Custom Map integrations, so that Home Assistant picks up
the new list. Both name a map's image after the map: a renamed map gets new image entities, and the card removes the
old ones, as well as those of a deleted map. It takes an administrator account. The commands come from [LocalRock](https://github.com/DonSidro/LocalRock),
which recorded them from the Roborock app.

## Energy card

<p align="center">
  <img src="docs/energy-light.png" alt="Energy card, light theme, a sunny afternoon" width="420">
  <img src="docs/energy-dark.png" alt="Energy card, dark theme, during a planned night" width="420">
  <img src="docs/energy-phone.png" alt="Energy card on a phone, turned vertical" width="220">
</p>

- **Live flows** between solar, grid, battery, home, the biggest consumers of the moment and the car: each source's power is drawn where it really goes (sun to the battery, grid to the battery at night…), with dots whose speed follows each flow's share of the power: a heat pump's dots outrun a TV's.
- **An icon for each kind of device**: the one set on its entity in Home Assistant, otherwise one guessed from its name (heat pump, oven, freezer, TV, shower… in English, French or German).
- **Where the house's power comes from**: the ring around the house shows each source's share.
- **Nothing to list**: the card reads the grid, solar, battery and devices from the **Energy dashboard**'s settings.
- **Water and gas**, when the Energy dashboard has them: on either side of the house, as in Home Assistant's own card, each ringed with its sources' shares (mains water, a rainwater tank…) and its flow running into the house. Tap one for each source's flow, today's volume and cost, and the consumers you set up in the Energy dashboard, if any: the card never guesses where the water goes.
- **The grid's carbon**, from the Electricity Maps integration: a thin ring inside the grid circle shows its low-carbon and fossil shares right now, with a small legend beside it: a leaf for low-carbon, a factory for fossil. Tap the grid for those shares, the carbon intensity and today's low-carbon energy, counted as Home Assistant's Energy dashboard does.
- **Today's totals** in the circles, both ways: produced on the solar one, bought (→) and sold (←) on the grid one, used on the house, stored (↓) and taken back (↑) on the battery, today's water on its own. The grid's power turns purple while it sells. The panels add the rest: cost and earnings, the share the house covered without the grid.
- **Fits a phone**: when the card is narrower than 600 px, the drawing turns a quarter, with the grid on top, the battery and solar on either side, and the consumers in two columns under the house.
- **How hard the sun works**: with the array's peak power set (`solar.peak`), a ring around the solar circle shows the power's share of it, and its panel rates the production (low, moderate, good, high).
- **The battery's charge** as a ring, and each pack's charge, health, cycles and temperature in its panel.
- **Tap a device** for its details in the side panel: battery packs (charge, health, cycles, temperature), the device's settings (numbers, switches, selects), the solar forecast by hour, today's grid energy bought and sold, what the battery stored and gave back today, a water or gas source's volume and price, every consumer of the house.
- With [**Tempo Planner**](https://github.com/Aarklendoia/ha-tempo-planner): today's and tomorrow's Tempo colours, **tonight's plan** (battery, car, dishwasher) with its live progress against the plan, and **load shedding**.

### Configuration

```yaml
type: custom:lifelike-energy-card
consumers: 4          # biggest consumers drawn (default 4)
layout: auto          # auto (default), horizontal or vertical
solar:                # optional: the array's peak power, in watts
  peak: 4800
car:                  # optional: read from Tempo Planner when left out (admins)
  name: Scenic
  battery: sensor.car_battery
  range: sensor.car_range
  plugged: binary_sensor.car_plugged
  power: sensor.charger_power
carbon:               # optional: found from Electricity Maps when left out
  fossil: sensor.grid_fossil_fuel_percentage
  intensity: sensor.grid_co2_intensity
images:               # optional pictures, shown faintly inside the circles
  battery: /local/lifelike-cards/battery.webp
```

`images` takes `solar`, `grid`, `home`, `battery` and `car`.

## Remi card

<p align="center">
  <img src="docs/remi-light.png" alt="Remi card, light theme, a blue Remi asleep" width="420">
  <img src="docs/remi-dark.png" alt="Remi card, dark theme, a yellow Remi" width="420">
  <img src="docs/remi-phone.png" alt="Remi card on a phone, a red Remi" width="220">
</p>

For UrbanHello's Remi sleep trainer, through the [UrbanHello Remi (unofficial)](https://github.com/timoa/ha-remi) integration: everything the phone app sets, from Home Assistant.

- **Its face now**, drawn on a night light in your Remi's colour (or your own picture), with the next change: "Next: Wake-up at 6:45". Five buttons change the face right away.
- **The week at a glance**: a row per night, noon to noon, coloured with the face the Remi shows at each hour: asleep, half awake, awake. Each programme is a dot; a hollow one is switched off. A line marks the time now.
- **The programmes**: each with its time, name, days and an on/off switch. Tap one to set its name, time, days, face and volume, or delete it; add new ones (a Wednesday nap…). The light level and length of a programme are shown, but only the Remi app can change them.
- **The settings you touch often**: night light and volume, and under "More settings" the noise alert, the music mode and the clock format. The room's temperature in the corner.

### Configuration

```yaml
type: custom:lifelike-remi-card
device: Remi Bedroom   # optional: the Remi's device name or id, when there are several
name: Bedroom          # optional: the device's name otherwise
color: blue            # yellow, blue (default), grey or red: the drawing's colour
image: /local/lifelike-cards/remi.png   # optional: your own picture instead of the drawing
```

## Development

```sh
npm ci
npm run typecheck && npm test && npm run build
```

`dev/index.html` is a test bench that runs without Home Assistant (`python3 -m http.server`, then `/dev/`).
It reads real maps from `dev/local/`, a folder ignored by git, or else the made-up home of `dev/demo/` (add `?demo` to force it;
`node dev/demo/generate.mjs` redraws it). The screenshots above come from that made-up home.
`dev/energy.html` does the same for the energy card, with a made-up house (`?night`, `?red`, `?dark`, `?lang=fr`, `?user`).
`dev/remi.html` does it for the Remi card, with a made-up Remi (`?dark`, `?lang=fr`, `?color=yellow`, `?image=<url>`).
