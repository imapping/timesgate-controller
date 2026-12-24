# Now Playing

A full-screen page showing what's playing, for a separate display: a small HDMI screen on the Pi, a
tablet, an old phone or a TV. It draws nothing on the Times Gate.

Open `http://<controller>:8080/plugins/nowplaying/now.html` (add `?kiosk` on a touch screen to hide
the mouse pointer). For a screen plugged into the Pi, `scripts/install-kiosk.sh` shows it full-screen
from boot, with no desktop needed (see "A screen on the Pi" in the main README). The page reloads itself
when it's updated on the controller, so a screen left on for weeks picks up changes.

It shows:
- **Spotify**, while a song plays: its cover (640 px), title, artist, album and year, and a progress bar.
- **Vinyl**, while it's listening: the record's cover (from your Discogs collection when it matches),
  the side and track, and a progress bar when the track's length is known (a side chosen from Discogs,
  or a track Vinyl has learned). Between tracks, or before anything is recognised, it says what Vinyl is doing.
- **Radio**, while it's switched on: the station's song with its cover, album and year (and a progress
  bar from the second song on, once its start has been seen), or the station's name between songs.
- A paused Spotify song, when Vinyl isn't listening and the radio is off.
- Otherwise a large clock.

With nothing playing, the screen dims after 2 minutes and stays a clock. Music starting, or a
touch, brings it back to full brightness (a touch on a dimmed screen only wakes it, so it never presses
a button by accident). Vinyl listening counts as playing, even between tracks. Change when it dims with
`?dim=` in minutes, or 0 for never. To have it go black after a while too, add `?dark=` in minutes, e.g.
`now.html?kiosk&dim=5&dark=30`. On the Pi's screen, set them with `KIOSK_URL` when running
`install-kiosk.sh`. Black still leaves the screen's backlight on.

By touch:
- **★** makes the song a favourite (the same favourites as the main page).
- **Identify** asks Vinyl what's playing now.
- **Listen to the record** (on the clock screen) switches Vinyl's listening on. It switches itself off
  after the usual time.

The page asks `GET /api/nowplaying/now` every 2 seconds. Vinyl and Spotify each answer from what they
already know, so this uses no AudD/ACRCloud requests and no extra Spotify calls (they're shared, every 3 s).

Needs the Spotify and/or Vinyl plugins. Either one alone works.

## On a TV

The card's **On the TV** part shows this page on a smart TV: the cover, song, artist and album, or a big
clock while nothing plays. Tested on a Samsung The Frame (2021).

The TV can't keep a web page open for us, so the controller draws the page (`now.html?tv=push`, which leaves out the
buttons, progress bar and corner clock) as a 3840×2160 picture with a hidden Chromium, and tells the TV over DLNA
to show it. The TV fetches it from a small web server of the plugin's own on port 8766 (each picture needs a
path of its own: a Samsung refuses a new picture whose address differs only after the `?`). A new picture goes when the song changes, and each minute
while nothing plays (for the clock).

Keeping it quick on a Raspberry Pi:
- The Chromium stays open while the TV is on (driven over its DevTools pipe), and the controller hands the
  page each song (`window.tgShow`), so a picture takes about a second instead of starting a browser each time.
  The first one after switching on takes several seconds. If the open browser fails, it goes back to a
  fresh Chromium for each picture (`now.html?tv`) for ten minutes.
- In that mode the blurred cover behind everything is drawn small on a canvas and stretched: a 4K CSS blur
  with no graphics chip took about 3 seconds per picture.
- The TV checks for a new song every 5 seconds, and also just after a Spotify song should end (from its
  length and position), so a song that plays to the end changes on the TV within a second or two. The Spotify
  lookup's 3-second cache runs out early then too; it never asks Spotify more than once a second. Skipping
  a song by hand still waits for the next 5-second check.

### Switching it on and off

- **The card:** Show on the TV / Stop on the TV (in Now Playing's card).
- **The button box:** the actions *Now Playing on the TV*, *off the TV* and *on/off the TV*.
- **Auto:** with *Put it on the TV when music starts* ticked, it comes on when Spotify, Vinyl or the radio starts playing.

It stops by itself:
- when the TV is switched to something else with its remote (it doesn't take the screen back; with auto on, it
  comes back only the next time music starts after a stop),
- after the set minutes with nothing playing (10 by default; 0 never),
- when the TV hasn't answered for two minutes (it's off or in standby: it doesn't answer then).

Stopping it from the card or a button also takes the picture off the TV.

Auto can't tell whether someone is watching something on the TV, so it can take over the screen when music
starts. Leave it off if that would annoy.

### Setup

- Enter the TV's IP address in the card (under *The TV's address*) (from the computer running the controller, or one it trusts). Give the
  TV a fixed address in the router.
- The TV must be able to reach the controller on port 8766. On Windows that may need a firewall rule.
- The first time, the TV asks on screen whether to allow the controller's computer: choose Allow. Until then it
  refuses every picture ("Action Failed").
- Chromium (Pi) or Chrome/Edge (Windows) must be installed. The Pi kiosk install already includes Chromium.
