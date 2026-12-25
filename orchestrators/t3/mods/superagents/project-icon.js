// A project's sign on the page, as T3 Code draws it: the one the user chose, else the picture in its folder, else two letters in a color that follows from its name.
/** T3 Code's colors for them, light and dark. The order decides who gets which. */
const COLORS = {
  gray: ["oklch(44.6% 0.03 256.802)", "oklch(70.7% 0.022 261.325)"], red: ["oklch(57.7% 0.245 27.325)", "oklch(70.4% 0.191 22.216)"], orange: ["oklch(64.6% 0.222 41.116)", "oklch(75% 0.183 55.934)"],
  amber: ["oklch(66.6% 0.179 58.318)", "oklch(82.8% 0.189 84.429)"], yellow: ["oklch(68.1% 0.162 75.834)", "oklch(85.2% 0.199 91.936)"], lime: ["oklch(64.8% 0.2 131.684)", "oklch(84.1% 0.238 128.85)"],
  green: ["oklch(62.7% 0.194 149.214)", "oklch(79.2% 0.209 151.711)"], emerald: ["oklch(59.6% 0.145 163.225)", "oklch(76.5% 0.177 163.223)"], teal: ["oklch(60% 0.118 184.704)", "oklch(77.7% 0.152 181.912)"],
  cyan: ["oklch(60.9% 0.126 221.723)", "oklch(78.9% 0.154 211.53)"], sky: ["oklch(58.8% 0.158 241.966)", "oklch(74.6% 0.16 232.661)"], blue: ["oklch(54.6% 0.245 262.881)", "oklch(70.7% 0.165 254.624)"],
  indigo: ["oklch(51.1% 0.262 276.966)", "oklch(67.3% 0.182 276.935)"], violet: ["oklch(54.1% 0.281 293.009)", "oklch(70.2% 0.183 293.541)"], purple: ["oklch(55.8% 0.288 302.321)", "oklch(71.4% 0.203 305.504)"],
  fuchsia: ["oklch(59.1% 0.293 322.896)", "oklch(74% 0.238 322.16)"], pink: ["oklch(59.2% 0.249 0.584)", "oklch(71.8% 0.202 349.761)"], rose: ["oklch(58.6% 0.253 17.585)", "oklch(71.2% 0.194 13.428)"],
};
/** As projectMonogram.ts and projectIdentity.ts in T3 Code do it, for names in letters like ours. */
export function lettersOf(name) {
  const words = name.normalize("NFKC").trim().match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu) ?? [], letters = [...(words[0] ?? "")];
  if (letters.length === 0) return "PR";
  const second = letters.slice(1).find((one) => /\p{N}/u.test(one)) ?? (words.length > 1 ? [...words.at(-1)][0] : letters.at(-1)) ?? letters[0];
  return `${[...letters[0].toUpperCase()][0]}${[...second.toUpperCase()][0]}`;
}
export function colorOf(name) {
  const all = Object.keys(COLORS);
  let index = 0;
  for (const letter of name.normalize("NFKC").trim().toLocaleLowerCase("en-US") || "project") index = (index * 31 + letter.codePointAt(0)) % all.length;
  return all[index];
}
/** `picture`: where the one in the project's folder comes from, asked for only when it is needed. */
export function projectIcon({ project, icon }, picture) {
  const box = document.createElement("span"), name = project ?? "", tile = (text, color) => { const [light, dark] = COLORS[color] ?? COLORS.gray; box.textContent = text; box.style.setProperty("--sign", `light-dark(${light}, ${dark})`); };
  if (icon?.kind === "emoji") { box.className = "emoji"; box.textContent = icon.emoji; return box; }
  if (icon?.kind === "monogram") tile(icon.text, icon.color); else tile(lettersOf(name), icon?.color ?? colorOf(name));
  if (icon) return box;
  void picture().then((src) => { if (!src) return; const image = new Image(); image.alt = ""; image.onload = () => { box.className = "picture"; box.replaceChildren(image); }; image.src = src; });
  return box;
}
