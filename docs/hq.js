// High-quality video export, frame by frame (WebCodecs + MP4 muxer).
// Each frame is drawn at its exact time and encoded at a high bitrate, so nothing is dropped
// and the phone never has to keep up in real time. If the app is paused (another app, screen
// locked), the work waits and carries on when the app is open again.
import { Muxer, ArrayBufferTarget } from './vendor/mp4-muxer.mjs';

export const hqSupported = () => typeof window.VideoEncoder === 'function' && typeof window.VideoFrame === 'function';

export const AUDIO = { codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 };
export async function hqAudioSupported() {
  if (typeof window.AudioEncoder !== 'function' || typeof window.AudioData !== 'function') return false;
  try { return !!(await AudioEncoder.isConfigSupported(AUDIO)).supported; } catch { return false; }
}

export async function pickVideoConfig(width, height, fps) {
  for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42002a']) {
    const cfg = { codec, width, height, bitrate: 20_000_000, framerate: fps, avc: { format: 'avc' } };
    try { if ((await VideoEncoder.isConfigSupported(cfg)).supported) return cfg; } catch {}
  }
  throw new Error('this phone cannot encode H.264 here');
}

export const visible = () => document.visibilityState === 'visible' ? Promise.resolve()
  : new Promise((res) => document.addEventListener('visibilitychange', function f() { if (document.visibilityState === 'visible') { document.removeEventListener('visibilitychange', f); res(); } }));

export function seek(video, t) {
  return new Promise((res, rej) => {
    if (Math.abs(video.currentTime - t) < 0.0005 && video.readyState >= 2) return res();
    const to = setTimeout(() => { video.removeEventListener('seeked', ok); document.visibilityState === 'visible' ? rej(new Error('the video stopped seeking')) : res(seek(video, t)); }, 6000);
    function ok() { clearTimeout(to); res(); }
    video.addEventListener('seeked', ok, { once: true });
    video.currentTime = t;
  });
}

// Audio of [start, end] at `level`, with 30 ms fades so the cut makes no click.
async function audioSlice(file, start, end, level) {
  const buf = await file.arrayBuffer();
  const off = new OfflineAudioContext(AUDIO.numberOfChannels, 1, AUDIO.sampleRate);
  const dec = await off.decodeAudioData(buf);
  const sr = dec.sampleRate, a = Math.floor(start * sr), b = Math.min(dec.length, Math.floor(end * sr)), n = Math.max(0, b - a);
  const fade = Math.floor(0.03 * sr);
  const chans = [0, 1].map((c) => {
    const src = dec.getChannelData(Math.min(c, dec.numberOfChannels - 1)), out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = src[a + i] * level * Math.min(1, i / fade, (n - 1 - i) / fade);
    return out;
  });
  return { sr, n, chans };
}

// draw(ctx, video, t): renders one frame at clip time t (seconds from the start).
export async function encodeClip({ video, file, start, end, level = 1, fps = 30, draw, onProgress = () => {}, wantAudio = true }) {
  const canvas = document.createElement('canvas'); canvas.width = 1080; canvas.height = 1920;
  const ctx = canvas.getContext('2d');
  await seek(video, start); draw(ctx, video, 0);
  const width = canvas.width, height = canvas.height;
  const vcfg = await pickVideoConfig(width, height, fps);

  let audio = null;
  if (wantAudio && level > 0) audio = await audioSlice(file, start, end, level); // throws if it can't be read

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target, fastStart: 'in-memory', firstTimestampBehavior: 'offset',
    video: { codec: 'avc', width, height, frameRate: fps },
    ...(audio ? { audio: { codec: 'aac', numberOfChannels: AUDIO.numberOfChannels, sampleRate: audio.sr } } : {}),
  });
  let failure = null;
  const venc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => (failure ||= e) });
  venc.configure(vcfg);

  if (audio) {
    const aenc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: (e) => (failure ||= e) });
    aenc.configure({ ...AUDIO, sampleRate: audio.sr });
    const step = 1024;
    for (let i = 0; i < audio.n; i += step) {
      const k = Math.min(step, audio.n - i), data = new Float32Array(k * 2);
      data.set(audio.chans[0].subarray(i, i + k), 0); data.set(audio.chans[1].subarray(i, i + k), k);
      const ad = new AudioData({ format: 'f32-planar', sampleRate: audio.sr, numberOfFrames: k, numberOfChannels: 2, timestamp: Math.round(i / audio.sr * 1e6), data });
      aenc.encode(ad); ad.close();
    }
    await aenc.flush(); aenc.close();
  }

  const frames = Math.max(1, Math.round((end - start) * fps)), us = 1e6 / fps;
  for (let i = 0; i < frames; i++) {
    await visible();
    if (failure || venc.state === 'closed') throw new Error('the phone stopped the encoder (' + (failure?.message || 'closed') + ')');
    const t = i / fps;
    await seek(video, start + t);
    draw(ctx, video, t);
    const f = new VideoFrame(canvas, { timestamp: Math.round(i * us), duration: Math.round(us) });
    venc.encode(f, { keyFrame: i % (fps * 2) === 0 }); f.close();
    while (venc.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 4));
    onProgress((i + 1) / frames);
  }
  await venc.flush(); venc.close();
  if (failure) throw failure;
  muxer.finalize();
  return new Blob([target.buffer], { type: 'video/mp4' });
}
