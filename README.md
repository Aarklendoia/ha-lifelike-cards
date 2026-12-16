# Lifelike Cards

Home Assistant dashboard cards that look like your actual devices: their real picture, and everything they can do.
First card: **Roborock** (designed around a Qrevo Curv 2 Flow).

## Roborock card

<p align="center">
  <img src="docs/screenshot-light.png" alt="Roborock card, light theme, 2D map" width="420">
  <img src="docs/screenshot-dark.png" alt="Roborock card, dark theme, 3D map while cleaning" width="420">
</p>

- **2D and 3D map**, rebuilt from the integration's image: rooms, walls, furniture, rugs, dock, path.
- **Rooms** in the order you pick them, **zones** you draw (up to five), **go to a point**, one to three passes.
- **Several floors**: look at one floor without switching the robot's.
- **Live robot** while cleaning, with the current room highlighted.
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
| `default_view` | `2d` | `2d` or `3d` |
| `map_height` | fits the screen | Map height, in pixels |
| `position_interval` | `5` | Seconds between two position requests while cleaning; `0` to never ask |
| `clean_script` | none | Script called to clean another floor. Unlike the card, it carries on once the page is closed |
| `clean_script_variables` | `floor`, `rooms` | Names of the script variables that receive the floor name and the list of room numbers |
| `programs` | all | Routine buttons to show |
| `room_icons` | from the name | Icon by room name |
| `entities` | detected | Forces an entity: see the roles in `src/roborock/entities.ts` |

Manufacturer pictures are copyrighted, so none are included here. Put your own in `/config/www/`.

## Development

```sh
npm ci
npm run typecheck && npm test && npm run build
```

`dev/index.html` is a test bench that runs without Home Assistant (`python3 -m http.server`, then `/dev/`).
It reads real maps from `dev/local/`, a folder ignored by git, or else the made-up home of `dev/demo/` (add `?demo` to force it;
`node dev/demo/generate.mjs` redraws it). The screenshots above come from that made-up home.
