// Who may open the page through `tailscale serve`: the owner of this Mac, on their own devices.
export const TAILNET_PORT = 8450;
export type Tailnet = { host: string; login: string };

// The page may be started without the usual PATH.
const command = Bun.which("tailscale", { PATH: `${process.env.PATH ?? ""}:/usr/local/bin:/opt/homebrew/bin:/run/current-system/sw/bin` }) ?? "tailscale";

async function look(): Promise<Tailnet | null> {
  try {
    const run = Bun.spawn([command, "status", "--json"], { stdout: "pipe", stderr: "ignore", timeout: 5000 });
    const { Self, User } = await new Response(run.stdout).json() as any;
    const login = User?.[Self.UserID]?.LoginName;
    return Self.DNSName && login ? { host: `${Self.DNSName.replace(/\.$/, "")}:${TAILNET_PORT}`, login } : null;
  } catch { return null; }
}

let known: { at: number; value: Promise<Tailnet | null> } | null = null;
/** Looked up when a request from the tailnet comes in, and kept for a minute. */
export function tailnet(): Promise<Tailnet | null> {
  if (!known || Date.now() - known.at > 60_000) known = { at: Date.now(), value: look() };
  return known.value;
}
