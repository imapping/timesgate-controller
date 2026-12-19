// Draws one frame. Runs in the page (the preview) and in server.js (the Times Gate), so it only
// uses the canvas it's given. One global name (helloLive) because page scripts share one scope.

const helloLive = {
  // ctx: a 2D context, 128 high and as wide as the wall the screens are windows in (tg.stream.wall(),
  // gaps included: the controller cuts the gaps out); t: seconds since it started.
  draw(ctx, message, t) {
    const W = ctx.canvas.width;
    // Background: slow colour bands flowing left to right.
    const g = ctx.createLinearGradient(0, 0, W, 0);
    for (let i = 0; i <= 5; i++) g.addColorStop(i / 5, `hsl(${(i * 50 - t * 25) % 360 + 360}, 70%, 16%)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, 128);

    // The message, drifting right to left and round again, with a gentle bob.
    const text = String(message || 'Hello');
    ctx.font = '800 64px system-ui, "Segoe UI", sans-serif';
    ctx.textBaseline = 'middle';
    const width = ctx.measureText(text).width + 160, x = W - (t * 60) % (W + width);
    ctx.fillStyle = '#fff';
    ctx.fillText(text, x, 68 + Math.sin(t * 2) * 10);
  },
};

if (typeof module === 'object') module.exports = helloLive;
