"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

import {
  clearComfyConnection,
  clearPlatformCredentials,
  saveComfyConnection,
  savePlatformCredentials,
  testComfyConnection,
} from "@/generation/actions";
import type { Surface } from "@/generation/catalog";
import { parseWorkflow } from "@/generation/comfyui/workflows";
import { readWorkflow, writeWorkflow } from "@/generation/comfyui/workflow-store";

import { CloseIcon } from "./icons";

export type Connections = {
  platform: boolean;
  comfyui: boolean;
  comfyuiUrl: string;
  comfyuiCheckpoint: string;
  comfyuiPinned: boolean;
};

type Tab = "comfyui" | "platform";

export function KeyModal({
  connections,
  initialTab,
  surface = "image",
  onClose,
  onChanged,
}: {
  connections: Connections;
  initialTab?: Tab;
  surface?: Surface;
  onClose: () => void;
  onChanged: (next: Partial<Connections>, done?: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<Tab>(initialTab ?? (connections.platform ? "platform" : "comfyui"));

  useEffect(() => {
    ref.current?.showModal();
    panelRef.current?.focus();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="ohf-keys-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
    >
      <div ref={panelRef} tabIndex={-1} className="ohf-dialog-panel ohf-keys-panel">
        <div className="ohf-keys-head">
          <div>
            <div id="ohf-keys-title" className="ohf-keys-title">
              Connections
            </div>
            <p className="ohf-keys-copy">
              Generate free on your own ComfyUI server, or with a platform key.
            </p>
          </div>
          <button type="button" className="ohf-icon-btn" aria-label="Close" onClick={onClose}>
            <CloseIcon size={13} />
          </button>
        </div>

        <div className="ohf-keys-tabs" role="tablist">
          {(["comfyui", "platform"] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className="ohf-keys-tab"
              onClick={() => setTab(id)}
            >
              {id === "comfyui" ? "ComfyUI (local)" : "Platform key"}
              <span className="ohf-keys-dot" data-on={id === "comfyui" ? connections.comfyui : connections.platform} />
            </button>
          ))}
        </div>

        {tab === "comfyui" ? (
          <ComfyForm connections={connections} surface={surface} onChanged={onChanged} />
        ) : (
          <PlatformForm configured={connections.platform} onChanged={onChanged} />
        )}
      </div>
    </dialog>
  );
}

function ComfyForm({
  connections,
  surface,
  onChanged,
}: {
  connections: Connections;
  surface: Surface;
  onChanged: (next: Partial<Connections>, done?: boolean) => void;
}) {
  const [url, setUrl] = useState(connections.comfyuiUrl || "http://127.0.0.1:8188");
  const [checkpoint, setCheckpoint] = useState(connections.comfyuiCheckpoint);
  const [checkpoints, setCheckpoints] = useState<string[]>([]);
  const [info, setInfo] = useState<string | null>(null);
  const [workflowSurface, setWorkflowSurface] = useState<Surface>(surface);
  const [workflow, setWorkflow] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setWorkflow(readWorkflow(workflowSurface));
  }, [workflowSurface]);

  async function onTest() {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const result = await testComfyConnection({ url });
      setUrl(result.url);
      setCheckpoints(result.checkpoints);
      if (!checkpoint && result.checkpoints[0]) setCheckpoint(result.checkpoints[0]);
      setInfo(
        [
          "Connected",
          result.version && `ComfyUI ${result.version}`,
          result.device,
          `${result.checkpoints.length} checkpoint${result.checkpoints.length === 1 ? "" : "s"}`,
        ]
          .filter(Boolean)
          .join(" · "),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not reach ComfyUI");
    } finally {
      setBusy(false);
    }
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (workflow.trim()) parseWorkflow(workflow);
      writeWorkflow(workflowSurface, workflow);
      await saveComfyConnection({ url, checkpoint });
      onChanged({ comfyui: true, comfyuiUrl: url, comfyuiCheckpoint: checkpoint }, true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  async function onClear() {
    setBusy(true);
    setError(null);
    try {
      await clearComfyConnection();
      onChanged({ comfyui: connections.comfyuiPinned, comfyuiCheckpoint: "" });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not disconnect");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="ohf-keys-form" onSubmit={(event) => void onSubmit(event)}>
      <label className="ohf-field">
        <div className="ohf-field-label">ComfyUI address</div>
        <div className="ohf-keys-row">
          <input
            className="ohf-input ohf-input--mono"
            name="comfyui_url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="http://127.0.0.1:8188"
            value={url}
            disabled={connections.comfyuiPinned}
            onChange={(event) => setUrl(event.target.value)}
          />
          <button type="button" className="ohf-btn-quiet" disabled={busy} onClick={() => void onTest()}>
            Test
          </button>
        </div>
      </label>
      <p className="ohf-keys-hint">
        The address as this studio&rsquo;s server sees it. Phone on Wi-Fi? Open the studio at your
        computer&rsquo;s address (http://192.168.x.x:3000); ComfyUI can stay on 127.0.0.1.
      </p>

      <label className="ohf-field">
        <div className="ohf-field-label">Checkpoint (built-in “Local image” model)</div>
        {checkpoints.length > 0 ? (
          <select
            className="ohf-input"
            value={checkpoint}
            onChange={(event) => setCheckpoint(event.target.value)}
          >
            {checkpoints.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        ) : (
          <input
            className="ohf-input ohf-input--mono"
            placeholder="Press Test to list them, or type e.g. sd_xl_base_1.0.safetensors"
            spellCheck={false}
            value={checkpoint}
            onChange={(event) => setCheckpoint(event.target.value)}
          />
        )}
      </label>

      <div className="ohf-field">
        <div className="ohf-field-label ohf-keys-row">
          <span>My workflow (API format)</span>
          <select
            className="ohf-input ohf-keys-select"
            aria-label="Workflow kind"
            value={workflowSurface}
            onChange={(event) => {
              writeWorkflow(workflowSurface, workflow);
              setWorkflowSurface(event.target.value as Surface);
            }}
          >
            <option value="image">Image</option>
            <option value="video">Video</option>
          </select>
        </div>
        <textarea
          className="ohf-input ohf-input--mono ohf-keys-workflow"
          spellCheck={false}
          placeholder={'ComfyUI → Workflow → Export (API), then paste here.\nOptional placeholders: {{prompt}} {{negative}} {{seed}} {{width}} {{height}} {{image}} {{end_image}}'}
          value={workflow}
          onChange={(event) => setWorkflow(event.target.value)}
        />
        <label className="ohf-btn-quiet ohf-keys-file">
          Load .json file
          <input
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void file.text().then(setWorkflow);
              event.target.value = "";
            }}
          />
        </label>
      </div>

      {info && <div className="ohf-keys-ok">{info}</div>}
      {error && (
        <div className="ohf-alert" role="alert">
          <span className="ohf-alert-text">{error}</span>
        </div>
      )}

      <div className="ohf-keys-actions">
        {connections.comfyui && !connections.comfyuiPinned && (
          <button type="button" className="ohf-btn-quiet" disabled={busy} onClick={() => void onClear()}>
            Disconnect
          </button>
        )}
        <button type="submit" className="ohf-keys-save" disabled={busy || !url.trim()}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}

function PlatformForm({
  configured,
  onChanged,
}: {
  configured: boolean;
  onChanged: (next: Partial<Connections>, done?: boolean) => void;
}) {
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await savePlatformCredentials({ api_key: apiKey });
      onChanged({ platform: true }, true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the key");
    } finally {
      setBusy(false);
    }
  }

  async function onClear() {
    setBusy(true);
    setError(null);
    try {
      await clearPlatformCredentials();
      setApiKey("");
      onChanged({ platform: false });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not remove the key");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="ohf-keys-form" onSubmit={(event) => void onSubmit(event)}>
      <p className="ohf-keys-hint">
        {configured
          ? "A key is saved in this browser. Enter a new id:secret pair to replace it."
          : "Paste your platform key as id:secret. It stays in an httpOnly cookie and is sent as Authorization: Key id:secret."}
      </p>
      <label className="ohf-field">
        <div className="ohf-field-label">API key</div>
        <input
          className="ohf-input ohf-input--mono"
          name="api_key"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={apiKey}
          onChange={(event) => setApiKey(event.target.value)}
        />
      </label>

      {error && (
        <div className="ohf-alert" role="alert">
          <span className="ohf-alert-text">{error}</span>
        </div>
      )}

      <div className="ohf-keys-actions">
        {configured && (
          <button type="button" className="ohf-btn-quiet" disabled={busy} onClick={() => void onClear()}>
            Remove key
          </button>
        )}
        <button type="submit" className="ohf-keys-save" disabled={busy || !apiKey.trim()}>
          {busy ? "Saving…" : configured ? "Replace key" : "Save key"}
        </button>
      </div>
    </form>
  );
}
