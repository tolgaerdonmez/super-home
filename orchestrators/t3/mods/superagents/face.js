// The picture of a superagent: its figure, or its first letter in its colour while figures are switched off.
import { bot, changes, TURN } from "./bots.js";
const COLORS = ["#7c5cff", "#0d9488", "#d9622b", "#c9418a", "#2f7de1", "#8a7a1f"], PART = TURN / 3;
/** A superagent that rests while its workers work isn't asleep: it watches them. */
export const poseOf = (status, areWorking) => (status === "idle" && areWorking ? "watching" : status);
/** For one list or chat: `face` draws one superagent, `wake` asks for a new drawing when there is something to move or to stop. */
export function faces(refresh) {
  const isFresh = changes(4), wasFresh = changes(TURN / 1000);
  let end = 0, turn = 0, moves = false;
  const later = (ms) => { clearTimeout(end); end = setTimeout(refresh, ms); };
  return {
    /** Call it once for every superagent on every drawing, also for hidden ones, or a change is missed. */
    face({ id, status, look, name, title, index, settings, size, esc }) {
      const now = Date.now(), fresh = isFresh(id, status, now), rests = wasFresh(id, status, now);
      if (fresh && settings.change) later(4100);
      if (!settings.figures) return `<b class="face" data-of="${esc(name)}" style="background:${COLORS[index % COLORS.length]}">${esc([...title.trim()][0]?.toUpperCase() ?? "?")}</b>`;
      if (status === "working" || status === "waiting-for-you" || status === "watching") moves = true;
      // Now and then: a third of them at a time, so the list doesn't twitch in step, and none right after a change, or one switched off would move all the same.
      const activity = settings.activity === "rare" && (rests || Math.floor(now / PART) % 3 !== index % 3) ? "off" : settings.activity;
      return `<span class="figure" data-of="${esc(name)}">${bot(look ?? name, status, { size, fresh, now, settings: { ...settings, activity } })}</span>`;
    },
    /** After every drawing. Asks again when the next third has its turn, and only while somebody could move. */
    wake(settings) {
      clearTimeout(turn);
      if (settings.figures && settings.activity === "rare" && moves) turn = setTimeout(refresh, PART - (Date.now() % PART) + 20);
      moves = false;
    },
  };
}
