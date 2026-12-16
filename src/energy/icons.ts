import {
  mdiAirConditioner, mdiBathtub, mdiCoffeeMaker, mdiDesktopTowerMonitor, mdiDishwasher, mdiEvStation, mdiFaucet, mdiFan, mdiFire,
  mdiFridgeIndustrialOutline, mdiFridgeOutline, mdiGamepadVariantOutline, mdiHeatingCoil, mdiHeatPumpOutline, mdiKettle, mdiLaptop,
  mdiLightbulbOutline, mdiMicrowave, mdiMonitor, mdiNas, mdiPineTree, mdiPool, mdiPowerPlugOutline, mdiPrinter, mdiRadiator,
  mdiRobotVacuum, mdiServerNetwork, mdiShowerHead, mdiSoundbar, mdiSpeaker, mdiSprinkler, mdiStove, mdiTelevision, mdiToasterOven,
  mdiToilet, mdiTumbleDryer, mdiWashingMachine, mdiWaterBoiler,
} from "@mdi/js";

export type Kind = "power" | "water" | "gas";

/**
 * Words that name a kind of device, in English, French and German, with its icon. The first match wins, so the
 * more precise names come first ("water heater" before "heater", "computer screen" before "computer").
 */
const RULES: [RegExp, string][] = [
  [/water heater|chauffe[- ]?eau|ballon|eau chaude|hot water|boiler|chaudiere|warmwasser|kessel/, mdiWaterBoiler],
  [/heat ?pump|pompe a chaleur|\bpac\b|warmepumpe|t\.?one|unite exterieure|outdoor unit/, mdiHeatPumpOutline],
  [/dish ?washer|lave[- ]?vaisselle|spulmaschine|geschirr/, mdiDishwasher],
  [/washing machine|washer|lave[- ]?linge|waschmaschine/, mdiWashingMachine],
  [/dryer|seche[- ]?linge|trockner/, mdiTumbleDryer],
  [/towel|seche[- ]?serviette|handtuch/, mdiHeatingCoil],
  [/freezer|congelateur|gefrier/, mdiFridgeIndustrialOutline],
  [/fridge|refrigerat|frigo|kuhlschrank/, mdiFridgeOutline],
  [/micro[- ]?(wave|onde)|mikrowelle/, mdiMicrowave],
  [/induction|hob|cooktop|plaque|cuisiniere|stove|herd|kochfeld|gaziniere/, mdiStove],
  [/oven|\bfour\b|backofen/, mdiToasterOven],
  [/coffee|cafe|kaffee/, mdiCoffeeMaker],
  [/kettle|bouilloire|wasserkocher/, mdiKettle],
  [/charger|wallbox|borne|\bcar\b|voiture|vehicule|auto\b|ladestation/, mdiEvStation],
  [/network switch|switch reseau|baie|rack|router|routeur|box internet|\blan\b|netzwerk|server|serveur/, mdiServerNetwork],
  [/\bnas\b|storage|stockage/, mdiNas],
  [/nintendo|xbox|playstation|\bps[45]\b|console|gaming/, mdiGamepadVariantOutline],
  [/screen|monitor|ecran|bildschirm/, mdiMonitor],
  [/laptop|portable|notebook/, mdiLaptop],
  [/computer|ordinateur|\bpc\b|desktop|rechner/, mdiDesktopTowerMonitor],
  [/printer|imprimante|drucker/, mdiPrinter],
  [/\btv\b|tele|television|fernseher/, mdiTelevision],
  [/sound ?bar|barre de son/, mdiSoundbar],
  [/speaker|enceinte|caisson|subwoofer|lautsprecher|hifi|ampli/, mdiSpeaker],
  [/air ?condition|clim|klima/, mdiAirConditioner],
  [/radiator|radiateur|heater|chauffage|heizung/, mdiRadiator],
  [/\bfan\b|ventilat|\bvmc\b|lufter/, mdiFan],
  [/vacuum|aspirateur|robot|sauger/, mdiRobotVacuum],
  [/christmas|sapin|noel|weihnacht/, mdiPineTree],
  [/light|lumiere|eclairage|lampe|licht/, mdiLightbulbOutline],
  [/pool|piscine/, mdiPool],
  [/shower|douche|dusche/, mdiShowerHead],
  [/toilet|\bwc\b|chasse/, mdiToilet],
  [/bath|baignoire|badewanne/, mdiBathtub],
  [/garden|jardin|arrosage|irrigation|sprinkler|garten|outdoor tap|robinet exterieur/, mdiSprinkler],
];

const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** The icon of a consumer from its name, or a plug, a tap or a flame when the name says nothing. */
export function deviceIcon(name: string, kind: Kind = "power"): string {
  const n = plain(name);
  for (const [re, icon] of RULES) if (re.test(n)) return icon;
  return kind === "water" ? mdiFaucet : kind === "gas" ? mdiFire : mdiPowerPlugOutline;
}
