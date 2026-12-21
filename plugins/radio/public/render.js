// Radio: screen 5 while the next song waits out the delay ("UP NEXT", its title and artist, or an ad break),
// drawn with Spotify's helpers (spotify/public/render.js) in the same colours as the other screens.
// Runs in the page (the preview) and in server.js.
function rdHelpers() {
  return typeof window === 'undefined' ? require('../../spotify/public/render.js') : { spCanvas, spText, SP_FONT };
}
function rdNextPart(next, art) {
  const { spCanvas, spText, SP_FONT } = rdHelpers();
  const bg = art ? art.bg : '#121214', accent = art ? art.accent : '#1ed760';
  const [c, g] = spCanvas(128, bg);
  g.font = SP_FONT(11, 700); g.fillStyle = accent; g.textBaseline = 'middle'; g.textAlign = 'left';
  g.fillText('UP NEXT', 8, 14);
  if (next.song) {
    spText(g, next.title, 8, 24, 112, 62, 3, 22, 11, '#ffffff');
    spText(g, next.artist, 8, 88, 112, 34, 2, 15, 10, '#d0d0d8', 600);
  } else spText(g, 'An ad break', 8, 24, 112, 80, 2, 20, 12, '#d0d0d8', 700);
  return { key: 'next:' + (next.song ? next.title + '|' + next.artist : 'ads') + bg, jobs: [{ screen: 4, frames: [c] }] };
}
// parts: renderSpotify's; next: { song, title, artist } or null. Screen 5 shows what's next while there is one.
function rdWithNext(parts, next, art) {
  return next ? parts.map(p => (p.jobs.some(j => j.screen === 4) ? rdNextPart(next, art) : p)) : parts;
}

if (typeof module === 'object') module.exports = { rdWithNext };
