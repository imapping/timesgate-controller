# News

The five latest headlines from [FreeNewsApi](https://www.freenewsapi.io), one per screen. Each screen
shows the story's topic (as a coloured tag), how long ago it was published, the headline (as big as
fits), and the publisher. They're plain pictures, so this works on any Times Gate, stock firmware too.

## Setup
1. Sign up at freenewsapi.io for a free API key (5,000 requests a day, 2 a second).
2. Paste it into the News card from the computer running the controller, or one it trusts (not a
   phone). It's checked before it's saved, kept in `data/news.json`, and never sent to the page.
3. Choose where stories come from (New Zealand publishers, or all publishers), a topic (or all), and
   optional search words.

## How it works
- Every 15 minutes it asks for the latest English stories (`/v1/news`) and takes the newest five,
  dropping the same headline from a second publisher.
- The API's country filter means where a story is *available*, not where it's from, so New Zealand
  news comes from choosing publishers: NZ Herald, RNZ, 1News and Newstalk ZB at first, with The
  Spinoff and Interest.co.nz to add (Stuff and the Otago Daily Times had no recent stories). The API
  takes one publisher per request, so each is asked in turn, half a second apart (it allows two
  requests a second), and the newest are mixed, at most two from one publisher.
- With "All" topics, each new story's topic comes from its details (`/v1/details`), asked for once
  per story and kept. A check costs one request per publisher plus one per new story: about 1,000
  a day at most, well inside the free allowance. Topics are the API's own, so now and then one is off
  (cricket tagged as rugby).
- With "Keep it updated" on, only screens whose story (or its age) changed are sent again.

FreeNewsApi's terms allow headlines on a dashboard like this. Showing the publisher's name, as each
screen does, is what they recommend. Their docs are thin, so filters may behave differently from
what the names suggest.

Action: `news.check` (check now).
