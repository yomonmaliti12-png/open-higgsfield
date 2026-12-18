import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { createComfyClient } from "@/generation/comfyui/client";
import { COMFYUI_COOKIE, resolveComfyConfig } from "@/generation/comfyui/config";

const TYPES = new Set(["output", "input", "temp"]);

/** Streams one ComfyUI file to the browser. The phone talks to the studio
    alone; only the studio's server needs to reach ComfyUI. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const filename = params.get("filename") ?? "";
  const subfolder = params.get("subfolder") ?? "";
  const type = params.get("type") ?? "output";
  if (!filename || !TYPES.has(type) || /(^|[\\/])\.\.([\\/]|$)/.test(`${subfolder}/${filename}`)) {
    return new NextResponse("Bad file", { status: 400 });
  }

  const jar = await cookies();
  const config = resolveComfyConfig(jar.get(COMFYUI_COOKIE)?.value);
  if (!config) return new NextResponse("ComfyUI is not connected", { status: 404 });

  try {
    const upstream = await createComfyClient(config.url).view({ filename, subfolder, type });
    if (!upstream.ok || !upstream.body) {
      return new NextResponse("Not found on ComfyUI", { status: upstream.status || 404 });
    }
    const headers = new Headers();
    for (const name of ["content-type", "content-length"]) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    /* ComfyUI never rewrites a saved name, so a result can be cached for good. */
    headers.set("cache-control", type === "temp" ? "no-store" : "private, max-age=31536000, immutable");
    return new NextResponse(upstream.body, { status: 200, headers });
  } catch (caught) {
    return new NextResponse(caught instanceof Error ? caught.message : "ComfyUI error", { status: 502 });
  }
}
