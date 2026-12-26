/**
 * English / French strings for the farmer-facing and ops screens.
 *
 * Canada is bilingual, and a Quebec or Manitoba francophone farm should not
 * have to run its operation in its second language. Every English key must
 * have a French one; tests/i18n.test.ts fails otherwise. `{name}` placeholders
 * are filled by `translate`.
 *
 * The dictionary is split across six files to keep each readable: this one
 * (login, recommendations, alerts, fields, prescriptions, map), i18n-ops.ts
 * (overview, live, weather, sensors), i18n-site.ts (header, footer, shared site strings)
 * i18n-pages.ts (product, vision, about, pricing, evidence, phone, test flight), i18n-plan.ts (field planner) and
 * i18n-design.ts (the design v2 strings, keys "d.k…").
 */

import { designEn, designFr } from "@/lib/i18n-design";
import { opsEn, opsFr } from "@/lib/i18n-ops";
import { pagesEn, pagesFr } from "@/lib/i18n-pages";
import { planEn, planFr } from "@/lib/i18n-plan";
import { whyEn, whyFr } from "@/lib/i18n-why";
import { siteEn, siteFr } from "@/lib/i18n-site";

export type Lang = "en" | "fr";
export const LANGS: Lang[] = ["en", "fr"];
export const LANG_COOKIE = "lang";

const coreEn = {
  "lang.toggle": "Français",
  "lang.name": "English",

  "nav.overview": "Overview",
  "nav.recommendations": "Recommendations",
  "nav.map": "Map",
  "nav.fields": "Fields",
  "nav.prescriptions": "Prescriptions",
  "nav.live": "Live",
  "nav.weather": "Weather",
  "nav.sensors": "Sensors",
  "nav.alerts": "Alerts",

  "shell.title": "Operations Station",
  "shell.subtitle": "weather · soil · alerts · recommendations · map",
  "shell.simulation": "SIMULATION — synthetic demo data. Not live farm telemetry.",
  "shell.demo": "DEMO MODE — simulated sample data, no live farm connected.",
  "shell.live": "This prototype has not been checked on a real farm.",
  "shell.head.live": "CONNECTED: showing what your station received",
  "shell.head.cached": "SAVED DATA: not up to date",
  "shell.head.offline": "NO CONNECTION to your station",
  "shell.exit": "Leave the station",
  "shell.noControl": "This station cannot control an aircraft.",
  "shell.unreachable": "Ops station unreachable — nothing shown here is invented.",
  "shell.offlineCached": "Offline — showing data saved at {time}. Changes cannot be sent until the connection is back.",
  "shell.loggedInAs": "{name} · {role}",
  "shell.logout": "Log out",
  "shell.login": "Log in",

  "common.refresh": "Refresh",
  "common.loading": "Loading…",
  "common.none": "Nothing yet.",
  "common.error": "Something went wrong: {error}",
  "common.forbidden": "Your role cannot do this ({error}).",
  "common.save": "Save",
  "common.demo": "demo",

  "login.title": "Log in",
  "login.username": "Username",
  "login.password": "Password",
  "login.submit": "Log in",
  "login.failed": "Wrong username or password.",
  "login.locked": "Too many attempts. Wait a minute and try again.",
  "login.unreachable": "The ops station cannot be reached.",
  "login.note": "Accounts are created on the ops station by its administrator.",

  "rec.title": "Recommendations",
  "rec.intro": "Decision support, not decisions. Each item says why, what it could not see, and what its data rests on.",
  "rec.p1": "Act now",
  "rec.p2": "This week",
  "rec.p3": "For information",
  "rec.why": "Why",
  "rec.notKnown": "Not known",
  "rec.confidence": "Confidence: {level}",
  "rec.sources": "Data: {sources}",
  "rec.empty": "No recommendations. Add a field with its crop, seeding date and soil to get them.",
  "rec.showOnMap": "Show on map",

  "alerts.title": "Alerts",
  "alerts.severity": "Severity",
  "alerts.alert": "Alert",
  "alerts.state": "State",
  "alerts.category": "Category",
  "alerts.action": "Action",
  "alerts.ack": "Acknowledge",
  "alerts.resolve": "Resolve",
  "alerts.escalate": "Escalate",
  "alerts.done": "{action}: {id}",
  "alerts.by": "by {name}",
  "alerts.empty": "No alerts.",

  "fields.title": "Fields",
  "fields.intro": "Each field's crop, seeding date and soil drive its water balance, growth stage and disease risk.",
  "fields.id": "Field ID",
  "fields.name": "Name",
  "fields.crop": "Crop",
  "fields.seeded": "Seeded",
  "fields.soil": "Soil",
  "fields.lat": "Latitude",
  "fields.lon": "Longitude",
  "fields.irrigated": "Irrigated",
  "fields.boundary": "Field planner link or GeoJSON polygon",
  "fields.boundaryTitle": "Field boundary (optional)",
  "fields.boundaryWhy": "Satellite images and prescriptions need it.",
  "fields.file": "Boundary file",
  "fields.fileHelp": "KML, zipped shapefile or GeoJSON, up to 3 MB. You see the outline before anything is saved.",
  "fields.reading": "Reading {file}…",
  "fields.outlineN": "Outline {n}",
  "fields.chooseOutline": "This file has {n} outlines. Choose the one for this field:",
  "fields.area": "{name}: {ha} ha ({ac} acres)",
  "fields.mapLabel": "Map of the chosen outline",
  "fields.checkMap": "Check that the outline sits on your field. Latitude and longitude are set to its centre.",
  "fields.converted": "Converted from {crs} to WGS84.",
  "fields.noPrj": "The shapefile has no .prj file, so its coordinates were read as WGS84 degrees. Check the position on the map.",
  "fields.skipped": "Outlines that cannot be used: {n}",
  "fields.removeOutline": "Remove this outline",
  "fields.paste": "Paste a planner link or GeoJSON instead",
  "fields.err.type": "Use a .kml, .zip (shapefile) or .geojson file. Save a .kmz as .kml, and zip a .shp together with its .shx, .dbf and .prj files.",
  "fields.err.tooLarge": "This file is larger than 3 MB. Export only the fields you need.",
  "fields.err.zipTooBig": "This zip unpacks to more than 20 MB. Zip only the shapefile.",
  "fields.err.unsafeZip": "This zip cannot be opened safely (unsafe file names, a password, too many files or an unusual compression). Zip the shapefile again.",
  "fields.err.noShapefile": "There is no .shp file in this zip.",
  "fields.err.damaged": "This file is damaged, or it is not what its name says. Export it again.",
  "fields.err.doctype": "This KML contains a DOCTYPE, which is not accepted. Export it again from your farm software.",
  "fields.err.crs": "This file’s coordinate system is not supported. Export it again in WGS84 (latitude/longitude).",
  "fields.err.missingPrj": "The shapefile has no .prj file and its coordinates are not degrees. Add the .prj to the zip, or export in WGS84.",
  "fields.err.noPolygon": "No field outline (polygon) was found. Points and lines cannot be used as a boundary.",
  "fields.err.tooComplex": "The outline has too many points or parts. Simplify it (5,000 points per field at most), or export fewer fields.",
  "fields.err.tooFewPoints": "The outline needs at least three different points.",
  "fields.err.outOfRange": "The coordinates are not valid latitudes and longitudes. They may be swapped.",
  "fields.err.crosses": "The outline crosses or touches itself, or an excluded area is not inside it. Fix it in your farm software and export again.",
  "fields.err.tooSmall": "The outline is smaller than 0.05 ha.",
  "fields.err.tooLargeArea": "The outline is larger than 2,000 ha.",
  "fields.err.demo": "Demo mode is read-only: files cannot be read here and nothing is saved.",
  "fields.badBoundary": "That outline is not a planner link or valid GeoJSON.",
  "fields.openPlanner": "Draw it in the field planner",
  "fields.add": "Add or update field",
  "fields.saved": "Saved {id}.",
  "fields.empty": "No fields yet.",
  "fields.satellite": "Satellite",
  "fields.refresh": "Refresh satellite",
  "fields.refreshStarted": "Satellite update started for {id}.",

  "rx.title": "Prescriptions",
  "rx.intro": "Maps your sprayer or spreader loads. Built from detections (spot spray) or satellite zones (variable rate); approved by an agronomist with a measured wind; then downloaded.",
  "rx.build": "Build",
  "rx.source": "Source",
  "rx.sourceDetections": "Detections (spot spray)",
  "rx.sourceSatellite": "Satellite zones (variable rate)",
  "rx.rate": "Rate",
  "rx.rates": "Rates by zone, low to high value (comma-separated)",
  "rx.product": "Product",
  "rx.unit": "Unit",
  "rx.field": "Field",
  "rx.cellsOn": "Squares to spray",
  "rx.treated": "Area (ha)",
  "rx.total": "Total product",
  "rx.status": "Status",
  "rx.validated": "Ready to approve",
  "rx.notValidated": "Cannot be approved yet",
  "rx.approved": "Approved by {name}",
  "rx.wind": "Measured wind now (m/s)",
  "rx.approve": "Approve",
  "rx.download": "Download",
  "rx.issues": "Why it cannot be approved",
  "rx.empty": "No prescriptions yet.",

  "map.title": "Map",
  "map.layers": "Layers",
  "map.fields": "Fields",
  "map.detections": "Detections",
  "map.satellite": "Satellite: declining patches",
  "map.prescription": "Prescription",
  "map.list": "Features on the map (list view)",
  "map.selectField": "Field for satellite layer",
  "map.tilesDown": "Basemap tiles could not be loaded. Features are shown on a plain background.",

  "offline.title": "You are offline",
  "offline.body": "The last data this device saved is shown. Anything you change is not sent until the connection is back.",
} as const;

/** Every English string: the screens people work in, the ops pages, and the public site. */
export const en = { ...coreEn, ...opsEn, ...siteEn, ...pagesEn, ...planEn, ...whyEn, ...designEn } as const;

export type Key = keyof typeof en;

const coreFr: Record<keyof typeof coreEn, string> = {
  "lang.toggle": "English",
  "lang.name": "Français",

  "nav.overview": "Aperçu",
  "nav.recommendations": "Recommandations",
  "nav.map": "Carte",
  "nav.fields": "Champs",
  "nav.prescriptions": "Prescriptions",
  "nav.live": "Direct",
  "nav.weather": "Météo",
  "nav.sensors": "Capteurs",
  "nav.alerts": "Alertes",

  "shell.title": "Poste d’exploitation",
  "shell.subtitle": "météo · sol · alertes · recommandations · carte",
  "shell.simulation": "SIMULATION — données de démonstration synthétiques. Pas la télémétrie réelle de la ferme.",
  "shell.demo": "MODE DÉMO — données d’exemple simulées, aucune ferme réelle n’est connectée.",
  "shell.live": "Ce prototype n’a pas été vérifié dans une vraie ferme.",
  "shell.head.live": "CONNECTÉ : voici ce que votre poste a reçu",
  "shell.head.cached": "DONNÉES ENREGISTRÉES : pas à jour",
  "shell.head.offline": "AUCUNE CONNEXION avec votre poste",
  "shell.exit": "Quitter le poste",
  "shell.noControl": "Ce poste ne peut pas commander un aéronef.",
  "shell.unreachable": "Poste d’exploitation injoignable — rien de ce qui est affiché n’est inventé.",
  "shell.offlineCached": "Hors ligne — données enregistrées à {time}. Les modifications ne peuvent pas être envoyées avant le retour de la connexion.",
  "shell.loggedInAs": "{name} · {role}",
  "shell.logout": "Se déconnecter",
  "shell.login": "Se connecter",

  "common.refresh": "Actualiser",
  "common.loading": "Chargement…",
  "common.none": "Rien pour l’instant.",
  "common.error": "Un problème est survenu : {error}",
  "common.forbidden": "Votre rôle ne permet pas cette action ({error}).",
  "common.save": "Enregistrer",
  "common.demo": "démo",

  "login.title": "Connexion",
  "login.username": "Nom d’utilisateur",
  "login.password": "Mot de passe",
  "login.submit": "Se connecter",
  "login.failed": "Nom d’utilisateur ou mot de passe incorrect.",
  "login.locked": "Trop de tentatives. Attendez une minute puis réessayez.",
  "login.unreachable": "Le poste d’exploitation est injoignable.",
  "login.note": "Les comptes sont créés sur le poste d’exploitation par son administrateur.",

  "rec.title": "Recommandations",
  "rec.intro": "Aide à la décision, pas des décisions. Chaque élément indique pourquoi, ce qu’il n’a pas pu voir et sur quelles données il repose.",
  "rec.p1": "À faire maintenant",
  "rec.p2": "Cette semaine",
  "rec.p3": "Pour information",
  "rec.why": "Pourquoi",
  "rec.notKnown": "Inconnu",
  "rec.confidence": "Confiance : {level}",
  "rec.sources": "Données : {sources}",
  "rec.empty": "Aucune recommandation. Ajoutez un champ avec sa culture, sa date de semis et son sol pour en obtenir.",
  "rec.showOnMap": "Voir sur la carte",

  "alerts.title": "Alertes",
  "alerts.severity": "Gravité",
  "alerts.alert": "Alerte",
  "alerts.state": "État",
  "alerts.category": "Catégorie",
  "alerts.action": "Action",
  "alerts.ack": "Prendre en charge",
  "alerts.resolve": "Résoudre",
  "alerts.escalate": "Escalader",
  "alerts.done": "{action} : {id}",
  "alerts.by": "par {name}",
  "alerts.empty": "Aucune alerte.",

  "fields.title": "Champs",
  "fields.intro": "La culture, la date de semis et le sol de chaque champ déterminent son bilan hydrique, son stade de croissance et son risque de maladie.",
  "fields.id": "Identifiant du champ",
  "fields.name": "Nom",
  "fields.crop": "Culture",
  "fields.seeded": "Semé le",
  "fields.soil": "Sol",
  "fields.lat": "Latitude",
  "fields.lon": "Longitude",
  "fields.irrigated": "Irrigué",
  "fields.boundary": "Lien du planificateur ou polygone GeoJSON",
  "fields.boundaryTitle": "Limite du champ (facultatif)",
  "fields.boundaryWhy": "Requise pour les images satellite et les prescriptions.",
  "fields.file": "Fichier de limite",
  "fields.fileHelp": "KML, shapefile compressé (.zip) ou GeoJSON, jusqu’à 3 Mo. Vous voyez le contour avant tout enregistrement.",
  "fields.reading": "Lecture de {file}…",
  "fields.outlineN": "Contour {n}",
  "fields.chooseOutline": "Ce fichier contient {n} contours. Choisissez celui de ce champ :",
  "fields.area": "{name} : {ha} ha ({ac} acres)",
  "fields.mapLabel": "Carte du contour choisi",
  "fields.checkMap": "Vérifiez que le contour correspond à votre champ. La latitude et la longitude sont celles de son centre.",
  "fields.converted": "Converti de {crs} vers WGS84.",
  "fields.noPrj": "Le shapefile n’a pas de fichier .prj; ses coordonnées ont été lues comme des degrés WGS84. Vérifiez la position sur la carte.",
  "fields.skipped": "Contours inutilisables : {n}",
  "fields.removeOutline": "Retirer ce contour",
  "fields.paste": "Coller un lien du planificateur ou du GeoJSON à la place",
  "fields.err.type": "Utilisez un fichier .kml, .zip (shapefile) ou .geojson. Enregistrez un .kmz en .kml, et compressez un .shp avec ses fichiers .shx, .dbf et .prj.",
  "fields.err.tooLarge": "Ce fichier dépasse 3 Mo. Exportez seulement les champs nécessaires.",
  "fields.err.zipTooBig": "Ce zip dépasse 20 Mo une fois décompressé. Compressez seulement le shapefile.",
  "fields.err.unsafeZip": "Ce zip ne peut pas être ouvert en toute sécurité (noms de fichiers dangereux, mot de passe, trop de fichiers ou compression inhabituelle). Compressez de nouveau le shapefile.",
  "fields.err.noShapefile": "Ce zip ne contient aucun fichier .shp.",
  "fields.err.damaged": "Ce fichier est endommagé ou ne correspond pas à son nom. Exportez-le de nouveau.",
  "fields.err.doctype": "Ce KML contient un DOCTYPE, ce qui n’est pas accepté. Exportez-le de nouveau depuis votre logiciel agricole.",
  "fields.err.crs": "Le système de coordonnées de ce fichier n’est pas pris en charge. Exportez-le de nouveau en WGS84 (latitude/longitude).",
  "fields.err.missingPrj": "Le shapefile n’a pas de fichier .prj et ses coordonnées ne sont pas des degrés. Ajoutez le .prj au zip, ou exportez en WGS84.",
  "fields.err.noPolygon": "Aucun contour de champ (polygone) n’a été trouvé. Des points ou des lignes ne peuvent pas servir de limite.",
  "fields.err.tooComplex": "Le contour a trop de points ou de parties. Simplifiez-le (5 000 points par champ au plus) ou exportez moins de champs.",
  "fields.err.tooFewPoints": "Le contour doit avoir au moins trois points différents.",
  "fields.err.outOfRange": "Les coordonnées ne sont pas des latitudes et longitudes valides. Elles sont peut-être inversées.",
  "fields.err.crosses": "Le contour se croise ou se touche, ou une zone exclue n’est pas à l’intérieur. Corrigez-le dans votre logiciel agricole et exportez-le de nouveau.",
  "fields.err.tooSmall": "Le contour fait moins de 0,05 ha.",
  "fields.err.tooLargeArea": "Le contour fait plus de 2 000 ha.",
  "fields.err.demo": "Le mode démo est en lecture seule : aucun fichier ne peut être lu ici et rien n’est enregistré.",
  "fields.badBoundary": "Ce contour n’est ni un lien du planificateur ni du GeoJSON valide.",
  "fields.openPlanner": "Le tracer dans le planificateur",
  "fields.add": "Ajouter ou modifier le champ",
  "fields.saved": "{id} enregistré.",
  "fields.empty": "Aucun champ pour l’instant.",
  "fields.satellite": "Satellite",
  "fields.refresh": "Actualiser le satellite",
  "fields.refreshStarted": "Mise à jour satellite lancée pour {id}.",

  "rx.title": "Prescriptions",
  "rx.intro": "Cartes que votre pulvérisateur ou épandeur charge. Construites à partir des détections (pulvérisation localisée) ou des zones satellite (dose variable); approuvées par un agronome avec un vent mesuré; puis téléchargées.",
  "rx.build": "Construire",
  "rx.source": "Source",
  "rx.sourceDetections": "Détections (pulvérisation localisée)",
  "rx.sourceSatellite": "Zones satellite (dose variable)",
  "rx.rate": "Dose",
  "rx.rates": "Doses par zone, de la valeur la plus basse à la plus haute (séparées par des virgules)",
  "rx.product": "Produit",
  "rx.unit": "Unité",
  "rx.field": "Champ",
  "rx.cellsOn": "Carrés à pulvériser",
  "rx.treated": "Surface (ha)",
  "rx.total": "Produit total",
  "rx.status": "Statut",
  "rx.validated": "Prête à approuver",
  "rx.notValidated": "Ne peut pas encore être approuvée",
  "rx.approved": "Approuvée par {name}",
  "rx.wind": "Vent mesuré maintenant (m/s)",
  "rx.approve": "Approuver",
  "rx.download": "Télécharger",
  "rx.issues": "Pourquoi elle ne peut pas être approuvée",
  "rx.empty": "Aucune prescription pour l’instant.",

  "map.title": "Carte",
  "map.layers": "Couches",
  "map.fields": "Champs",
  "map.detections": "Détections",
  "map.satellite": "Satellite : zones en déclin",
  "map.prescription": "Prescription",
  "map.list": "Éléments sur la carte (vue en liste)",
  "map.selectField": "Champ pour la couche satellite",
  "map.tilesDown": "Les tuiles du fond de carte n’ont pas pu être chargées. Les éléments sont affichés sur un fond uni.",

  "offline.title": "Vous êtes hors ligne",
  "offline.body": "Les dernières données enregistrées sur cet appareil sont affichées. Rien de ce que vous modifiez n’est envoyé avant le retour de la connexion.",
};

export const fr: Record<Key, string> = { ...coreFr, ...opsFr, ...siteFr, ...pagesFr, ...planFr, ...whyFr, ...designFr };

const DICTS: Record<Lang, Record<Key, string>> = { en, fr };

export function translate(lang: Lang, key: Key, vars?: Record<string, string | number>): string {
  const s = DICTS[lang][key] ?? en[key];
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s;
}

export function parseLang(value: string | undefined | null): Lang | undefined {
  return value === "fr" || value === "en" ? value : undefined;
}

/** A station's timestamp as a date to read, in the reader's own time zone. Anything else is shown as it came. */
export function readableTime(lang: Lang, ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString(lang === "fr" ? "fr-CA" : "en-CA", { dateStyle: "medium", timeStyle: "short" });
}
