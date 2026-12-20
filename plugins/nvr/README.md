# Cameras (a very basic NVR)

Watches up to five cameras for movement, keeps a list of what it saw, and shows the cameras live on the
Times Gate, one per screen.

**Showing them on the Times Gate needs custom firmware based on Pentadeck: a stock Times Gate can't do
it.** A repo for the firmware will be public soon. Everything else (watching, events, recording, the card)
works with any Times Gate, or none.

## Cameras
Up to five, set up in the card under **Cameras and recording** (from the computer running the controller,
or a trusted one):
- **ESP32-CAM**: `http://<its address>:81/stream` with the usual CameraWebServer sketch.
- **Any camera with an MJPEG stream** over http, or a **JPEG snapshot** address (asked about 5 times a second).
- **Test cameras**: `test:front-door` plays `data/nvr/test/cam-front-door.mjpeg` round and round as if it
  were live. The synthetic footage made by the custom firmware's `video/cams.py` (front door, driveway,
  back yard, side gate at night, street) goes there; with those files present, a new setup starts with
  all five.

## What it does
- **Watches for movement** on the controller, all the time: each picture, 5 times a second, is compared
  with a slowly learned background in a 32 x 24 grid. Sensitivity is set per camera. **Ignore areas…**
  in the camera's live view lets you paint the parts where movement is normal (trees, washing, a busy
  road). A change over half the picture at once is taken as the light changing and ignored.
- **Events**: each burst of movement (until 5 seconds without any, 2 minutes at most) becomes an event
  with a snapshot at its busiest moment. Cameras with **Record** ticked also keep a clip, from 3 seconds
  before the movement started. It's recorded as the camera sends it (MJPEG), then turned into an H.264
  MP4 when the event ends, often a tenth of the size (2 to 4 times smaller on the grainy test footage),
  with ffmpeg running at low priority, one clip at a time. Without ffmpeg (on a Pi: `sudo apt install
  ffmpeg`), clips stay MJPEG, and any left over are converted once it's there. Click an event to see it;
  MP4 clips play with the usual video controls. Clips can be downloaded.
- **Keeps the disk in check**: events older than the days set, or beyond the space set (2 GB to start),
  are deleted, oldest first.
- **On the Times Gate**: each screen shows one camera, cropped square, with its name and the time, a red
  frame while it sees movement and a blinking red dot while it records. Any button there stops it.
- **Show on motion** (off to start): when something moves, the cameras come up on any Times Gate that
  isn't showing anything else (no video, no plugin kept updated), and go away again after the seconds set
  without movement.

Actions for the buttons: `nvr.toggle` (cameras on / off on the Times Gate), `nvr.popup` (show on motion on / off).

Files: settings in `data/nvr.json`; the event list in `data/nvr/events.json`; snapshots and clips in
`data/nvr/rec/<day>/`. The pictures and clips can be seen by anyone on the home network who can open the
controller's page; changing the setup and deleting need the computer running it, or a trusted one.
