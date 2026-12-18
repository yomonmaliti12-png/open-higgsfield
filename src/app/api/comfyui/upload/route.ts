import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { createComfyClient } from "@/generation/comfyui/client";
import { COMFYUI_COOKIE, comfyViewPath, resolveComfyConfig } from "@/generation/comfyui/config";

const MAX_BYTES = 50 * 1024 * 1024;

/** Free, local uploads: the file goes straight into ComfyUI's input folder
    instead of a cloud store, and comes back as a studio address. */
export async function POST(request: Request) {
  const jar = await cookies();
  const config = resolveComfyConfig(jar.get(COMFYUI_COOKIE)?.value);
  if (!config) {
    return NextResponse.json({ error: "Connect ComfyUI to upload files locally" }, { status: 400 });
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "No file" }, { status: 400 });
  if (!file.type.startsWith("image/")) {
    return NextResponse.json({ error: "Only images can be uploaded to ComfyUI" }, { status: 415 });
  }
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "File too large" }, { status: 413 });

  try {
    const name = file.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-120) || "upload.png";
    const stored = await createComfyClient(config.url).uploadImage(file, `ohf_${Date.now()}_${name}`);
    return NextResponse.json({ url: comfyViewPath(stored) });
  } catch (caught) {
    return NextResponse.json(
      { error: caught instanceof Error ? caught.message : "Upload failed" },
      { status: 502 },
    );
  }
}
