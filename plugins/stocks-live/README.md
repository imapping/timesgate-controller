# Stocks Live

**This does not work on a stock Times Gate.** It needs custom firmware based on [Pentadeck](https://github.com/lesyhau/pentadeck), with video support added. The stock Divoom firmware can't take live video. A public repository for the custom firmware is coming soon.

A stock exchange price tape: up to twelve prices crawl smoothly across the screens at 20 frames a
second, each with its change for the day and a small chart of the day. The first screen can hold a
market clock: the time, whether the main market (the first symbol on a real exchange) is open, and
when it closes. Times Gates on stock firmware can use the Stocks plugin instead (five prices, one per screen).

## Setup
None beyond the device token (entered once per Times Gate, in the card, shared with the other live
plugins). It starts with the NZX 50, six NZ and Australian prices, the S&P 500, Apple, NZD/USD,
Bitcoin and gold; change them in the card, as Yahoo Finance writes them (`AIR.NZ`, `BHP.AX`, `AAPL`,
`^NZ50`, `^GSPC`, `NZDUSD=X`, `BTC-USD`, `GC=F`).

## How it works
- Prices come from Yahoo Finance's chart data, one request per symbol, no key needed.
- While the tape plays, each symbol is checked every 2 minutes while its market is open, every 15
  while it's shut. Nothing is fetched while it isn't playing (except when the card is open).
- The tape is drawn once per price change and slid along each frame, so it costs the controller little.
- Any button on the Times Gate stops it. Action: `stocks-live.toggle` (play / stop).

## Worth knowing
Yahoo doesn't offer this data officially, and its terms don't allow automated collection; it's widely
used for personal displays like this one, but it can change or stop without notice. If it does, the
last prices keep scrolling, in amber, and the clock screen says OUT OF DATE after 45 minutes. NZX and
ASX prices are about 20 minutes late.
