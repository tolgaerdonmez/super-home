// The items' icons, by the names of @base.css.
const NAMES = { logo: "image", title: "type", state: "circle-dashed", time: "clock", harness: "cpu", device: "laptop", model: "box", project: "folder", branch: "git-branch", count: "bot", waiting: "circle-help", plus: "plus", grip: "grip-vertical", down: "chevron-down" };
export const icon = (name) => Object.assign(document.createElement("i"), { className: `icon-${NAMES[name]}` });
