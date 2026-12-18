import { put } from "@vercel/blob/client";

/** Uploads a file the studio can hand to a generation. Runs on a ComfyUI model
    go straight into ComfyUI's input folder (free, nothing leaves the network);
    everything else goes to Vercel Blob, falling back to ComfyUI for images when
    Blob is not configured on this server. */
export async function uploadMedia(file: File, opts?: { local?: boolean }): Promise<{ url: string }> {
  if (opts?.local) return uploadToComfy(file);
  try {
    return await uploadToBlob(file);
  } catch (caught) {
    if (!file.type.startsWith("image/")) throw caught;
    try {
      return await uploadToComfy(file);
    } catch {
      throw caught;
    }
  }
}

async function uploadToComfy(file: File): Promise<{ url: string }> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch("/api/comfyui/upload", { method: "POST", body: form });
  const body = (await res.json().catch(() => ({}))) as { url?: unknown; error?: unknown };
  if (!res.ok || typeof body.url !== "string") {
    throw new Error(typeof body.error === "string" ? body.error : "Upload to ComfyUI failed");
  }
  return { url: body.url };
}

async function uploadToBlob(file: File): Promise<{ url: string }> {
  const res = await fetch("/api/blob", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      type: "blob.generate-client-token",
      payload: { pathname: file.name, clientPayload: null, multipart: false },
    }),
  });
  if (!res.ok) throw new Error("Failed to retrieve the client token");
  const { clientToken, pathname } = (await res.json()) as {
    clientToken?: unknown;
    pathname?: unknown;
  };
  if (typeof clientToken !== "string" || typeof pathname !== "string") {
    throw new Error("Failed to retrieve the client token");
  }
  const blob = await put(pathname, file, { access: "public", token: clientToken });
  return { url: blob.url };
}
