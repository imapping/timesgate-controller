// The printer's camera: its RTSPS stream (port 322, user bblp, the access code), read with ffmpeg while
// something watches it. Only the stream's key frames are decoded (about one a second), each turned into a
// 960 x 540 JPEG, which keeps the Pi's work small (about a tenth of one core). The printer offers the
// stream only with LAN Only Liveview turned on in its network settings.
const { spawn } = require('child_process');

const WIDTH = 960;
const IDLE_MS = 20 * 1000;            // nobody watching for this long: stop ffmpeg
const STALL_MS = 15 * 1000;           // no picture for this long: start again

function camera({ url, log }) {
  let ff = null, want = 0, idleTimer = null, retry = null, retryMs = 3000, watchdog = null;
  const cam = { frame: null, at: 0, seq: 0, error: '', running: false, listeners: new Set() };

  function run() {
    clearTimeout(retry);
    if (ff || !want) return;
    const u = url();
    if (!u) { cam.error = 'the printer isn\'t set up'; return; }
    let buf = Buffer.alloc(0), err = '';
    const args = ['-hide_banner', '-loglevel', 'error', '-rtsp_transport', 'tcp', '-timeout', '10000000',
      '-skip_frame', 'nokey', '-i', u, '-an', '-fps_mode', 'passthrough', '-vf', `scale=${WIDTH}:-2`, '-q:v', '5',
      '-f', 'image2pipe', '-c:v', 'mjpeg', '-'];
    try { ff = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (e) { cam.error = 'ffmpeg couldn\'t start: ' + e.message; return; }
    const me = ff;
    cam.running = true; cam.startedAt = Date.now();
    ff.on('error', e => { cam.error = e.code === 'ENOENT' ? 'ffmpeg isn\'t installed (on a Pi: sudo apt install ffmpeg)' : e.message; });
    ff.stderr.on('data', d => { err = (err + d).slice(-400); });
    ff.stdout.on('data', d => {
      buf = buf.length ? Buffer.concat([buf, d]) : d;
      // Each JPEG from ffmpeg's encoder ends at the first FF D9.
      for (;;) {
        const end = buf.indexOf(Buffer.from([0xff, 0xd9]));
        if (end < 0) break;
        const start = buf.indexOf(Buffer.from([0xff, 0xd8]));
        const j = start >= 0 && start < end ? Buffer.from(buf.subarray(start, end + 2)) : null;
        buf = buf.subarray(end + 2);
        if (!j) continue;
        cam.frame = j; cam.at = Date.now(); cam.seq++; cam.error = ''; retryMs = 3000;
        for (const fn of cam.listeners) try { fn(j); } catch { }
      }
      if (buf.length > 4e6) buf = Buffer.alloc(0);
    });
    ff.on('close', code => {
      if (ff !== me) return;
      ff = null; cam.running = false;
      if (!want) return;
      // Never show the address: it holds the access code.
      const why = err.replace(/rtsps?:\/\/[^\s]*/g, 'the camera').trim().split('\n').pop();
      if (!cam.error || cam.at) cam.error = /refused|No route|timed out|Connection/i.test(why)
        ? 'no answer from the camera (is LAN Only Liveview on in the printer\'s network settings?)'
        : /401|Unauthorized/i.test(why) ? 'the camera refused the access code'
        : why || `ffmpeg stopped (${code})`;
      log(`Camera: ${cam.error}; trying again in ${Math.round(retryMs / 1000)} s`);
      retry = setTimeout(run, retryMs);
      retryMs = Math.min(retryMs * 2, 60 * 1000);
    });
  }
  function kill() {
    clearTimeout(retry);
    if (ff) { const p = ff; ff = null; cam.running = false; p.kill('SIGTERM'); setTimeout(() => { try { p.kill('SIGKILL'); } catch { } }, 3000); }
  }

  // A watcher: the page's live view, or the Times Gate. The returned function lets go.
  cam.watch = () => {
    want++;
    clearTimeout(idleTimer);
    if (!watchdog) watchdog = setInterval(() => { if (ff && cam.at && Date.now() - cam.at > STALL_MS && Date.now() - cam.startedAt > STALL_MS) { log('Camera: no pictures; starting again'); kill(); run(); } }, 5000);
    if (!ff) run();
    let done = false;
    return () => {
      if (done) return;
      done = true;
      if (--want > 0) return;
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => { if (!want) { kill(); clearInterval(watchdog); watchdog = null; cam.error = ''; } }, IDLE_MS);
    };
  };
  cam.restart = () => { kill(); cam.frame = null; cam.at = 0; cam.error = ''; if (want) run(); };
  cam.stop = () => { want = 0; kill(); clearTimeout(idleTimer); clearInterval(watchdog); watchdog = null; };
  cam.watching = () => want;
  return cam;
}

module.exports = { camera };
