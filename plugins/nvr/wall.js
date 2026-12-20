// Draws the Times Gate's view of the cameras, one per screen, in tg.stream's drawing thread:
// each picture cropped square, its name and the time, a red frame while it sees movement and a
// blinking dot while it records. state: { clock, blink, tiles: [{ name, jpeg (only when new), online, motion, rec }] }
const { Image, createCanvas } = require('@napi-rs/canvas');

const FONT = 'bold 10px system-ui, "Segoe UI", sans-serif';
// Each camera's last picture, cropped square to 128 x 128, as pixels. A picture is decoded (in the
// background, into an Image reused for that camera) and drawn once on a canvas of its own, then pasted
// into each frame: a canvas keeps every picture ever drawn on it while it lives, so the stream's own
// canvas, which lives as long as the stream, never draws one.
const tiles = [], images = [], loading = [];
function take(k, jpeg) {
  if (loading[k]) return;                     // still decoding the last one: skip this picture
  const img = images[k] || (images[k] = new Image());
  loading[k] = true;
  img.onload = () => {
    const c = createCanvas(128, 128).getContext('2d'), s = Math.min(img.width, img.height);
    c.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 128, 128);
    tiles[k] = c.getImageData(0, 0, 128, 128);
    loading[k] = false;
  };
  img.onerror = () => { loading[k] = false; };
  img.src = Buffer.from(jpeg.buffer, jpeg.byteOffset, jpeg.byteLength);
}

function label(ctx, text, x, y, right) {
  ctx.font = FONT;
  const w = Math.ceil(ctx.measureText(text).width);
  const left = right ? x - w - 4 : x;
  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  ctx.fillRect(left, y, w + 4, 13);
  ctx.fillStyle = '#eee';
  ctx.textBaseline = 'top';
  ctx.fillText(text, left + 2, y + 1);
}

function frame(ctx, st) {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 640, 128);
  for (let k = 0; k < 5; k++) {
    const t = st.tiles[k], x = k * 128;
    if (!t) {
      ctx.fillStyle = '#111';
      ctx.fillRect(x + 1, 1, 126, 126);
      continue;
    }
    if (t.jpeg) try { take(k, t.jpeg); } catch { loading[k] = false; }
    if (t.online && tiles[k]) ctx.putImageData(tiles[k], x, 0);
    else {
      ctx.fillStyle = '#1a1a1a';
      ctx.fillRect(x, 0, 128, 128);
      ctx.fillStyle = '#888';
      ctx.font = FONT;
      ctx.textAlign = 'center';
      ctx.fillText('NO SIGNAL', x + 64, 60);
      ctx.textAlign = 'left';
    }
    label(ctx, t.name.toUpperCase(), x + 3, 3, false);
    label(ctx, st.clock, x + 125, 112, true);
    if (t.motion) {
      ctx.strokeStyle = '#e61e14';
      ctx.lineWidth = 3;
      ctx.strokeRect(x + 1.5, 1.5, 125, 125);
    }
    if (t.rec && st.blink) {
      ctx.fillStyle = '#e61e14';
      ctx.beginPath();
      ctx.arc(x + 117, 10, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

module.exports = { frame };
