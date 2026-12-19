// Drawing live video frames in a thread of their own (tg.stream with `render`), so heavy drawing
// doesn't hold up the rest of the controller. Also: fit(), the JPEG quality shared with stream.js.
const { isMainThread, parentPort, workerData } = require('worker_threads');

const { createCanvas } = require('@napi-rs/canvas');

const TARGET = 14 * 1024;      // bigger frames decode too slowly on the Times Gate at 20 frames/s

// Frames wider than 640 are a wall with the five screens as windows in it, as the videos are made:
// the four strips of wall between them are left out, so what moves across carries on behind them.
let cutCanvas = null;
function cut(src) {
  if (src.width === 640) return src;
  const gap = (src.width - 640) / 4;
  cutCanvas = cutCanvas || createCanvas(640, 128);
  const c = cutCanvas.getContext('2d');
  for (let i = 0; i < 5; i++) c.drawImage(src, Math.round(i * (128 + gap)), 0, 128, 128, i * 128, 0, 128, 128);
  return cutCanvas;
}

// Encode a 640x128 canvas, settling on a quality that keeps frames small enough. q: { now, max }.
async function fit(canvas, q) {
  canvas = cut(canvas);
  let buf = await canvas.encode('jpeg', q.now);
  if (buf.length > TARGET && q.now > 40) {
    q.now = Math.max(40, q.now - (buf.length > TARGET * 1.5 ? 10 : 4));
    buf = await canvas.encode('jpeg', q.now);
  } else if (buf.length < TARGET * 0.6 && q.now < q.max) q.now += 1;
  return buf;
}

if (isMainThread) module.exports = { fit };
else {
  require('./fonts');
  globalThis.makeCanvas = (w, h) => createCanvas(w, h);
  const mod = require(workerData.file);
  const canvas = createCanvas(workerData.width || 640, 128), ctx = canvas.getContext('2d');
  const q = { now: workerData.quality, max: workerData.quality };
  // { state } in: the module's frame(ctx, state) draws it. { jpeg, quality } or { error } out.
  parentPort.on('message', async ({ state }) => {
    try {
      mod.frame(ctx, state);
      const buf = await fit(canvas, q);
      parentPort.postMessage({ jpeg: buf, quality: q.now });
    } catch (e) { parentPort.postMessage({ error: e.message }); }
  });
}
