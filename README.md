# OpenHiggsfield AI — Open-Source Alternative to Higgsfield AI

> **The free, open-source alternative to Higgsfield AI.** Generate images and
> videos with 38 models from one prompt bar — no closed ecosystem, no studio
> subscription.

## 🌐 Try it Online — No Install Required

**Hosted version:** [openhiggsfield.ai](https://openhiggsfield.ai)

Image and Video in one studio, in the browser — no Node.js, no setup. Add your
platform key (`id:secret`) to start generating. The studio itself is free.

---

**Why OpenHiggsfield AI instead of Higgsfield AI?**

- **Free & open-source** — no studio subscription, no vendor lock-in
- **Self-hosted** — clone it, run it, change it
- **Your key** — generate with your own platform key
- **38 models** — 8 image, 30 video, one catalog, one composer

---

Next.js 16 App Router on Vercel · React 19 · plain CSS · Zustand · pnpm

---

## Features

### Generate

- **One composer for Image and Video.** A single prompt bar drives both; the
  model you pick decides image or video. `⌘/Ctrl + Enter` submits.
- **38 models in the catalog** — 8 image, 30 video: Soul 2, Soul Cinema, Seedance
  2.5 (Edit / Extend), Seedance 2.0 (Fast / Mini), Kling 3 (Turbo / Std / Pro / 4K / Motion), Wan, Flux,
  Ideogram, Recraft, LTX, MiniMax, PixVerse, Grok, Qwen and more. Searchable
  picker.
- **Per-model settings.** Aspect ratio, resolution, duration, output format,
  audio, batch size, prompt enhancement — each model declares its own allow-list
  and the studio renders exactly that. No parallel hardcoded list.
- **Media inputs by role.** Start frame, end frame, references, video and audio,
  each with the per-role cap the model declares. Files upload to Vercel Blob and
  become public URLs the generate request can carry.
- **Asset picker.** Attach from your uploads library or from any finished run in
  history — two tabs over one library, filtered to the role's kind.
- **Batch.** Up to 4 results per press. Models with a native count setting use it;
  the rest are submitted once per result, each clearing its own tile.
- **Live run lifecycle.** Skeletons open in the grid on submit, the request is
  polled every 4s until a terminal status (10-minute deadline), and each finished
  result blooms into place on its own clock.

### Gallery

- **Four scopes** — Image, Video, Assets (every finished run) and Favorites —
  as an arrow-key-navigable tab rail.
- **Masonry grid** of real runs at their true aspect ratio, newest first, with a
  gradient placeholder while media loads.
- **Per-tile actions**: reuse, favorite, delete, select.
- **Reuse restores model, settings and prompt**, so the same run can be
  re-rendered, not just re-typed.
- **Viewer.** Full-size media with prompt (copy in one click), model, resolved
  settings, timestamp, download, favorite and Recreate.
- **Selection mode.** Click a tile's checkbox to enter; shift-click extends a
  range. Bulk download (sequential, with progress and a report of any files the
  CDN refused), bulk favorite/unfavorite, bulk delete. `Esc` exits.
- **Undo.** Deletion is reversible for 6 seconds via a bar with a draining
  hairline, in the strip the composer already reserves.
- **Empty states** that hand you a starter prompt instead of a blank grid.

### State and errors

- **History persists** in IndexedDB in this browser (60 records). Favorites are
  a deliberate keep and never age out of the cap. Result URLs belong to the
  generation platform, so old history can outlive its CDN lifetime and show gaps.
- **Failed, NSFW and canceled runs** are recorded as failed tiles carrying the
  reason and a retry that restores the prompt and model.
- **Your own platform key.** Entered in a modal, stored by a server action in an
  httpOnly cookie. A missing key opens the modal — it never fails silently. The
  topbar lamp states whether a key is held and whether a run is in flight.

---

## Architecture

Each generate is one object: `{ model, prompt, media, settings }`.

- **The UI builds that object** and hands it to a server action. The action
  resolves it against the catalog and maps it to the generation API's own
  fields (`image_urls`, `aspect_ratio`, …).
- **Server actions are the only caller.** The browser never talks to the
  generation API. Submit is `POST /{model}`; status is
  `GET /requests/{id}/status`. Auth is `Authorization: Key <api_key>`.
- **The catalog is the source of truth** (`src/generation/catalog/`). A new entry
  appears in the picker, brings its own settings rail and media roles, and needs
  no studio changes.
- **Five small Zustand stores** — shared image/video prompt, shared image/video
  media, `settings[modelId]`, and a tiny `active` store. No store per model.
- **Uploads** go client-direct to Vercel Blob through `/api/blob`, which issues
  scoped tokens. `blob:` URLs are preview-only.

---

## Getting started

```bash
pnpm install
pnpm dev            # http://localhost:3000
```

Open the studio, press **Connect**, and either connect a ComfyUI server (free,
local) or paste your platform key as `id:secret`.

### Free and local with ComfyUI (from your phone too)

Run [ComfyUI](https://github.com/comfyanonymous/ComfyUI) on any machine with a
GPU, and the studio generates there for free — no key, no cloud store.

1. Start ComfyUI on your computer: `python main.py` (it listens on
   `http://127.0.0.1:8188`).
2. Start the studio on the same computer so your phone can reach it:
   `pnpm dev --hostname 0.0.0.0` (or `pnpm build && pnpm start -H 0.0.0.0`).
3. On your phone, on the same Wi-Fi, open `http://<computer-ip>:3000`
   (find the IP with `ipconfig` on Windows, `ipconfig getifaddr en0` on macOS,
   `hostname -I` on Linux).
4. Press **Connect → ComfyUI (local)**, keep `http://127.0.0.1:8188`, press
   **Test**, pick a checkpoint, **Save**.

The address is the one the studio's *server* uses, so ComfyUI never has to be
exposed to the phone: results stream through `/api/comfyui/view`, and images you
attach go straight into ComfyUI's input folder through `/api/comfyui/upload`.

Three models appear in the picker:

| Model | What it runs |
| --- | --- |
| **ComfyUI · Local image** | Built-in text-to-image graph for any SD 1.5 / SDXL checkpoint. Attach a reference to make it image-to-image (Denoise sets the strength). Steps, CFG, size, ratio and batch are on the rail. |
| **ComfyUI · Wan 2.1 video** | Built-in Wan 2.1 1.3B text-to-video (WebM, 16 fps, 2–5 s, 320p/480p). Needs `wan2.1_t2v_1.3B_fp16.safetensors` in `models/diffusion_models`, `umt5_xxl_fp8_e4m3fn_scaled.safetensors` in `models/text_encoders` and `wan_2.1_vae.safetensors` in `models/vae` (from `Comfy-Org/Wan_2.1_ComfyUI_repackaged`; the Colab notebook downloads them). Minutes per clip on a T4. |
| **ComfyUI · My image workflow** | Your own workflow (Flux, SD3, upscalers, ControlNet …). |
| **ComfyUI · My video workflow** | Your own video workflow (Wan, LTX-Video, HunyuanVideo, AnimateDiff …). Start and end frames are passed in. |

For your own workflows, in ComfyUI use **Workflow → Export (API)** and paste the
file (or load the `.json`) in the ComfyUI panel, choosing Image or Video. A plain
export works as is: the prompt goes into the text node wired to the sampler's
`positive`, seeds are re-rolled each run, and attached images fill the
`LoadImage` nodes. For exact control, put placeholders in the workflow's text
values: `{{prompt}}`, `{{negative}}`, `{{seed}}`, `{{width}}`, `{{height}}`,
`{{image}}`, `{{end_image}}`. A video workflow must end in a node that saves a
video file (e.g. *Save Video* or *Video Combine*).

No GPU at all, only a phone? Open
[`colab/comfyui.ipynb`](https://colab.research.google.com/github/yomonmaliti12-png/open-higgsfield/blob/main/colab/comfyui.ipynb)
in Google Colab, pick a T4 GPU runtime and press **Run all**. It runs ComfyUI
(with SDXL) and the studio together on Colab's free GPU and prints a
`trycloudflare.com` link to open on the phone. The link is public while the
session lives, and everything is wiped when it ends, so download what you keep.

> The studio's server fetches whatever ComfyUI address a visitor enters. On a
> public deployment, set `COMFYUI_URL` so the address is fixed and visitors
> cannot point your server elsewhere.

### Environment

```bash
HF_API_BASE_URL=                      # generation API origin, server only
OPEN_HIGGSFIELD_READ_WRITE_TOKEN=     # Vercel Blob read-write token (optional with ComfyUI)
COMFYUI_URL=                          # optional: pin the ComfyUI server, e.g. http://127.0.0.1:8188
COMFYUI_CHECKPOINT=                   # optional: default checkpoint for "Local image"
```

### Commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | Dev server on port 3000 |
| `pnpm build` | Production build |
| `pnpm start` | Serve the production build |
| `pnpm brand` | Rebuild the icons and OG card in `public/` |

---

## Layout

```
src/
  app/          /  is the full-viewport studio and the only page
                /api/blob issues upload tokens
                base.css owns the document canvas
  generation/   generate requests, server actions, API mapping, catalog, stores
  openhiggsfield/
                the studio surface: composer, gallery, viewer, model picker,
                settings, asset picker, selection bar — and openhiggsfield.css
```

---

## Design principles

Dark studio ground, a single lime accent `#d1fe17`, Inter throughout. The chrome
stays neutral so the generated work is the only color on the surface.

1. **The tool disappears into the task** — expression never obscures state or
   affordance.
2. **Accent is state, not decoration** — selection, primary action, liveness only.
3. **Data is data** — settings, counts and durations read in tabular numerals.
   One typeface throughout; no monospace anywhere.
4. **Motion conveys state** — the generation lifecycle, the arrival of a run.
   Nothing loops decoratively.
5. **Every control ships all its states** — hover, focus, active, disabled,
   loading, error, empty.
6. **The catalog is the source of truth** — the studio renders what the model
   declares, never a parallel hardcoded list.

Built for people who work in long sessions, iterating on prompts, inputs and
settings.
