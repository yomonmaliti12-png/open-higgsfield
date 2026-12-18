/** Where the studio finds a ComfyUI server. `COMFYUI_URL` on the server wins;
    otherwise the visitor's own address, kept in a cookie. The cookie is not
    marked secure: a studio reached over plain http on the home network (a phone
    opening http://192.168.x.x:3000) must still be able to keep it. It holds an
    address, not a secret. */

export const COMFYUI_COOKIE = "comfyui";

export const COMFYUI_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: false,
  sameSite: "lax" as const,
  path: "/",
  maxAge: 60 * 60 * 24 * 365,
};

export type ComfyConfig = {
  url: string;
  /** Checkpoint file the built-in workflows load, as ComfyUI lists it. */
  checkpoint: string;
};

export class MissingComfyError extends Error {
  constructor() {
    super("Missing ComfyUI server");
    this.name = "MissingComfyError";
  }
}

export function normalizeComfyUrl(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) throw new Error("Enter the ComfyUI address");
  let text = raw.trim();
  if (!/^https?:\/\//i.test(text)) text = `http://${text}`;
  let parsed: URL;
  try {
    parsed = new URL(text);
  } catch {
    throw new Error("ComfyUI address is not a valid URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("ComfyUI address must be http or https");
  }
  if (parsed.username || parsed.password) throw new Error("Leave credentials out of the address");
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
}

export function encodeComfyConfig(config: ComfyConfig): string {
  return JSON.stringify(config);
}

export function decodeComfyConfig(raw: string | undefined): ComfyConfig | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { url?: unknown; checkpoint?: unknown };
    return {
      url: normalizeComfyUrl(parsed.url),
      checkpoint: typeof parsed.checkpoint === "string" ? parsed.checkpoint : "",
    };
  } catch {
    return null;
  }
}

/** The server's own address, when the deployment pins one. */
export function envComfyConfig(): ComfyConfig | null {
  const url = process.env.COMFYUI_URL;
  if (!url) return null;
  return {
    url: normalizeComfyUrl(url),
    checkpoint: process.env.COMFYUI_CHECKPOINT ?? "",
  };
}

/** Resolve from the env first, then the cookie value; the cookie may still
    choose a checkpoint when the env pins only the address. */
export function resolveComfyConfig(cookie: string | undefined): ComfyConfig | null {
  const stored = decodeComfyConfig(cookie);
  const pinned = envComfyConfig();
  if (pinned) return { url: pinned.url, checkpoint: stored?.checkpoint || pinned.checkpoint };
  return stored;
}

export const COMFY_REQUEST_PREFIX = "comfyui:";

export function isComfyRequest(requestId: string): boolean {
  return requestId.startsWith(COMFY_REQUEST_PREFIX);
}

export function isComfyModel(modelId: string): boolean {
  return modelId.startsWith("comfyui-");
}

/** Studio-relative address of a ComfyUI file, served by /api/comfyui/view. The
    browser — a phone included — never needs to reach ComfyUI itself. */
export function comfyViewPath(file: { filename: string; subfolder?: string; type?: string }): string {
  const params = new URLSearchParams({
    filename: file.filename,
    subfolder: file.subfolder ?? "",
    type: file.type ?? "output",
  });
  return `/api/comfyui/view?${params.toString()}`;
}

export function parseComfyViewPath(
  url: string,
): { filename: string; subfolder: string; type: string } | null {
  if (!url.startsWith("/api/comfyui/view?")) return null;
  const params = new URLSearchParams(url.slice(url.indexOf("?") + 1));
  const filename = params.get("filename");
  if (!filename) return null;
  return {
    filename,
    subfolder: params.get("subfolder") ?? "",
    type: params.get("type") ?? "output",
  };
}
