// What the user chose for the figures: when they move, and who has which. The settings change it, the server part keeps it.
import { cast, DEFAULTS, isLook } from "./bots.js";
export const ACTIVITIES = ["off", "rare", "always"], SWITCHES = ["figures", "hover", "change", "chat"];
/** Whatever was saved, by an older version too. `looks`: "sign:color" by a superagent's folder. */
export function cleanFigures(raw) {
  const given = typeof raw === "object" && raw !== null ? raw : {}, looks = typeof given.looks === "object" && given.looks !== null ? given.looks : {};
  return {
    ...Object.fromEntries(SWITCHES.map((name) => [name, typeof given[name] === "boolean" ? given[name] : DEFAULTS[name]])),
    activity: ACTIVITIES.includes(given.activity) ? given.activity : DEFAULTS.activity,
    looks: Object.fromEntries(Object.entries(looks).filter(([, look]) => isLook(look))),
  };
}
/** A figure for everyone who has none yet. Once given it stays, whoever comes or changes later. */
export const withNew = (looks, names) => ({ ...looks, ...Object.fromEntries(cast(names, looks)) });
