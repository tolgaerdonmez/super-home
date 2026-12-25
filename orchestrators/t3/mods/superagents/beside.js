// The superagent's figure beside its latest answer in its own chat.
import { faces, poseOf } from "./face.js";
import { cleanFigures } from "./figures.js";

const { face, wake } = faces(() => t3.refresh());
/** The superagents whose workers work, by thread. This place hears of the open chat only. */
let teams = [], busy = [], settings = cleanFigures(null);
export default {
  beside(thread) {
    const index = teams.findIndex((team) => team.lead === thread.threadId);
    if (index < 0 || !settings.figures || !settings.chat) return null;
    const html = face({ id: thread.id, status: poseOf(thread.status, busy.includes(thread.threadId)), look: settings.looks[teams[index].name], name: teams[index].name, title: thread.title, index, settings, size: 30, esc: String });
    wake(settings);
    return html;
  },
};
t3.on("figures", (next) => { settings = cleanFigures(next); t3.refresh(); });
t3.on("busy", (next) => { busy = next; t3.refresh(); });
t3.on("teams", (next) => { teams = next; t3.refresh(); });
