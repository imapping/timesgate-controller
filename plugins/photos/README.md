# Photos

A photo gallery kept on the controller, for showing photos on the Times Gate.

## The gallery

- **Add photos…** (or drop them on the card) uploads pictures from a phone or computer. The
  browser shrinks each one to at most 1600 pixels before sending it, so phone photos take little
  room. They're kept in the controller's `data/photos/` folder, with small copies for the card in
  `data/photos/thumbs/` and the list in `data/photos/library.json`.
- **Albums**: the Album list filters the gallery. New photos go into the album you're looking at.
  **Select…** picks photos to **Move to album…** (a new name makes a new album) or **Delete**.
  **Rename…** renames the album you're looking at.
- **Tapping a photo shows it**, stretched across all five screens or on the selected screens,
  just as the core Picture card does.

## Slideshow

**Start slideshow** plays the chosen album (or every photo) on the selected Times Gate, a slide
every few seconds (6 at the least), shuffled or in the order they were added.

- **One photo across all five**, or **a photo on each screen**. With a photo on each screen,
  one screen changes at a time.
- **Fill (crop)** or **Whole photo** (letterboxed).
- **Smooth** (on a Times Gate running custom firmware based on Pentadeck, with its stream token
  set up): the slideshow is streamed at 20 frames a second, fading from photo to photo and panning
  slowly across each one. Across all five screens, a photo is seen through the screens as through
  windows, and the pan moves across the whole photo. The Times Gate's left and right buttons
  change photo; its other buttons stop the slideshow. **This needs the custom firmware: it doesn't
  work on a stock Times Gate.**
- On a stock Times Gate (or with Smooth off), the slideshow is kept updated the ordinary way and
  the picture changes as each slide ends. Uploading five screens takes a few seconds, so slides
  of 10 seconds or more work best.

The Buttons card can use `photos.slideshow` (on / off), `photos.next` and `photos.prev`.

## Privacy

Anyone on your home network who can open the controller's page can see, add and delete photos,
as with everything else on the page. Photos stay on the controller and are never sent anywhere
but your Times Gates.
