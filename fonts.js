// Fonts for drawing on the controller (plugin-host.js, and stream-worker.js in its own thread).
const fs = require('fs');
const path = require('path');
const { GlobalFonts } = require('@napi-rs/canvas');

// Screens use `system-ui, "Segoe UI", sans-serif`. Linux (a Raspberry Pi) has no Segoe UI, so use Noto
// Sans (installed by scripts/install-pi.sh), or else DejaVu Sans, under those names.
if (process.platform !== 'win32' && !GlobalFonts.has('Segoe UI')) {
  for (const dir of ['/usr/share/fonts/truetype/noto', '/usr/share/fonts/truetype/dejavu']) {
    let files = [];
    try { files = fs.readdirSync(dir).filter(f => /^(NotoSans|DejaVuSans)(-(Regular|Medium|SemiBold|Bold|ExtraBold|Black))?\.ttf$/.test(f)); } catch {}
    for (const f of files) for (const name of ['Segoe UI', 'system-ui']) GlobalFonts.registerFromPath(path.join(dir, f), name);
    if (files.length) break;
  }
}
