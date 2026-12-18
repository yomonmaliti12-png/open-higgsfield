import type { GenerationStatus, QueuedGeneration } from "../platform";
import { COMFY_REQUEST_PREFIX, comfyViewPath } from "./config";

export type ComfyFile = { filename: string; subfolder: string; type: string };

const VIDEO_EXT = /\.(mp4|webm|mov|mkv|gif)$/i;
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp)$/i;

export class ComfyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ComfyError";
  }
}

export function createComfyClient(baseUrl: string, fetchImpl: typeof fetch = fetch) {
  const base = baseUrl.replace(/\/$/, "");

  async function call(path: string, init?: RequestInit): Promise<Response> {
    let response: Response;
    try {
      response = await fetchImpl(`${base}${path}`, { cache: "no-store", ...init });
    } catch (caught) {
      const reason = caught instanceof Error ? caught.message : String(caught);
      throw new ComfyError(`ComfyUI is not reachable at ${base} (${reason})`);
    }
    return response;
  }

  async function json(path: string, init?: RequestInit): Promise<unknown> {
    const response = await call(path, init);
    const text = await response.text();
    let body: unknown = text;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      /* plain text error */
    }
    if (!response.ok) throw new ComfyError(describeError(response.status, body));
    return body;
  }

  return {
    base,

    async systemStats(): Promise<Record<string, unknown>> {
      return asRecord(await json("/system_stats"));
    },

    /** Checkpoint files the server can load, for the built-in workflows. */
    async checkpoints(): Promise<string[]> {
      const info = asRecord(await json("/object_info/CheckpointLoaderSimple"));
      const node = asRecord(info.CheckpointLoaderSimple);
      const required = asRecord(asRecord(node.input).required);
      const spec = required.ckpt_name;
      const list = Array.isArray(spec) ? spec[0] : undefined;
      return Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : [];
    },

    async submit(workflow: Record<string, unknown>): Promise<QueuedGeneration> {
      const body = asRecord(
        await json("/prompt", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: workflow, client_id: crypto.randomUUID() }),
        }),
      );
      const promptId = typeof body.prompt_id === "string" ? body.prompt_id : "";
      if (!promptId) throw new ComfyError("ComfyUI did not return a prompt id");
      return {
        status: "queued",
        requestId: `${COMFY_REQUEST_PREFIX}${promptId}`,
        statusUrl: "",
        cancelUrl: "",
      };
    },

    async status(requestId: string): Promise<GenerationStatus> {
      const promptId = requestId.slice(COMFY_REQUEST_PREFIX.length);
      const finished = await historyEntry(promptId);
      if (finished) return finishedStatus(requestId, finished);

      const queue = asRecord(await json("/queue"));
      if (inQueue(queue.queue_running, promptId)) return { status: "in_progress", requestId };
      if (inQueue(queue.queue_pending, promptId)) return { status: "queued", requestId };

      /* It may have finished between the two reads. */
      const late = await historyEntry(promptId);
      if (late) return finishedStatus(requestId, late);
      return {
        status: "failed",
        requestId,
        error: "ComfyUI no longer knows this job (was the server restarted?)",
      };
    },

    /** Put a file into ComfyUI's input folder so LoadImage can read it. */
    async uploadImage(bytes: Blob, filename: string): Promise<ComfyFile> {
      const form = new FormData();
      form.append("image", bytes, filename);
      form.append("overwrite", "true");
      const body = asRecord(await json("/upload/image", { method: "POST", body: form }));
      const name = typeof body.name === "string" ? body.name : "";
      if (!name) throw new ComfyError("ComfyUI did not accept the image");
      return {
        filename: name,
        subfolder: typeof body.subfolder === "string" ? body.subfolder : "",
        type: typeof body.type === "string" ? body.type : "input",
      };
    },

    async view(file: ComfyFile): Promise<Response> {
      const params = new URLSearchParams({
        filename: file.filename,
        subfolder: file.subfolder,
        type: file.type,
      });
      return call(`/view?${params.toString()}`);
    },
  };

  async function historyEntry(promptId: string): Promise<Record<string, unknown> | null> {
    const history = asRecord(await json(`/history/${encodeURIComponent(promptId)}`));
    const entry = history[promptId];
    return entry && typeof entry === "object" ? (entry as Record<string, unknown>) : null;
  }
}

function finishedStatus(
  requestId: string,
  entry: Record<string, unknown>,
): GenerationStatus {
  const status = asRecord(entry.status);
  if (status.status_str === "error") {
    return { status: "failed", requestId, error: executionError(status.messages) };
  }
  if (status.completed === false) return { status: "in_progress", requestId };

  const files = collectFiles(entry.outputs);
  const videos = files.filter((file) => VIDEO_EXT.test(file.filename));
  const images = files.filter((file) => IMAGE_EXT.test(file.filename) && !VIDEO_EXT.test(file.filename));

  /* A real video file means a video workflow; GIFs stay with the pictures. */
  const video = videos.find((file) => !/\.gif$/i.test(file.filename));
  if (video) return { status: "completed", requestId, video: { url: comfyViewPath(video) } };
  const pictures = images.length ? images : videos;
  if (pictures.length) {
    return {
      status: "completed",
      requestId,
      images: pictures.map((file) => ({ url: comfyViewPath(file) })),
    };
  }
  return {
    status: "failed",
    requestId,
    error: "The workflow finished without saving any output (add a Save Image or Video Combine node)",
  };
}

/** Saved outputs only: preview nodes write "temp" files ComfyUI clears. When a
    workflow has nothing but previews, those are better than nothing. */
function collectFiles(outputs: unknown): ComfyFile[] {
  const saved: ComfyFile[] = [];
  const temp: ComfyFile[] = [];
  for (const nodeOutput of Object.values(asRecord(outputs))) {
    for (const list of Object.values(asRecord(nodeOutput))) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        const file = asRecord(item);
        if (typeof file.filename !== "string") continue;
        const entry: ComfyFile = {
          filename: file.filename,
          subfolder: typeof file.subfolder === "string" ? file.subfolder : "",
          type: typeof file.type === "string" ? file.type : "output",
        };
        (entry.type === "temp" ? temp : saved).push(entry);
      }
    }
  }
  return saved.length ? saved : temp;
}

function inQueue(list: unknown, promptId: string): boolean {
  return Array.isArray(list) && list.some((item) => Array.isArray(item) && item[1] === promptId);
}

function executionError(messages: unknown): string {
  if (Array.isArray(messages)) {
    for (const message of messages) {
      if (!Array.isArray(message) || message[0] !== "execution_error") continue;
      const detail = asRecord(message[1]);
      const text = typeof detail.exception_message === "string" ? detail.exception_message.trim() : "";
      const node = typeof detail.node_type === "string" ? detail.node_type : "";
      if (text) return node ? `${node}: ${text}` : text;
    }
  }
  return "ComfyUI reported an execution error";
}

function describeError(status: number, body: unknown): string {
  const data = asRecord(body);
  const error = asRecord(data.error);
  const parts: string[] = [];
  if (typeof error.message === "string") parts.push(error.message);
  if (typeof error.details === "string" && error.details) parts.push(error.details);
  for (const nodeError of Object.values(asRecord(data.node_errors))) {
    const node = asRecord(nodeError);
    const cls = typeof node.class_type === "string" ? node.class_type : "node";
    if (Array.isArray(node.errors)) {
      for (const item of node.errors) {
        const entry = asRecord(item);
        const text = [entry.message, entry.details].filter((v) => typeof v === "string" && v).join(": ");
        if (text) parts.push(`${cls} — ${text}`);
      }
    }
  }
  if (parts.length) return `ComfyUI: ${parts.join("; ")}`;
  if (typeof body === "string" && body.trim()) return `ComfyUI (${status}): ${body.trim().slice(0, 200)}`;
  return `ComfyUI request failed (${status})`;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
