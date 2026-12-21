# Radio

What an internet radio station is playing, on the Times Gate (in Spotify's layout: the cover, the song,
the artist, the album), on Now Playing, and in the listening log. It starts with **The Sound** (NZ).

## How it knows

Stations that stream over HLS (an address ending in `.m3u8`, as the Rova app and the stations' own
players use) send a small playlist naming the last few chunks of audio, and some label each chunk
with the song:

```
#EXTINF:8.000,title="Neil Young - Powderfinger",artist="Neil Young - Powderfinger"
```

Adverts and station idents are labelled differently (on The Sound, `url="214283:15352:"`, a number
for each spot), and show as the station, "Between songs".

The plugin reads that playlist every 5 seconds (a few kilobytes; no audio is fetched) and splits
"Artist - Title". Anything else (the station's name, a show, an ad break) shows the station instead.
The cover, album and year are looked up through Spotify (when it's connected) and Apple's search, as
Vinyl does.

## Using it

It can't tell whether you're listening (the radio plays on another device), so switch it on with
**I'm listening** while you are, or from a button on the box ("Radio: on / off", `radio.toggle`, which also shows the radio on that Times Gate when it switches on). It switches itself off
after the time set (4 hours to start), so it doesn't fill the listening log when you've forgotten.

- **Now Playing** shows the radio when Spotify isn't playing and Vinyl isn't listening.
- **The listening log** gets each song after it's been on for 30 seconds (source `radio`).
- **Delay:** players run behind the live stream (about 30 seconds for Rova on The Sound), so each song
  is held back by the delay set in the card before it shows or is logged. If the Times Gate changes
  before you hear the new song, make it longer; if after, shorter. Just after switching on, it shows
  what the stream is on straight away.
- **Up next:** while a new song waits out the delay, screen 5 shows it ("UP NEXT", its title and
  artist, or "An ad break"), then goes back to the album when it starts.

## Stations

Add others in the card's **Stations** section (from the computer running the controller, or one it
trusts): a name and the stream's `.m3u8` address. Stations that don't label their stream with the
song show only the station's name. Settings are in `data/radio.json`.
