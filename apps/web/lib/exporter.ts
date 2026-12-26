import type { Map as MLMap } from 'maplibre-gl';
import { sceneAt, type FrameState, type LngLat, type Project } from '@mapmotion/engine';
import { drawTitles } from './drawTitles';
import { skyFill } from './mapAppearance';
import type { Inset } from './layout';
import type { FrameApplier } from './applyFrame';
import { Muxer as Mp4Muxer, ArrayBufferTarget as Mp4Target } from 'mp4-muxer';
import { Muxer as WebmMuxer, ArrayBufferTarget as WebmTarget } from 'webm-muxer';
import { planarFrom, renderExportAudio, type AudioSource } from './audioSource';
import { GIFEncoder, quantize, applyPalette } from 'gifenc';
import { drawCredit, type CreditMode } from './drawCredit';

export type ExportFormat = 'video' | 'gif';

/**
 * What happened to the soundtrack.
 *
 * Reported rather than silently decided, because "my music is missing" with
 * no explanation is a support ticket, and the honest answers differ: GIF has
 * no audio track at all, and a browser without an AudioEncoder can't make one.
 */
export type AudioOutcome =
  | 'none'
  | 'included'
  | 'unsupported-format'
  | 'unsupported-encoder'
  | 'failed';

export interface ExportResult {
  blob: Blob;
  ext: 'mp4' | 'webm' | 'gif';
  codec: string;
  frames: number;
  wallMs: number;
  msPerFrame: number;
  realtimeFactor: number; // wall time / video duration; 1 = realtime
  audio: AudioOutcome;
  /** Audio codec actually used, when one was. */
  audioCodec?: string;
  /**
   * Frames captured while the map was still loading.
   *
   * Zero on any healthy export. A non-zero count means the basemap could not
   * keep up and those frames may show missing tiles — worth telling the user,
   * because the alternative is that they watch the video, spot a flicker, and
   * conclude the product is broken.
   */
  incompleteFrames: number;
}

export interface ExportOptions {
  /** 'video' (H.264/VP9) or 'gif'. */
  format?: ExportFormat;
  /** GIF only: cap the frame rate, since GIF at 30fps is enormous. */
  gifFps?: number;
  watermark?: string;
  /** Attribution line composited into every frame (OSM license requires it). */
  attribution?: string;
  /** Where the attribution goes: a small line on the map, the closing frames, or nowhere. */
  credit?: CreditMode;
  /**
   * Green-screen export: the basemap is left out and everything else is
   * drawn over this solid colour (`#rrggbb`), for keying out in CapCut or
   * any editor. The caller hides the basemap; the exporter keys the edges.
   */
  chroma?: string;
  /**
   * Corner map: the output frame is this size and the map (rendered at the
   * box's size) is placed in the box. Needs `chroma` for the rest of the
   * frame.
   */
  frame?: { width: number; height: number; inset: Inset };
  /**
   * 'high' for footage that will be edited again (CapCut re-encodes on
   * export, so it should start from more detail than a final upload).
   */
  bitrate?: 'standard' | 'high';
  /**
   * Output pixels per layout pixel: 1.5 turns a 720p layout into a 1080p
   * video. The caller sets the map's pixel ratio to match.
   */
  scale?: number;
  /**
   * Extra drawing over each frame (the travel counter and place labels),
   * given a way to turn a map coordinate into a pixel on this frame.
   */
  overlay?: (
    ctx: CanvasRenderingContext2D,
    frame: FrameState,
    tMs: number,
    width: number,
    height: number,
    place: (ll: LngLat) => [number, number] | null,
    mapBox: { x: number; y: number; w: number; h: number },
  ) => void;
  /** Per-frame settle budget; remote-tile styles need more than local GeoJSON. */
  settleCapMs?: number;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
  /**
   * Decoded soundtrack. Kept separate from the Project because the samples
   * are megabytes and the Project has to stay serialisable.
   */
  audio?: AudioSource | null;
}

interface CodecChoice {
  codec: string;
  ext: 'mp4' | 'webm';
  container: 'mp4' | 'webm';
}

/**
 * Deterministic frame-stepped export:
 *   for each frame i: apply sceneAt(project, i/fps) -> wait for map to settle
 *   -> composite onto 2D canvas (+watermark) -> VideoEncoder -> muxer.
 *
 * Tries H.264 (mp4) first, falls back to VP9/VP8 (webm) — headless/OSS
 * Chromium builds often lack the H.264 encoder.
 */
export async function exportVideo(
  map: MLMap,
  applier: FrameApplier,
  project: Project,
  opts: ExportOptions = {},
): Promise<ExportResult> {
  if (opts.format === 'gif') return exportGif(map, applier, project, opts);

  const { fps, durationMs } = project.format;
  // The output frame: the map's own size, or the whole frame around a corner map.
  const k = opts.scale ?? 1;
  const width = even((opts.frame?.width ?? project.format.width) * k);
  const height = even((opts.frame?.height ?? project.format.height) * k);
  if (opts.frame && k !== 1) opts = { ...opts, frame: scaleFrame(opts.frame, k) };
  const totalFrames = Math.max(1, Math.round((durationMs / 1000) * fps));

  const choice = await pickCodec(width, height, fps);
  if (!choice) throw new Error('WebCodecs: no supported video encoder found');

  const isMp4 = choice.container === 'mp4';
  const mp4Target = new Mp4Target();
  const webmTarget = new WebmTarget();

  // Audio has to be resolved BEFORE the muxer exists: a track can only be
  // declared at construction, so discovering later that the encoder is
  // missing would mean throwing the file away and starting again.
  const audioPlan = await planAudio(opts.audio ?? null, isMp4, durationMs);

  const muxer = isMp4
    ? new Mp4Muxer({
        target: mp4Target,
        video: { codec: 'avc', width, height },
        ...(audioPlan.ok
          ? {
              audio: {
                codec: 'aac' as const,
                numberOfChannels: audioPlan.channels,
                sampleRate: audioPlan.sampleRate,
              },
            }
          : {}),
        fastStart: 'in-memory',
        firstTimestampBehavior: 'offset',
      })
    : new WebmMuxer({
        target: webmTarget,
        video: {
          codec: choice.codec.startsWith('vp09') ? 'V_VP9' : 'V_VP8',
          width,
          height,
          frameRate: fps,
        },
        ...(audioPlan.ok
          ? {
              audio: {
                codec: 'A_OPUS',
                numberOfChannels: audioPlan.channels,
                sampleRate: audioPlan.sampleRate,
              },
            }
          : {}),
        firstTimestampBehavior: 'offset',
      });

  let encoderError: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta as never),
    error: (e) => {
      encoderError = e instanceof Error ? e : new Error(String(e));
    },
  });
  encoder.configure({
    codec: choice.codec,
    width,
    height,
    framerate: fps,
    bitrate: bitrateFor(width, height, fps, opts.bitrate),
    latencyMode: 'quality',
  });

  // Compositing canvas: map frame + watermark + attribution.
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: !!opts.chroma })!;

  const mapCanvas = map.getCanvas();
  const t0 = performance.now();
  const settleCapMs = opts.settleCapMs ?? 900;

  // Encode the whole soundtrack up front. It takes well under a second even
  // for a minute of audio, and doing it first means a failure here costs
  // nothing — the video loop hasn't started yet.
  let audioOutcome = audioPlan.outcome;
  if (audioPlan.ok) {
    try {
      await encodeAudio(audioPlan, muxer);
      audioOutcome = 'included';
    } catch {
      // A silent video is a far better outcome than no video.
      audioOutcome = 'failed';
    }
  }

  // Vehicle sprites are rasterised on demand; make sure every one this
  // project needs exists BEFORE the first captured frame, or early frames
  // would render without their vehicle.
  await applier.ensureIcons();

  // Pre-warm: seek to t=0 and give initial sources/glyphs time to load.
  applier.apply(sceneAt(project, 0));
  await settle(map, Math.max(4000, settleCapMs * 3));

  let incompleteFrames = 0;

  for (let i = 0; i < totalFrames; i++) {
    if (opts.signal?.aborted) throw new Error('export aborted');
    if (encoderError) throw encoderError;

    const tMs = (i / fps) * 1000;
    const frame = sceneAt(project, tMs);
    applier.apply(frame);
    if (!(await settle(map, settleCapMs))) incompleteFrames++;

    // Same title function the preview uses, so titles land identically.
    composite(ctx, map, mapCanvas, frame, tMs, project.format.width, width, height, { ...opts, durationMs: project.format.durationMs });

    const videoFrame = new VideoFrame(canvas, {
      timestamp: Math.round((i * 1e6) / fps),
      duration: Math.round(1e6 / fps),
    });
    encoder.encode(videoFrame, { keyFrame: i % (fps * 2) === 0 });
    videoFrame.close();

    // Backpressure: don't let the encode queue grow unbounded.
    while (encoder.encodeQueueSize > 4) await sleep(2);

    opts.onProgress?.(i + 1, totalFrames);
  }

  await encoder.flush();
  encoder.close();
  muxer.finalize();

  const buffer = isMp4 ? mp4Target.buffer : webmTarget.buffer;
  const wallMs = performance.now() - t0;

  return {
    blob: new Blob([buffer], { type: isMp4 ? 'video/mp4' : 'video/webm' }),
    ext: choice.ext,
    codec: choice.codec,
    frames: totalFrames,
    wallMs,
    msPerFrame: wallMs / totalFrames,
    realtimeFactor: wallMs / durationMs,
    audio: audioOutcome,
    audioCodec: audioPlan.ok ? audioPlan.codec : undefined,
    incompleteFrames,
  };
}

interface AudioPlan {
  ok: boolean;
  outcome: AudioOutcome;
  codec: string;
  sampleRate: number;
  channels: number;
  buffer: AudioBuffer | null;
}

const NO_AUDIO: AudioPlan = {
  ok: false,
  outcome: 'none',
  codec: '',
  sampleRate: 48000,
  channels: 2,
  buffer: null,
};

/**
 * Decide whether this export can carry audio, and render it if so.
 *
 * 48kHz throughout: Opus only speaks 48k, and AAC is happy there, so one rate
 * avoids a second resampling path that would exist purely to save nothing.
 */
async function planAudio(
  source: AudioSource | null,
  isMp4: boolean,
  durationMs: number,
): Promise<AudioPlan> {
  if (!source) return NO_AUDIO;
  if (typeof AudioEncoder === 'undefined') {
    return { ...NO_AUDIO, outcome: 'unsupported-encoder' };
  }

  const sampleRate = 48000;
  const codec = isMp4 ? 'mp4a.40.2' : 'opus';
  const channels = Math.min(2, Math.max(1, source.buffer.numberOfChannels));

  try {
    const { supported } = await AudioEncoder.isConfigSupported({
      codec,
      sampleRate,
      numberOfChannels: channels,
      bitrate: 128_000,
    });
    if (!supported) return { ...NO_AUDIO, outcome: 'unsupported-encoder' };
  } catch {
    return { ...NO_AUDIO, outcome: 'unsupported-encoder' };
  }

  const rendered = await renderExportAudio(source, durationMs, sampleRate);
  if (!rendered) return NO_AUDIO;

  return { ok: true, outcome: 'included', codec, sampleRate, channels, buffer: rendered };
}

/** AAC wants 1024-frame blocks; Opus is happy with them too. */
const AUDIO_BLOCK = 1024;

async function encodeAudio(
  plan: AudioPlan,
  muxer: {
    addAudioChunk: (
      chunk: EncodedAudioChunk,
      meta?: EncodedAudioChunkMetadata,
      timestamp?: number,
    ) => void;
  },
): Promise<void> {
  const buffer = plan.buffer!;
  const planar = planarFrom(buffer);
  const total = buffer.length;
  const channels = buffer.numberOfChannels;

  let error: Error | null = null;
  const encoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (e) => {
      error = e instanceof Error ? e : new Error(String(e));
    },
  });
  encoder.configure({
    codec: plan.codec,
    sampleRate: plan.sampleRate,
    numberOfChannels: channels,
    bitrate: 128_000,
  });

  for (let offset = 0; offset < total; offset += AUDIO_BLOCK) {
    if (error) throw error;
    const frames = Math.min(AUDIO_BLOCK, total - offset);
    // AudioData takes planar data as one buffer with the channels laid end to
    // end, so each channel's slice has to be copied into the right region.
    const block = new Float32Array(frames * channels);
    for (let c = 0; c < channels; c++) {
      block.set(planar.subarray(c * total + offset, c * total + offset + frames), c * frames);
    }
    const data = new AudioData({
      format: 'f32-planar',
      sampleRate: plan.sampleRate,
      numberOfFrames: frames,
      numberOfChannels: channels,
      timestamp: Math.round((offset / plan.sampleRate) * 1e6),
      data: block,
    });
    encoder.encode(data);
    data.close();
    while (encoder.encodeQueueSize > 8) await sleep(1);
  }

  await encoder.flush();
  encoder.close();
  if (error) throw error;
}

/** Whether this browser can encode H.264 MP4 at this size and rate. */
export async function canEncodeMp4(width: number, height: number, fps: number): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined') return false;
  const c = await pickCodec(width, height, fps);
  return !!c && c.container === 'mp4';
}

async function pickCodec(
  width: number,
  height: number,
  fps: number,
): Promise<CodecChoice | null> {
  const candidates: CodecChoice[] = [
    // H.264 High profile. Level 5.2 is what 4K at 50/60 fps needs; 5.1
    // covers 4K30 and everything smaller.
    ...(width * height > 1920 * 1088 && fps > 30 ? [{ codec: 'avc1.640034', ext: 'mp4' as const, container: 'mp4' as const }] : []),
    { codec: 'avc1.640033', ext: 'mp4', container: 'mp4' },
    { codec: 'avc1.42003d', ext: 'mp4', container: 'mp4' },
    { codec: 'vp09.00.10.08', ext: 'webm', container: 'webm' },
    { codec: 'vp8', ext: 'webm', container: 'webm' },
  ];
  for (const c of candidates) {
    try {
      const { supported } = await VideoEncoder.isConfigSupported({
        codec: c.codec,
        width,
        height,
        framerate: fps,
        bitrate: bitrateFor(width, height, fps),
      });
      if (supported) return c;
    } catch {
      /* try next */
    }
  }
  return null;
}

export function bitrateFor(width: number, height: number, fps: number, level: 'standard' | 'high' = 'standard'): number {
  // ~0.12 bits per pixel per frame for a final upload; 0.2 for footage
  // that goes into an editor (1080p30 ≈ 12 Mbps, 1080p60 ≈ 25 Mbps).
  const bps = width * height * fps * (level === 'high' ? 0.2 : 0.12);
  // 4K gets a higher ceiling, or it would be starved at the 1080p cap.
  const big = width * height > 1920 * 1088;
  const cap = level === 'high' ? (big ? 80_000_000 : 40_000_000) : big ? 45_000_000 : 20_000_000;
  return Math.min(cap, Math.max(1_000_000, Math.round(bps)));
}

/**
 * How much longer than the per-frame budget we will wait for a map that is
 * demonstrably still loading. The soft cap covers the normal case; this
 * covers the user on a slow connection, whose export should take longer
 * rather than come out full of holes.
 */
const SETTLE_HARD_MULTIPLE = 6;
const SETTLE_HARD_FLOOR_MS = 8000;

/**
 * Wait until the map has re-rendered and settled after a jumpTo/setData.
 *
 * Resolves `true` if the map genuinely finished, `false` if we gave up on it
 * and the frame about to be captured may be incomplete.
 *
 * The version this replaces had three faults, all of which only showed up
 * when a tile took real network time — which never happens against a
 * localhost test server, and always happens to a user far from the CDN:
 *
 *  1. On timeout it resolved unconditionally. It never asked whether the map
 *     had actually loaded, so a slow frame was captured half-drawn and
 *     nothing anywhere recorded that it had happened.
 *  2. `map.once('idle')` was left attached whenever the timer won the race.
 *     Over a few hundred slow frames that is a few hundred live closures,
 *     each pinning a promise, all firing together on the next idle.
 *  3. There was no ceiling distinct from the budget, so the only two
 *     available behaviours were "give up early" and "hang forever".
 */
async function settle(map: MLMap, capMs: number): Promise<boolean> {
  const hardCapMs = Math.max(SETTLE_HARD_FLOOR_MS, capMs * SETTLE_HARD_MULTIPLE);
  const started = performance.now();

  // The soft wait: what almost every frame does, and what keeps the export
  // fast when the network is behaving.
  if (await waitForIdle(map, capMs)) return true;

  // Past the budget. Before accepting a possibly-incomplete frame, ask the
  // map directly — `idle` is an event and can be missed, but these are state.
  while (performance.now() - started < hardCapMs) {
    if (isSettled(map)) return true;
    if (await waitForIdle(map, 250)) return true;
  }
  return isSettled(map);
}

/** Has the map finished everything it knows about? */
function isSettled(map: MLMap): boolean {
  try {
    // `loaded()` covers style, sources and pending tiles. `areTilesLoaded()`
    // is checked separately because a source added after style load can
    // briefly satisfy one and not the other.
    return map.loaded() && map.areTilesLoaded();
  } catch {
    // A map torn down mid-export should end the wait, not trap it.
    return true;
  }
}

function waitForIdle(map: MLMap, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (idled: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      // Removing the listener is the whole point of not using `once` here.
      map.off('idle', onIdle);
      resolve(idled);
    };
    const onIdle = () => finish(true);
    const timer = setTimeout(() => finish(false), ms);
    map.on('idle', onIdle);
    map.triggerRepaint();
  });
}

/** One finished frame: map, titles, overlays, and the chroma key if asked. */
function composite(
  ctx: CanvasRenderingContext2D,
  map: MLMap,
  mapCanvas: HTMLCanvasElement,
  frame: FrameState,
  tMs: number,
  mapCssWidth: number,
  width: number,
  height: number,
  opts: ExportOptions & { durationMs?: number },
): void {
  const titles = frame.titles;
  const box = opts.frame?.inset
    ? { x: opts.frame.inset.x, y: opts.frame.inset.y, w: opts.frame.inset.w, h: opts.frame.inset.h }
    : { x: 0, y: 0, w: width, h: height };
  const k = box.w / Math.max(1, mapCssWidth);
  const place = (ll: LngLat): [number, number] | null => {
    const p = map.project(ll as [number, number]);
    return Number.isFinite(p.x) && Number.isFinite(p.y) ? [box.x + p.x * k, box.y + p.y * k] : null;
  };
  // Anything the map left undrawn (high in the sky, behind tall terrain)
  // gets the preview's sky colours rather than black or the last frame.
  const sky = skyFill(map);
  const paintSky = (x: number, y: number, w: number, h: number) => {
    if (!sky) return;
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, sky.sky);
    g.addColorStop(0.7, sky.horizon);
    g.addColorStop(1, sky.horizon);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  };
  if (!opts.chroma) {
    paintSky(0, 0, width, height);
    ctx.drawImage(mapCanvas, 0, 0, width, height);
    opts.overlay?.(ctx, frame, tMs, width, height, place, box);
    drawTitles(ctx, titles, width, height);
    drawOverlays(ctx, width, height, opts.watermark);
    drawCredit(ctx, opts.attribution, { mode: opts.credit ?? 'corner', width, height, tMs, durationMs: opts.durationMs });
    return;
  }
  ctx.clearRect(0, 0, width, height);
  const inset = opts.frame?.inset;
  if (inset) {
    // The map in its rounded box, with a white edge so it reads as a card.
    ctx.save();
    roundRect(ctx, inset.x, inset.y, inset.w, inset.h, inset.radius);
    ctx.clip();
    paintSky(inset.x, inset.y, inset.w, inset.h);
    ctx.drawImage(mapCanvas, inset.x, inset.y, inset.w, inset.h);
    ctx.restore();
    ctx.save();
    ctx.lineWidth = inset.border;
    ctx.strokeStyle = '#ffffff';
    roundRect(ctx, inset.x, inset.y, inset.w, inset.h, inset.radius);
    ctx.stroke();
    ctx.restore();
  } else {
    ctx.drawImage(mapCanvas, 0, 0, width, height);
  }
  opts.overlay?.(ctx, frame, tMs, width, height, place, box);
  drawTitles(ctx, titles, width, height, { scrim: false });
  // On a card the credit sits inside the map's box, clear of the rounded corner.
  drawCredit(ctx, opts.attribution, {
    mode: opts.credit ?? 'corner',
    width,
    height,
    box: inset ? { x: inset.x + inset.radius * 0.35, y: inset.y, w: inset.w - inset.radius * 0.7, h: inset.h - inset.radius * 0.15 } : null,
    tMs,
    durationMs: opts.durationMs,
  });
  keyOntoChroma(ctx, width, height, opts.chroma);
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

function scaleFrame(f: NonNullable<ExportOptions['frame']>, k: number): NonNullable<ExportOptions['frame']> {
  const i = f.inset;
  return {
    width: f.width * k,
    height: f.height * k,
    inset: { x: Math.round(i.x * k), y: Math.round(i.y * k), w: Math.round(i.w * k), h: Math.round(i.h * k), radius: i.radius * k, border: i.border * k },
  };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Put the frame on the solid key colour with no soft edges.
 *
 * A soft edge is half the route and half the background, so over green it
 * comes out greenish: the fringe a keyer leaves behind around text and
 * lines. Instead every pixel is either fully the drawing (its own colour,
 * at full strength) or fully the key colour. Edges are a touch harder, and
 * nothing in the frame is a mix of the drawing and the green.
 */
export function keyOntoChroma(ctx: CanvasRenderingContext2D, width: number, height: number, hex: string): void {
  const img = ctx.getImageData(0, 0, width, height);
  const d = img.data;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3]! < 128) {
      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
    }
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

function drawOverlays(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  watermark?: string,
) {
  const pad = Math.round(width * 0.012);
  ctx.save();
  ctx.textBaseline = 'bottom';

  if (watermark) {
    ctx.textAlign = 'right';
    ctx.font = `600 ${Math.max(14, Math.round(width / 70))}px sans-serif`;
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillText(watermark, width - pad, height - pad);
  }
  ctx.restore();
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * GIF export.
 *
 * Shares the identical deterministic frame-stepping and compositing as the
 * video path — the only difference is the encoder. GIF is capped to a lower
 * frame rate by default because the format stores full palettised frames:
 * 30fps GIF is enormous and no better to look at than 12–15fps.
 */
async function exportGif(
  map: MLMap,
  applier: FrameApplier,
  project: Project,
  opts: ExportOptions,
): Promise<ExportResult> {
  const { fps, durationMs } = project.format;
  // The output frame: the map's own size, or the whole frame around a corner map.
  const k = opts.scale ?? 1;
  const width = even((opts.frame?.width ?? project.format.width) * k);
  const height = even((opts.frame?.height ?? project.format.height) * k);
  if (opts.frame && k !== 1) opts = { ...opts, frame: scaleFrame(opts.frame, k) };
  const gifFps = Math.min(fps, Math.max(2, opts.gifFps ?? 12));
  // Step through the source timeline at the GIF's own rate.
  const totalFrames = Math.max(1, Math.round((durationMs / 1000) * gifFps));
  const delayMs = Math.round(1000 / gifFps);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const mapCanvas = map.getCanvas();

  const encoder = GIFEncoder();
  const t0 = performance.now();
  const settleCapMs = opts.settleCapMs ?? 900;

  await applier.ensureIcons();
  applier.apply(sceneAt(project, 0));
  await settle(map, Math.max(4000, settleCapMs * 3));

  let incompleteFrames = 0;

  for (let i = 0; i < totalFrames; i++) {
    if (opts.signal?.aborted) throw new Error('export aborted');

    const tMs = (i / gifFps) * 1000;
    const frame = sceneAt(project, tMs);
    applier.apply(frame);
    if (!(await settle(map, settleCapMs))) incompleteFrames++;

    composite(ctx, map, mapCanvas, frame, tMs, project.format.width, width, height, { ...opts, durationMs: project.format.durationMs });

    const { data } = ctx.getImageData(0, 0, width, height);
    // Per-frame palette: maps change colour a lot across a fly-through, and
    // a single global palette would band badly.
    const palette = quantize(data, 256, { format: 'rgb565' });
    const indexed = applyPalette(data, palette, 'rgb565');
    encoder.writeFrame(indexed, width, height, { palette, delay: delayMs });

    opts.onProgress?.(i + 1, totalFrames);
    // Yield so the progress UI can paint.
    if (i % 4 === 0) await sleep(0);
  }

  encoder.finish();
  const bytes = encoder.bytes();
  const wallMs = performance.now() - t0;

  return {
    blob: new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'image/gif' }),
    ext: 'gif',
    codec: `gif-${gifFps}fps`,
    frames: totalFrames,
    wallMs,
    msPerFrame: wallMs / totalFrames,
    realtimeFactor: wallMs / durationMs,
    // GIF has no audio track. Saying so beats leaving the user to work out
    // why their soundtrack vanished.
    audio: opts.audio ? 'unsupported-format' : 'none',
    incompleteFrames,
  };
}
