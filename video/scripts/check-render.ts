import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dirname } from "node:path";
import { RenderInternals } from "@remotion/renderer";
import {
  BEAT,
  CITIES,
  DURATION,
  FPS,
  HEIGHT,
  PWA,
  SCENES,
  WIDTH,
} from "../src/timeline";

const movie = process.argv[2] ?? "out/MetroChanIntro.mp4";
const rate = 8000;
const run = (type: "ffmpeg" | "ffprobe", args: string[]) => {
  const binary = RenderInternals.getExecutablePath({
    type,
    indent: false,
    logLevel: "error",
    binariesDirectory: null,
  });
  const lib = dirname(binary);
  return execFileSync(binary, ["-v", "error", ...args], {
    env: {
      ...process.env,
      DYLD_LIBRARY_PATH: lib,
      LD_LIBRARY_PATH: lib,
      PATH:
        process.platform === "win32"
          ? `${lib};${process.env.PATH}`
          : process.env.PATH,
    },
    maxBuffer: 16 * 1024 * 1024,
  });
};

const probe = JSON.parse(
  run("ffprobe", [
    "-count_frames",
    "-show_streams",
    "-of",
    "json",
    movie,
  ]).toString(),
);
const video = probe.streams.find(
  (stream: { codec_type: string }) => stream.codec_type === "video",
);
const audio = probe.streams.find(
  (stream: { codec_type: string }) => stream.codec_type === "audio",
);
assert.deepEqual(
  [
    video.codec_name,
    video.width,
    video.height,
    video.r_frame_rate,
    Number(video.nb_read_frames),
  ],
  ["h264", WIDTH, HEIGHT, `${FPS}/1`, DURATION],
);
assert.equal(audio.codec_name, "aac");
assert.equal(audio.channels, 2);
for (const stream of [audio, video]) {
  assert.ok(Math.abs(Number(stream.start_time)) < 1 / FPS);
  assert.ok(Math.abs(Number(stream.duration) - DURATION / FPS) < 1 / FPS);
}

function samples(file: string) {
  const wav = run("ffmpeg", [
    "-xerror",
    "-i",
    file,
    "-map",
    "0:a:0",
    "-ar",
    String(rate),
    "-ac",
    "1",
    "-c:a",
    "pcm_s16le",
    "-f",
    "wav",
    "pipe:1",
  ]);
  for (let pos = 12; pos + 8 <= wav.length; ) {
    const length = wav.readUInt32LE(pos + 4);
    if (wav.toString("ascii", pos, pos + 4) === "data")
      return new Int16Array(
        wav.buffer,
        wav.byteOffset + pos + 8,
        Math.floor((wav.length - pos - 8) / 2),
      );
    pos += 8 + length + (length % 2);
  }
  throw new Error(`No PCM data: ${file}`);
}

const score = samples("public/metrochan-beat.mp3");
const encoded = samples(movie);
const anchors = Object.values(SCENES).map((scene) => scene.from + BEAT);
for (const [scene, actions] of [
  [SCENES.cities, CITIES],
  [SCENES.pwa, PWA],
] as const) {
  for (const local of Object.values(actions)) {
    assert.ok(local % BEAT === 0 && local < scene.duration);
    anchors.push(scene.from + local);
  }
}
anchors.push(DURATION - 2 * BEAT);
const offsets = anchors.map((frame) => {
  const start = Math.round((frame / FPS) * rate);
  let best = -1,
    delay = 0;
  for (let shift = -640; shift <= 640; shift++) {
    let cross = 0,
      sourceEnergy = 0,
      outputEnergy = 0;
    for (let sample = start - 160; sample < start + 1440; sample += 4) {
      const ref = score[sample],
        out = encoded[sample + shift];
      cross += ref * out;
      sourceEnergy += ref * ref;
      outputEnergy += out * out;
    }
    const match = cross / Math.sqrt(sourceEnergy * outputEnergy);
    if (match > best) {
      best = match;
      delay = shift;
    }
  }
  assert.ok(
    best > 0.88 && Math.abs(delay) < rate / FPS,
    `Frame ${frame}: correlation ${best.toFixed(3)}, lag ${(delay / rate) * 1000} ms`,
  );
  return { frame, match: best, delay };
});
console.log(
  `${video.nb_read_frames} frames / ${audio.duration}s stereo AAC. ${offsets.length} musical checkpoints: worst lag ${((Math.max(...offsets.map((item) => Math.abs(item.delay))) * 1000) / rate).toFixed(2)} ms; lowest correlation ${Math.min(...offsets.map((item) => item.match)).toFixed(3)}.`,
);
