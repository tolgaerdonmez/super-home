// The settings show a change at once and save it; then the server part tells everyone, this page too, and that can be late.
// An earlier step of one's own that comes back must not undo the later ones.
export function echoes() {
  let sent = []; // oldest first
  const forget = (one) => { sent = sent.filter((other) => other !== one); };
  return {
    /** Saves `value`, shown already. One that never comes back (nothing new in it, or it failed) is forgotten soon after. */
    async save(value, call) {
      const one = { text: JSON.stringify(value) };
      sent.push(one);
      try { return await call(); } catch (error) { forget(one); throw error; } finally { setTimeout(() => forget(one), 5000); }
    },
    /** Whether `value` is an earlier step of one's own, with later ones still to come back. */
    isOld(value) {
      const text = JSON.stringify(value), at = sent.findIndex((one) => one.text === text);
      if (at < 0) return false;
      sent = sent.slice(at + 1);
      return sent.length > 0;
    },
  };
}
