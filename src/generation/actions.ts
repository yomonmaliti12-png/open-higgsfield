"use server";

import { cookies } from "next/headers";

import { getModel, parseSettings } from "./catalog";
import type { GenerationPlane } from "./catalog/types";
import {
  MissingCredentialsError,
  PLATFORM_KEY_COOKIE,
  PLATFORM_KEY_COOKIE_OPTIONS,
  decodeCredentials,
  encodeCredentials,
  parseCredentialInput,
} from "./credentials";
import { createComfyClient } from "./comfyui/client";
import {
  COMFYUI_COOKIE,
  COMFYUI_COOKIE_OPTIONS,
  MissingComfyError,
  encodeComfyConfig,
  envComfyConfig,
  isComfyModel,
  isComfyRequest,
  normalizeComfyUrl,
  resolveComfyConfig,
} from "./comfyui/config";
import { toComfy } from "./comfyui/to-comfy";
import { createPlatformClient } from "./platform";
import type { QueuedGeneration, StatusResult } from "./platform";
import { toPlatform } from "./to-platform";

export async function savePlatformCredentials(data: unknown) {
  const { apiKey } = parseCredentialInput(data);
  const jar = await cookies();
  jar.set(PLATFORM_KEY_COOKIE, encodeCredentials(apiKey), PLATFORM_KEY_COOKIE_OPTIONS);
}

export async function clearPlatformCredentials() {
  const jar = await cookies();
  jar.set(PLATFORM_KEY_COOKIE, "", { ...PLATFORM_KEY_COOKIE_OPTIONS, maxAge: 0 });
}

export async function hasPlatformCredentials() {
  return (await readStoredCredentials()) !== null;
}

/** What the studio can generate with right now: the platform key, a ComfyUI
    server, or both. */
export async function getConnections() {
  const comfy = await readComfyConfig();
  return {
    platform: (await readStoredCredentials()) !== null,
    comfyui: comfy !== null,
    comfyuiUrl: comfy?.url ?? "",
    comfyuiCheckpoint: comfy?.checkpoint ?? "",
    comfyuiPinned: envComfyConfig() !== null,
  };
}

/** Reach a ComfyUI server and list what it can load. Nothing is saved. */
export async function testComfyConnection(data: unknown) {
  const input = asObject(data, "Enter the ComfyUI address");
  const url = envComfyConfig()?.url ?? normalizeComfyUrl(input.url);
  const client = createComfyClient(url);
  const stats = await client.systemStats();
  const checkpoints = await client.checkpoints().catch(() => [] as string[]);
  const system = (stats.system ?? {}) as Record<string, unknown>;
  const devices = Array.isArray(stats.devices) ? (stats.devices as Array<Record<string, unknown>>) : [];
  return {
    url,
    version: typeof system.comfyui_version === "string" ? system.comfyui_version : "",
    device: typeof devices[0]?.name === "string" ? (devices[0].name as string) : "",
    checkpoints,
  };
}

export async function saveComfyConnection(data: unknown) {
  const input = asObject(data, "Enter the ComfyUI address");
  const url = envComfyConfig()?.url ?? normalizeComfyUrl(input.url);
  const checkpoint = typeof input.checkpoint === "string" ? input.checkpoint : "";
  const jar = await cookies();
  jar.set(COMFYUI_COOKIE, encodeComfyConfig({ url, checkpoint }), COMFYUI_COOKIE_OPTIONS);
}

export async function clearComfyConnection() {
  const jar = await cookies();
  jar.set(COMFYUI_COOKIE, "", { ...COMFYUI_COOKIE_OPTIONS, maxAge: 0 });
}

export async function submitGeneration(
  plane: GenerationPlane,
  extra?: { workflow?: string },
): Promise<QueuedGeneration> {
  const model = getModel(plane.model);
  const parsed: GenerationPlane = {
    ...plane,
    settings: parseSettings(model, plane.settings),
  };
  if (isComfyModel(model.id)) {
    const config = await readComfyConfig();
    if (!config) throw new MissingComfyError();
    const client = createComfyClient(config.url);
    return client.submit(await toComfy(parsed, config, client, extra?.workflow));
  }
  const { path, body } = toPlatform(parsed);
  return createPlatformClient(await readCredentials()).submit(path, body);
}

/** Every request in flight, answered in one round trip. Next dispatches server
    actions one at a time per client, so a poll per run would queue ahead of the
    next submit — the fan-out belongs on this side of the call, where it is
    genuinely parallel. */
export async function getGenerationStatuses(data: unknown): Promise<StatusResult[]> {
  const requestIds = parseRequestIds(data);
  /* Each backend is opened only if a request needs it: a studio running on
     ComfyUI alone holds no platform key, and the reverse. */
  let platform: ReturnType<typeof createPlatformClient> | null = null;
  let comfy: ReturnType<typeof createComfyClient> | null = null;
  const status = async (requestId: string) => {
    if (isComfyRequest(requestId)) {
      if (!comfy) {
        const config = await readComfyConfig();
        if (!config) throw new MissingComfyError();
        comfy = createComfyClient(config.url);
      }
      return comfy.status(requestId);
    }
    platform ??= createPlatformClient(await readCredentials());
    return platform.status(requestId);
  };
  return Promise.all(
    requestIds.map(async (requestId): Promise<StatusResult> => {
      try {
        return { requestId, status: await status(requestId) };
      } catch (caught) {
        return { requestId, error: caught instanceof Error ? caught.message : String(caught) };
      }
    }),
  );
}

async function readStoredCredentials() {
  const jar = await cookies();
  return decodeCredentials(jar.get(PLATFORM_KEY_COOKIE)?.value);
}

async function readComfyConfig() {
  const jar = await cookies();
  return resolveComfyConfig(jar.get(COMFYUI_COOKIE)?.value);
}

async function readCredentials() {
  const stored = await readStoredCredentials();
  if (!stored) throw new MissingCredentialsError();
  const baseUrl = process.env.HF_API_BASE_URL;
  if (!baseUrl) throw new Error("Missing HF_API_BASE_URL");
  return { ...stored, baseUrl };
}

function parseRequestIds(data: unknown): string[] {
  const payload = asObject(data, "Invalid status payload");
  const requestIds = payload.requestIds;
  if (!Array.isArray(requestIds) || requestIds.length === 0) {
    throw new Error("Invalid request ids");
  }
  return requestIds.map((requestId) => {
    if (typeof requestId !== "string" || !requestId) throw new Error("Invalid request id");
    return requestId;
  });
}

function asObject(data: unknown, message: string): Record<string, unknown> {
  if (data === null || typeof data !== "object" || Array.isArray(data)) throw new Error(message);
  return data as Record<string, unknown>;
}
