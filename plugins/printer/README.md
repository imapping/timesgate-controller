# 3D printer

A Bambu Lab printer's progress on the Times Gate, read straight from the printer on your network.

- **Screen 1:** printing, paused, done or failed, with a progress ring and the job's name.
- **Screen 2:** the time left and when it'll be done (or when it finished).
- **Screen 3:** the layer, with a stack that fills up; while it gets ready, what it's doing (heating, levelling…).
- **Screen 4:** the nozzle, bed and chamber temperatures, with their targets while heating.
- **Screen 5:** the filament slots (AMS and the spool at the back), the one in use outlined.

When a print finishes or fails, the rainbow edge light comes on (on the Times Gates with alerts on).
It can also put the printer on the Times Gate when a print starts. Buttons can use `printer.refresh`
and `printer.test`.

## Camera

The card's **Camera** section shows the printer's camera live, with an orange box for the part the
Times Gate shows. **Show on Times Gate** puts that band of the picture across screens 1 to 4, with the
progress on screen 5 (the percent, the time left and the layer), or across all five screens. Zoom,
Across and Up / down move the box. It can also come on by itself when a print starts, instead of the
progress screens. Buttons can use `printer.camera` (pressed again, it stops).

It needs:
- **LAN Only Liveview** turned on in the printer's network settings. LAN Only itself can stay off, so
  Bambu Handy and cloud printing keep working.
- **ffmpeg** on the computer running the controller (on a Pi: `sudo apt install ffmpeg`).
- A Times Gate with the custom firmware (it's live video).

The camera is read only while the card's Camera section is open or a Times Gate shows it, and stops
20 seconds after that. The printer streams 1080p H.264 over RTSPS (port 322, user `bblp`, the access
code). Only its key frames are decoded, about one a second, which costs a Pi about a tenth of one core.
Tested on a P2S; X1 and H2 printers use the same stream. P1 and A1 printers use a different camera
feed (port 6000), which this doesn't read.

## Timelapses

With **Record a timelapse of each print** ticked (in the card's **Timelapses** section), the camera is
read for the whole of each print and a picture kept every 2, 5, 10, 30 or 60 seconds (paused time is
left out). When the print finishes, fails or is stopped, the pictures become an MP4 at 30 pictures a
second: with one every 10 seconds, an hour of printing is a 12 second video. Each one is listed with
its last picture, and can be played, downloaded or deleted (deleting from the computer running the
controller or a trusted one). They're deleted by themselves after 1 to 90 days, or kept until deleted.

They're saved in `data/printer/timelapse/` (the pictures as `.mjpeg` while recording, then `.mp4`,
`.jpg` for the cover and `.json` for the details). A recording carries on if the controller restarts
during the print. Needs the same as the camera: LAN Only Liveview and ffmpeg.

## Setting it up

From the printer's screen:
- its **IP address** and **access code** (in its network / LAN settings);
- its **serial number** (on its Device page).

Enter them in the card's **Printer** section, on the computer running the controller (or one it
trusts). The access code is kept in `data/printer.json` and never sent to the page. Reserve the
printer's address in your router so it doesn't change.

Leave the printer in its normal mode: the plugin doesn't need LAN Only or Developer Mode, so Bambu
Handy and cloud printing keep working. If the card says the printer **refused the access code** even
though it's right, that printer's firmware only lets Bambu's own apps read it in normal mode.

## How it works

The printer has a small MQTT server (port 8883, TLS, user `bblp`, the access code as the password).
The plugin subscribes to `device/<serial>/report`; the printer sends what changed about once a second
while printing, and a full report when asked (`pushall`, at connect and every 10 minutes). Nothing goes
through Bambu's cloud, and the plugin never sends the printer any commands besides asking for that report.

The printer's certificate is signed by Bambu's own authority, so it isn't checked: use it only on your
own network.

Newer printers may report some things differently. `GET /api/printer/raw` (trusted computers only)
shows the printer's whole last report, to see what it sends.

Unofficial: not made by or affiliated with Bambu Lab.
