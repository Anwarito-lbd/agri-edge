import type { Lang } from "./i18n";

/**
 * Words that arrive in the station's data rather than from our own dictionary: short codes
 * (`soil_moisture`) and the sentences of the demo data. `stationWord` shows a code without its
 * underscores and, in French, translates what it knows. Anything else, such as an operator's
 * own field name, is shown as it came.
 */
const FR: Record<string, string> = {
  // codes
  sand: "sable", loamy_sand: "sable loameux", sandy_loam: "loam sableux", loam: "loam", silt_loam: "loam limoneux",
  silt: "limon", silty_clay_loam: "loam limono-argileux", silty_clay: "argile limoneuse", clay: "argile",
  canola: "canola", spring_wheat: "blé de printemps", potato: "pomme de terre",
  soil_moisture: "humidité du sol", weather: "météo", device: "appareil",
  weather_station: "station météo", soil_probe: "sonde de sol",
  irrigation: "irrigation", scouting: "dépistage", data: "données", disease: "maladie", spray: "pulvérisation",
  low: "faible", medium: "moyenne", high: "élevée",
  OK: "OK", LOW_BATTERY: "batterie faible", OFFLINE: "hors ligne", SAMPLE: "exemple",
  // map descriptions (lib/map-layers.ts)
  detection: "détection", "Weaker growth": "Croissance plus faible",
  "Still there": "Toujours là", "Not seen before": "Pas vue avant",
  "There now, not photographed before": "Là maintenant, non photographiée avant",
  "Not seen again": "Pas revue", "Not photographed again": "Non rephotographiée",
  "Patch to check": "Zone à vérifier",
  // weather page
  hour: "heure", day: "jour",
  "Raw observations stored separately from aggregates": "Les observations brutes sont conservées à part des résumés",
  // lib/ops-api.ts and the proxy
  "fetch failed": "la station n’a pas répondu",
  "the station sent an answer this page cannot read": "la station a envoyé une réponse que cette page ne peut pas lire",
  // demo data (lib/ops-demo.ts)
  "Demo field A (canola)": "Champ de démo A (canola)",
  "Demo field B (spring wheat)": "Champ de démo B (blé de printemps)",
  "Demo field C (potato)": "Champ de démo C (pomme de terre)",
  "Demo zone A1": "Zone de démo A1",
  "Demo weather station": "Station météo de démo",
  "Demo soil probe A": "Sonde de sol de démo A",
  "Demo soil probe B": "Sonde de sol de démo B",
  "Demo soil probe C": "Sonde de sol de démo C",
  "demo user": "utilisateur de démo",
  // the phone page's sample flight (lib/demo-geo.ts)
  "Weed cluster": "Foyer de mauvaises herbes", "Kochia candidate": "Kochia possible", "Sheep group": "Groupe de moutons",
  "Sheep outlier": "Mouton isolé", "Low vigour zone": "Zone peu vigoureuse",
  "Soil moisture trending low at 20 cm (sample)": "Humidité du sol en baisse à 20 cm (exemple)",
  "Sample alert from the simulated station.": "Alerte d’exemple de la station simulée.",
  "Wind picked up at the weather station (sample)": "Le vent s’est levé à la station météo (exemple)",
  "Sample alert; already acknowledged.": "Alerte d’exemple, déjà prise en compte.",
  "Probe C battery low (sample)": "Batterie faible sur la sonde C (exemple)",
  "Sample alert; escalated in the simulation.": "Alerte d’exemple, escaladée dans la simulation.",
  "weed cluster (sample)": "foyer de mauvaises herbes (exemple)",
  "weed candidate (sample)": "mauvaise herbe possible (exemple)",
  "herbicide (sample)": "herbicide (exemple)",
  "nitrogen (sample)": "azote (exemple)",
  "Sample prescription. Nothing is sent to any machine.": "Prescription d’exemple. Rien n’est envoyé à une machine.",
  "No treatment zone has been validated locally (sample).": "Aucune zone de traitement n’a été validée localement (exemple).",
  "Sample prescription that fails closed.": "Prescription d’exemple, refusée par défaut.",
  "Soil moisture is trending low (sample)": "L’humidité du sol est en baisse (exemple)",
  "Check the probe and the soil before the next irrigation window.": "Vérifiez la sonde et le sol avant la prochaine période d’irrigation.",
  "The simulated probe shows lower moisture at 20 cm than the other fields.": "La sonde simulée indique moins d’humidité à 20 cm que dans les autres champs.",
  "No rainfall forecast in the demo": "Aucune prévision de pluie dans la démo",
  "No irrigation records": "Aucun registre d’irrigation",
  "made-up demo data": "données de démo inventées",
  "Walk the flagged patch (sample)": "Aller voir la zone signalée (exemple)",
  "Scout the highlighted patch on the map and record what you see.": "Inspectez la zone en évidence sur la carte et notez ce que vous voyez.",
  "A simulated satellite layer flags a declining patch.": "Une couche satellite simulée signale une zone en déclin.",
  "No ground truth": "Aucune vérification au sol",
  "No imagery of the patch from the aircraft": "Aucune image de la zone prise par l’aéronef",
  "Check the spot-spray map (sample)": "Vérifier la carte de pulvérisation localisée (exemple)",
  "Have an agronomist check the marked squares before anything is approved.": "Faites vérifier les carrés marqués par un agronome avant toute approbation.",
  "The simulated flight marked three weeds in this field.": "Le vol simulé a repéré trois mauvaises herbes dans ce champ.",
  "No wind reading taken at the field": "Aucune mesure du vent prise au champ",
  "stub, not computed in the demo": "ébauche, non calculée dans la démo",
  // growth stage not known, or season over (agri_edge/agronomy)
  "The growth stage is not known, so stage, irrigation and disease advice is held back. Check the stage in the field.":
    "Le stade de croissance n’est pas connu : aucun conseil sur le stade, l’irrigation ou les maladies n’est donné. Vérifiez le stade au champ.",
  "Frost is likely, but the growth stage is not known, so damage cannot be judged. Check the stage and the low spots of the field.":
    "Du gel est probable, mais le stade de croissance n’est pas connu : les dommages ne peuvent pas être évalués. Vérifiez le stade et les creux du champ.",
  "growth stage": "stade de croissance",
  "No frost, disease or irrigation advice is given for a finished crop. After harvest, enter the next crop and its seeding date.":
    "Aucun conseil sur le gel, les maladies ou l’irrigation n’est donné pour une culture terminée. Après la récolte, entrez la prochaine culture et sa date de semis.",
  "harvest date; confirm in the field that the crop is ripe or harvested":
    "date de récolte ; confirmez au champ que la culture est mûre ou récoltée",
};

/** Station sentences with a number or a crop name in them. */
const FR_WITH_VALUES: [RegExp, (...found: string[]) => string][] = [
  [/^(Canola|Spring wheat|Potato): season over$/, (crop) =>
    `${{ Canola: "Canola", "Spring wheat": "Blé de printemps", Potato: "Pomme de terre" }[crop]} : saison terminée`],
  [/^(\d+) days of weather missing since seeding$/, (n) => `${n} jours de météo manquants depuis le semis`],
  [/^Weather covers (\d+) of (\d+) days since seeding\.$/, (n, all) =>
    `La météo couvre ${n} des ${all} jours depuis le semis.`],
  [/^Seeded (\d+) days ago, longer than this crop's season\.$/, (n) =>
    `Semé il y a ${n} jours, soit plus que la saison de cette culture.`],
  [/^(\d+) growing degree days \(base (\d+) C\) since seeding on ([\d-]+)\.$/, (n, base, day) =>
    `${n} degrés-jours de croissance (base ${base} °C) depuis le semis du ${day}.`],
  [/^The growth stage is not known\. Damage is likely at any stage at about (-?[\d.]+) C\.$/, (t) =>
    `Le stade de croissance n’est pas connu. Des dommages sont probables à tout stade à environ ${t.replace(".", ",")} °C.`],
];

export function stationWord(lang: Lang, text: string): string {
  const demo = /^demo-field-([a-z])$/.exec(text); // the demo data's field ids
  if (demo) return `${lang === "fr" ? "Champ" : "Field"} ${demo[1].toUpperCase()}`;
  if (lang === "fr" && Object.hasOwn(FR, text)) return FR[text];
  if (lang === "fr") {
    for (const [pattern, french] of FR_WITH_VALUES) {
      const found = pattern.exec(text);
      if (found) return french(...found.slice(1));
    }
  }
  return /^[A-Za-z]+(_[A-Za-z]+)+$/.test(text) ? text.replace(/_/g, " ").toLowerCase() : text;
}
