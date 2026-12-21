// Timelapses of prints: while a print runs, one camera picture every few seconds is added to an MJPEG file
// (pictures skipped while it's paused). When the print finishes, fails or is stopped, ffmpeg makes it an
// H.264 MP4 at 30 pictures a second, with the last picture kept as its cover. Kept in data/printer/timelapse/,
// deleted after the days set (0: kept). A recording survives a restart of the controller: it carries on in the
// same file if the print is still going, and is finished if it isn't.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const FPS = 30;
const SOI = Buffer.from([0xff, 0xd8]), EOI = Buffer.from([0xff, 0xd9]);
const EVERY = [2, 5, 10, 30, 60];          // seconds between pictures
const KEEP = [0, 1, 3, 7, 14, 30, 90];     // days (0: until deleted)

function timelapses({ dir, cam, s, log, save, update }) {
  s.timelapse ??= { on: false, every: 10, keepDays: 14 };
  fs.mkdirSync(dir, { recursive: true });
  let rec = null;                 // { id, job, start, out, frames, last, letGo, listener }
  let busy = false;               // making an MP4
  const pending = [];             // ids waiting for their MP4

  const pad = n => String(n).padStart(2, '0');
  const stamp = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const safe = t => String(t || 'print').replace(/[^\w .-]+/g, '').trim().replace(/\s+/g, '-').slice(0, 40) || 'print';
  const file = (id, ext) => path.join(dir, id + ext);
  const validId = id => /^[\w.-]{1,80}$/.test(String(id || '')) && !String(id).includes('..');
  const metaOf = id => { try { return JSON.parse(fs.readFileSync(file(id, '.json'), 'utf8')); } catch { return null; } };
  const writeMeta = m => fs.writeFileSync(file(m.id, '.json'), JSON.stringify(m));
  // The pictures in a recording's file: how many, and the last one.
  function scan(id) {
    let data;
    try { data = fs.readFileSync(file(id, '.mjpeg')); } catch { return { n: 0, last: null }; }
    let n = 0, at = 0, lastStart = -1;
    for (;;) {
      const a = data.indexOf(SOI, at);
      if (a < 0) break;
      const b = data.indexOf(EOI, a + 2);
      if (b < 0) break;
      n++; lastStart = a; at = b + 2;
    }
    return { n, last: lastStart >= 0 ? data.subarray(lastStart, at) : null };
  }

  function begin(view) {
    const now = new Date();
    // Carry on with the recording a restart cut short, if it's the same print.
    const was = s.tlCurrent && metaOf(s.tlCurrent);
    const id = was && was.job === view.job ? was.id : `${stamp(now)}-${safe(view.job)}`;
    const m = was && was.id === id ? { ...was, frames: scan(id).n } : { id, job: view.job || 'print', start: Date.now(), frames: 0, state: 'recording' };
    writeMeta(m);
    s.tlCurrent = id; save();
    rec = { ...m, out: fs.createWriteStream(file(id, '.mjpeg'), { flags: 'a' }), last: 0, paused: false };
    rec.out.on('error', e => log(`Timelapse: could not save (${e.message})`));
    rec.listener = j => {
      if (!rec || rec.paused || Date.now() - rec.last < s.timelapse.every * 1000 - 300) return;
      rec.last = Date.now();
      rec.out.write(j); rec.frames++; rec.cover = j;
      if (rec.frames % 30 === 1) { writeMeta({ ...metaOf(rec.id), frames: rec.frames }); update(); }
    };
    cam.listeners.add(rec.listener);
    rec.letGo = cam.watch();
    log(`Timelapse: recording ${m.job}` + (was && was.id === id ? ' (carrying on)' : ''));
    update();
  }
  function end(how) {
    if (!rec) return;
    const r = rec;
    rec = null;
    cam.listeners.delete(r.listener);
    r.letGo();
    s.tlCurrent = null; save();
    const m = { ...metaOf(r.id), frames: r.frames, end: Date.now(), result: how, state: 'making' };
    writeMeta(m);
    r.out.end(() => {
      // Count the pictures in the file (the running count can be short after a restart), and keep the last as the cover.
      const got = scan(r.id);
      m.frames = got.n;
      if (!r.cover) r.cover = got.last;
      writeMeta(m);
      if (r.cover) fs.writeFileSync(file(r.id, '.jpg'), r.cover);
      if (m.frames < 2) { remove(r.id); log('Timelapse: too few pictures to keep'); update(); return; }
      pending.push(r.id);
      next();
    });
    update();
  }
  // Make the MP4s one at a time, at low priority.
  function next() {
    if (busy) return;
    const id = pending.shift();
    if (!id) return;
    const m = metaOf(id);
    if (!m || !fs.existsSync(file(id, '.mjpeg'))) return next();
    busy = true;
    const tmp = file(id, '.mp4.part');
    const cmd = process.platform === 'win32' ? ['ffmpeg'] : ['nice', '-n', '10', 'ffmpeg'];
    const ff = spawn(cmd[0], [...cmd.slice(1), '-hide_banner', '-loglevel', 'error', '-y', '-f', 'mjpeg', '-framerate', String(FPS),
      '-i', file(id, '.mjpeg'), '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-f', 'mp4', tmp], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    ff.stderr.on('data', d => { err = (err + d).slice(-300); });
    ff.on('error', () => { });
    ff.on('close', code => {
      busy = false;
      const now = metaOf(id);
      if (code === 0 && now) {
        fs.renameSync(tmp, file(id, '.mp4'));
        fs.rmSync(file(id, '.mjpeg'), { force: true });
        writeMeta({ ...now, state: 'ready', bytes: fs.statSync(file(id, '.mp4')).size });
        log(`Timelapse ready: ${now.job} (${Math.round(now.frames / FPS)} s)`);
      } else {
        fs.rmSync(tmp, { force: true });
        if (now) writeMeta({ ...now, state: 'failed', error: code == null || code < 0 ? 'ffmpeg isn\'t installed' : err.trim().split('\n').pop() || `ffmpeg stopped (${code})` });
      }
      update();
      next();
    });
  }

  // Called with every report: start, pause or finish the recording as the print goes.
  function check(view) {
    const going = ['printing', 'preparing', 'paused'].includes(view.state);
    if (!rec && going && s.timelapse.on) begin(view);
    if (rec) {
      rec.paused = view.state !== 'printing';
      if (['finished', 'failed', 'idle'].includes(view.state)) end(view.state === 'idle' ? 'stopped' : view.state);
    }
    // A recording cut short by a restart, with the print over since: finish it.
    if (!rec && !going && view.state !== 'offline' && view.state !== 'setup' && s.tlCurrent) {
      const m = metaOf(s.tlCurrent);
      s.tlCurrent = null; save();
      if (m) { rec = { ...m, out: fs.createWriteStream(file(m.id, '.mjpeg'), { flags: 'a' }), listener: () => { }, letGo: () => { } }; end('finished'); }
    }
  }

  function list() {
    let names = [];
    try { names = fs.readdirSync(dir).filter(f => f.endsWith('.json')); } catch { }
    return names.map(f => metaOf(f.slice(0, -5))).filter(Boolean)
      .map(m => rec && rec.id === m.id ? { ...m, frames: rec.frames, state: 'recording' } : m)
      .map(m => ({ ...m, seconds: Math.round((m.frames || 0) / FPS * 10) / 10, hasCover: m.state === 'recording' || fs.existsSync(file(m.id, '.jpg')) }))
      .sort((a, b) => b.start - a.start);
  }
  function remove(id) {
    if (!validId(id)) throw Object.assign(new Error('No such timelapse'), { status: 404 });
    if (rec && rec.id === id) throw Object.assign(new Error('It\'s still recording: it can be deleted once the print ends.'), { status: 400 });
    for (const ext of ['.mp4', '.mp4.part', '.mjpeg', '.jpg', '.json']) fs.rmSync(file(id, ext), { force: true });
  }
  function prune() {
    const days = s.timelapse.keepDays;
    if (!days) return;
    for (const m of list()) if (m.state !== 'recording' && m.state !== 'making' && (m.end || m.start) < Date.now() - days * 86400000) {
      remove(m.id); log(`Timelapse deleted after ${days} days: ${m.job}`);
    }
  }
  function options(b) {
    const t = s.timelapse;
    if (typeof b.on === 'boolean') t.on = b.on;
    if (EVERY.includes(Number(b.every))) t.every = Number(b.every);
    if (KEEP.includes(Number(b.keepDays))) t.keepDays = Number(b.keepDays);
    save();
    prune();
  }
  // Finish what a restart left: MP4s not made yet.
  for (const m of list()) if (m.state === 'making' && m.id !== s.tlCurrent) { pending.push(m.id); }
  next();

  return {
    check, list, remove, prune, options, file, validId, metaOf,
    status: () => ({ ...s.timelapse, recording: rec ? { id: rec.id, frames: rec.frames, paused: rec.paused } : null }),
    stop: () => { if (rec) { cam.listeners.delete(rec.listener); rec.letGo(); rec.out.end(); rec = null; } },   // (keeps s.tlCurrent to carry on)
  };
}

module.exports = { timelapses, EVERY, KEEP };
