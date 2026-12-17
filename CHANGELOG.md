# Changelog

## [2.1.0](https://github.com/Aarklendoia/ha-roborock-card/compare/v2.0.0...v2.1.0) (2026-12-17)


### Features

* set routines, floor script variables, room icons and forced entities in the visual editor ([#81](https://github.com/Aarklendoia/ha-roborock-card/issues/81)) ([5428eb0](https://github.com/Aarklendoia/ha-roborock-card/commit/5428eb0a7ebb56624bc0eefb11669d6ca113eabe))

## [2.0.0](https://github.com/Aarklendoia/ha-roborock-card/compare/v1.0.0...v2.0.0) (2026-12-17)


### ⚠ BREAKING CHANGES

* dashboards need type: custom:roborock-card. Programs are now saved as script.roborock_<robot>_<name>, with their settings in a program variable; programs saved by earlier versions no longer show in the card.

### Code Refactoring

* drop the lifelike prefix ([#79](https://github.com/Aarklendoia/ha-roborock-card/issues/79)) ([b3ccb57](https://github.com/Aarklendoia/ha-roborock-card/commit/b3ccb5774d57ad32293c73c6826d2ded3bf110c4)), refs [#78](https://github.com/Aarklendoia/ha-roborock-card/issues/78)

## [1.0.0](https://github.com/Aarklendoia/ha-roborock-card/compare/v0.16.1...v1.0.0) (2026-12-17)


### ⚠ BREAKING CHANGES

* the bundle is now ha-roborock-card.js, and the energy card is no longer in it. In HACS, remove Lifelike Cards and install Roborock Card (and Tempo Planner Card or Remi Card if you use them). Custom element names and program script ids are unchanged.

### Code Refactoring

* keep only the Roborock card ([#76](https://github.com/Aarklendoia/ha-roborock-card/issues/76)) ([5b129fb](https://github.com/Aarklendoia/ha-roborock-card/commit/5b129fb4e20fa1b1fd4dfa8d86bcb9a8295d34bb)), refs [#75](https://github.com/Aarklendoia/ha-roborock-card/issues/75)

## [0.16.1](https://github.com/Aarklendoia/ha-lifelike-cards/compare/v0.16.0...v0.16.1) (2026-12-16)


### Bug Fixes

* move the grid icon away from the carbon ring ([#71](https://github.com/Aarklendoia/ha-lifelike-cards/issues/71)) ([47beec5](https://github.com/Aarklendoia/ha-lifelike-cards/commit/47beec5f2bda06587b56f64c64a1447b76bf3563)), refs [#70](https://github.com/Aarklendoia/ha-lifelike-cards/issues/70)

## [0.16.0](https://github.com/Aarklendoia/ha-lifelike-cards/compare/v0.15.0...v0.16.0) (2026-12-16)


### Features

* a slightly bigger grid circle ([#68](https://github.com/Aarklendoia/ha-lifelike-cards/issues/68)) ([580fdde](https://github.com/Aarklendoia/ha-lifelike-cards/commit/580fddea1019eb8d86309c597b057c4a8aab20d6)), refs [#67](https://github.com/Aarklendoia/ha-lifelike-cards/issues/67)

## [0.15.0](https://github.com/Aarklendoia/ha-lifelike-cards/compare/v0.14.0...v0.15.0) (2026-12-16)


### Features

* legend for the grid's carbon ring ([#66](https://github.com/Aarklendoia/ha-lifelike-cards/issues/66)) ([caabf28](https://github.com/Aarklendoia/ha-lifelike-cards/commit/caabf2834cbad565e354de262807a7ac99d4bcf8)), refs [#65](https://github.com/Aarklendoia/ha-lifelike-cards/issues/65)


### Bug Fixes

* one scroll bar in the energy side panel, no battery text ([#63](https://github.com/Aarklendoia/ha-lifelike-cards/issues/63)) ([53dd9a6](https://github.com/Aarklendoia/ha-lifelike-cards/commit/53dd9a627176589189813120608b78a36cd9d1f8)), refs [#62](https://github.com/Aarklendoia/ha-lifelike-cards/issues/62)

## [0.14.0](https://github.com/Aarklendoia/ha-lifelike-cards/compare/v0.13.0...v0.14.0) (2026-12-16)


### Features

* show the solar peak share and centre the energy drawing ([#60](https://github.com/Aarklendoia/ha-lifelike-cards/issues/60)) ([bf92777](https://github.com/Aarklendoia/ha-lifelike-cards/commit/bf92777ef6f5fc3c9c10970cd31891f8d82f6411))

## [0.13.0](https://github.com/Aarklendoia/ha-lifelike-cards/compare/v0.12.0...v0.13.0) (2026-12-16)


### Features

* keep idle energy lines in their colour, faded ([#58](https://github.com/Aarklendoia/ha-lifelike-cards/issues/58)) ([35abd44](https://github.com/Aarklendoia/ha-lifelike-cards/commit/35abd4418ef1f6871b5b542b74a386bbfdc0ee48))
* turn the energy card vertical on narrow screens ([#55](https://github.com/Aarklendoia/ha-lifelike-cards/issues/55)) ([f3e592d](https://github.com/Aarklendoia/ha-lifelike-cards/commit/f3e592d8845c0b2287a013c25e62e5f3847538eb)), refs [#54](https://github.com/Aarklendoia/ha-lifelike-cards/issues/54)

## [0.12.0](https://github.com/Aarklendoia/ha-lifelike-cards/compare/v0.11.0...v0.12.0) (2026-12-16)


### Features

* show both directions in the grid and battery circles ([#52](https://github.com/Aarklendoia/ha-lifelike-cards/issues/52)) ([442a23a](https://github.com/Aarklendoia/ha-lifelike-cards/commit/442a23a07fac9dade9f8e397a0f022c6bece8648)), refs [#51](https://github.com/Aarklendoia/ha-lifelike-cards/issues/51)

## [0.11.0](https://github.com/Aarklendoia/ha-lifelike-cards/compare/v0.10.0...v0.11.0) (2026-12-16)


### Features

* put today's totals in the circles ([#49](https://github.com/Aarklendoia/ha-lifelike-cards/issues/49)) ([3c975ed](https://github.com/Aarklendoia/ha-lifelike-cards/commit/3c975ed22db736f515e4dc6d00d0b4659a69260c))

## [0.10.0](https://github.com/Aarklendoia/ha-lifelike-cards/compare/v0.9.0...v0.10.0) (2026-12-16)


### Features

* show today's energy totals ([#46](https://github.com/Aarklendoia/ha-lifelike-cards/issues/46)) ([000a748](https://github.com/Aarklendoia/ha-lifelike-cards/commit/000a748713fe6bb24b69378d8347a145f7d91c87)), refs [#45](https://github.com/Aarklendoia/ha-lifelike-cards/issues/45)

## [0.9.0](https://github.com/Aarklendoia/ha-lifelike-cards/compare/v0.8.0...v0.9.0) (2026-12-16)


### Features

* show the grid's low-carbon share ([#43](https://github.com/Aarklendoia/ha-lifelike-cards/issues/43)) ([8e49f42](https://github.com/Aarklendoia/ha-lifelike-cards/commit/8e49f426a66bd302883547c831ca0d9592339f12)), refs [#42](https://github.com/Aarklendoia/ha-lifelike-cards/issues/42)

## [0.8.0](https://github.com/Aarklendoia/ha-lifelike-cards/compare/v0.7.0...v0.8.0) (2026-12-16)


### Features

* give each consumer an icon for its kind of device ([#38](https://github.com/Aarklendoia/ha-lifelike-cards/issues/38)) ([95de313](https://github.com/Aarklendoia/ha-lifelike-cards/commit/95de3135aacd4ad09fb62b94eca7101e10129dec)), refs [#37](https://github.com/Aarklendoia/ha-lifelike-cards/issues/37)
* join water and gas to the house in the main diagram ([#41](https://github.com/Aarklendoia/ha-lifelike-cards/issues/41)) ([1739fcd](https://github.com/Aarklendoia/ha-lifelike-cards/commit/1739fcd0559659c5cd97700cae1623e20ebeff1f)), refs [#40](https://github.com/Aarklendoia/ha-lifelike-cards/issues/40)

## [0.7.0](https://github.com/Aarklendoia/ha-lifelike-cards/compare/v0.6.2...v0.7.0) (2026-12-16)


### Features

* show water and gas next to the electricity ([#35](https://github.com/Aarklendoia/ha-lifelike-cards/issues/35)) ([34f3dde](https://github.com/Aarklendoia/ha-lifelike-cards/commit/34f3dde5481d3b0a2705feb03f55cff0f5881062)), refs [#34](https://github.com/Aarklendoia/ha-lifelike-cards/issues/34)

## [0.6.2](https://github.com/Aarklendoia/ha-lifelike-cards/compare/v0.6.1...v0.6.2) (2026-12-16)


### Bug Fixes

* slow the dots and narrow their speed range ([#32](https://github.com/Aarklendoia/ha-lifelike-cards/issues/32)) ([6ffa57b](https://github.com/Aarklendoia/ha-lifelike-cards/commit/6ffa57b3be490310b1556e993122c9fa46c2d1ed)), refs [#31](https://github.com/Aarklendoia/ha-lifelike-cards/issues/31)

## [0.6.1](https://github.com/Aarklendoia/ha-lifelike-cards/compare/v0.6.0...v0.6.1) (2026-12-16)


### Bug Fixes

* curve the flows inward and pace dots by each flow's share ([#29](https://github.com/Aarklendoia/ha-lifelike-cards/issues/29)) ([db97281](https://github.com/Aarklendoia/ha-lifelike-cards/commit/db972816bb5cbaf04c61873a7d38d3d4b7371038))

## [0.6.0](https://github.com/Aarklendoia/ha-lifelike-cards/compare/v0.5.1...v0.6.0) (2026-12-16)


### Features

* draw each source's power where it really goes ([#26](https://github.com/Aarklendoia/ha-lifelike-cards/issues/26)) ([f40c761](https://github.com/Aarklendoia/ha-lifelike-cards/commit/f40c76162af3561a10eb85a9923c2f4984079b03))

## [0.5.1](https://github.com/Aarklendoia/ha-lifelike-cards/compare/v0.5.0...v0.5.1) (2026-12-16)


### Bug Fixes

* show the price and range unit once ([#23](https://github.com/Aarklendoia/ha-lifelike-cards/issues/23)) ([0ee5f7e](https://github.com/Aarklendoia/ha-lifelike-cards/commit/0ee5f7e1ea5d083a93d27dd82995db5a6996a741))

## [0.5.0](https://github.com/Aarklendoia/ha-lifelike-cards/compare/v0.4.0...v0.5.0) (2026-12-16)


### Features

* add the energy card ([#20](https://github.com/Aarklendoia/ha-lifelike-cards/issues/20)) ([9657ad4](https://github.com/Aarklendoia/ha-lifelike-cards/commit/9657ad4224d9270abab4720bb1146393ef313ad2)), refs [#19](https://github.com/Aarklendoia/ha-lifelike-cards/issues/19)

## [0.4.0](https://github.com/Aarklendoia/ha-lifelike-cards/compare/v0.3.0...v0.4.0) (2026-12-16)


### Features

* extend the path with the robot's live positions ([#18](https://github.com/Aarklendoia/ha-lifelike-cards/issues/18)) ([9f44d16](https://github.com/Aarklendoia/ha-lifelike-cards/commit/9f44d16886a745fe18e902597e75f4cee4257192))


### Bug Fixes

* rename maps with names in UTF-8 bytes and drop the old map images ([#15](https://github.com/Aarklendoia/ha-lifelike-cards/issues/15)) ([e0ac673](https://github.com/Aarklendoia/ha-lifelike-cards/commit/e0ac673af57cfd8a7e9ed3fc92844e66031e416c))

## [0.3.0](https://github.com/Aarklendoia/ha-lifelike-cards/compare/v0.2.0...v0.3.0) (2026-12-16)


### Features

* manage the robot's maps from the card ([#12](https://github.com/Aarklendoia/ha-lifelike-cards/issues/12)) ([97e2a14](https://github.com/Aarklendoia/ha-lifelike-cards/commit/97e2a14fbc6cdc869975c3d531deff1115ee24e8))
* remember the 2D/3D view and switch every card of the robot at once ([#10](https://github.com/Aarklendoia/ha-lifelike-cards/issues/10)) ([12828ea](https://github.com/Aarklendoia/ha-lifelike-cards/commit/12828ea98bac1ce4b2b21c7d14813c4289c2f341))

## [0.2.0](https://github.com/Aarklendoia/ha-lifelike-cards/compare/v0.1.0...v0.2.0) (2026-12-16)


### Features

* card programs, saved as Home Assistant scripts ([#8](https://github.com/Aarklendoia/ha-lifelike-cards/issues/8)) ([3e48fae](https://github.com/Aarklendoia/ha-lifelike-cards/commit/3e48fae2bc0d7e5b9a18d939640a1a97c738e8ea)), refs [#5](https://github.com/Aarklendoia/ha-lifelike-cards/issues/5)
* set the do-not-disturb hours from the card ([#6](https://github.com/Aarklendoia/ha-lifelike-cards/issues/6)) ([de3116b](https://github.com/Aarklendoia/ha-lifelike-cards/commit/de3116b32c1bc131a006ec5b1a25c316603aa579)), refs [#4](https://github.com/Aarklendoia/ha-lifelike-cards/issues/4)

## 0.1.0 (2026-12-16)


### Features

* add Roborock card with 2D and 3D map ([089b806](https://github.com/Aarklendoia/ha-lifelike-cards/commit/089b8062c10c00de2ba761c6a0cb46f482b7739a))
