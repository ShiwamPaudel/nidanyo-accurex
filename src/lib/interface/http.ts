import "server-only";
import { NextResponse } from "next/server";
import { authenticateBridge } from "@/lib/interface/core";

type Bridge = NonNullable<Awaited<ReturnType<typeof authenticateBridge>>>;

const NO_STORE = { "cache-control": "no-store" };

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: NO_STORE });

/** Wrap a bridge endpoint: bearer-key auth, JSON errors, never cached. */
export function bridgeRoute(handler: (req: Request, bridge: Bridge) => Promise<Response>) {
  return async (req: Request) => {
    const bridge = await authenticateBridge(req);
    if (!bridge) return json({ ok: false, error: "Invalid or revoked bridge key" }, 401);
    try {
      return await handler(req, bridge);
    } catch (e) {
      console.error("[interface]", e);
      return json({ ok: false, error: e instanceof Error ? e.message : "Server error" }, 500);
    }
  };
}

export async function readJson<T>(req: Request): Promise<T | null> {
  try {
    return (await req.json()) as T;
  } catch {
    return null;
  }
}
