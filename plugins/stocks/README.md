# Stocks

Five prices on a Times Gate, one per screen: shares, indices, currencies or crypto. Each screen shows
the name, its market (with a green dot while it's open), the price, the day's change, and a chart of
the day with a dashed line at yesterday's close. Plain pictures, so it works on any Times Gate.

## Setup
None: it starts with the NZX 50, Air New Zealand, Fisher & Paykel Healthcare, Spark and the S&P 500.
Change them in the Stocks card, up to five, as Yahoo Finance writes them:

| What | Example |
|---|---|
| NZX shares | `AIR.NZ`, `FPH.NZ` |
| ASX shares | `BHP.AX` |
| US shares | `AAPL` |
| Indices | `^NZ50`, `^GSPC` (S&P 500), `^AXJO` (ASX 200), `^DJI`, `^IXIC` |
| Currencies | `NZDUSD=X`, `NZDAUD=X` |
| Crypto (US dollars only) | `BTC-USD`, `ETH-USD` |
| Commodities | `GC=F` (gold), `CL=F` (oil) |

Tick **Keep it updated** to keep the screens current.

## How it works
- Prices come from Yahoo Finance's chart data, one request per symbol, no key needed. Each gives the
  price, yesterday's close, the trading day and its 5-minute prices.
- Each symbol is checked every 2 minutes while its market is open, every 15 while it's shut. Only
  screens whose price changed are sent again.
- The chart is placed by time across the trading day, so at 11 am it fills the morning only.

## Worth knowing
Yahoo doesn't offer this data officially, and its terms don't allow automated collection; it's widely
used for personal displays like this one, but it can change or stop without notice. If it does, the
last prices stay on the screens, marked **OLD** once they're 45 minutes out of date, and the card shows
the error. NZX and ASX prices are about 20 minutes late. If Yahoo says "too many requests", the plugin
waits 10 minutes before trying again.
