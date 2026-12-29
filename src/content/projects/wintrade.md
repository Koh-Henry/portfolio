---
title: "WinTrade"
summary: "Replays a trading day without peeking at what comes next."
card: "Market replay, no peeking ahead"
result: "On a made-up day, showed one rule saving $990 and an equally accurate one costing $990"
line: "Replays a trading day without peeking at what comes next."
when: "Dec 2026 – now"
stack: ["Python", "TypeScript", "SQLite"]
order: 3
team: false
palette: { ground: "#F3DC7B", ink: "#0F3F3A", dot: "#FF5A36", onDot: "#141414" }
hero:
  src: "../../assets/pictures/wintrade-replay.webp"
  alt: "WinTrade at 10:08 in a replay of a fictional stock, with a price chart, a finished trade that made $3.80 and a paper account"
  focus: left
overview:
  - "A trading rule is easy to test badly. If the test uses a price before anyone could have known it, the rule looks better than it is. WinTrade plays back a market day one minute at a time, and a rule only sees what had arrived by then."
  - "It's for paper trading only. There's no broker connection, and every price on this page is made up."
shortHeadings:
  "When a price is corrected later": "Corrected prices"
  "Being right isn't enough": "Skipped trades"
diagram:
  intro:
    - "Select any part, or follow the trade in the picture."
  follow: "Follow one trade"
  example: "One trade, from Step to its $3.80 result"
  start: clock
  layers:
    - name: "Browser, in TypeScript"
      parts:
        - id: controls
          label: "Playback controls"
          text: "Play, pause, step and reset. The page can ask for the next minute, but it can't send a price or a finished trade."
        - id: view
          label: "Chart and journal"
          text: "Draws only what the server sends. Later prices never reach the browser, so there's nothing to find by digging through the page."
    - name: "Local server, in Python"
      parts:
        - id: gate
          label: "Request check"
          text: "Only this computer can reach the server. Commands need a private token from the open page, and they run one at a time."
        - id: clock
          label: "Replay clock"
          text: "Decides what time it is in the replay and which prices had arrived by then. Everything later stays hidden."
    - name: "Deciding"
      parts:
        - id: strat
          label: "Strategies"
          text: "Rules that look at finished minutes and suggest a trade. Four can run side by side with separate accounts, so if one fails, the others carry on."
        - id: filters
          label: "Loss filters"
          text: "Two small models estimate how a suggested trade will turn out on average. It's blocked only if both vote against it."
    - name: "Paper trading"
      parts:
        - id: risk
          label: "Risk limits"
          text: "Caps each trade by cash, position size and possible loss. Everything is counted in whole cents and whole shares."
        - id: fills
          label: "Order fills"
          text: "Waits at least a second, then needs a fresh quote with enough shares. It can fill part of an order, or nothing while trading is halted."
    - name: "Storage, in SQLite"
      parts:
        - id: journal
          label: "Trade journal"
          text: "Saves each trade together with the replay time, so a crash can't leave one without the other."
        - id: prices
          label: "Starting prices"
          text: "Each run keeps its own copy of the prices it began with. New prices start a new run, so old results don't change."
  steps:
    - part: controls
      title: "You press Step"
      text: "The browser asks for the next minute. It doesn't send a time or a price."
    - part: clock
      title: "It's now 10:00"
      text: "The server lets in the minute that just finished. Everything after 10:00 stays hidden."
    - part: strat
      title: "A rule wants to buy"
      text: "The price rose during that minute, so the rule asks for ten shares."
    - part: fills
      title: "The order waits"
      text: "It can't use the 10:00 price, which is already past. At 10:01 it buys at $100.03, the asking price plus one cent."
    - part: journal
      title: "The trade is saved"
      text: "The purchase and the new time are saved together. If saving fails, the clock doesn't move."
    - part: view
      title: "You see the result"
      text: "The sale at 10:07 goes the same way. After $1 in fees, the trade made $3.80."
---

## When a price is corrected later

Market data often gets corrected after the fact. Using the corrected number too early is a way of peeking, so every price carries the time it became usable.

<table><caption>Shares traded in the 09:58 minute</caption>
<thead><tr><th scope="col">Replay time</th><th scope="col">What WinTrade shows</th></tr></thead>
<tbody><tr><td>10:04</td><td>10,431</td></tr><tr><td>10:05, once the correction is usable</td><td><b>10,611</b></td></tr></tbody></table>

Past decisions stay put too. In one test, I corrected the exact price a trade was based on, and the trade kept its original reason and result.

The cost is extra work. Each step recalculates the trades, and the replay stops if they don't match the saved ones.

## Being right isn't enough

I also wanted to know if skipping a trade was a good call. WinTrade simulates the trades a rule turned down, without touching the account's cash.

On one made-up day, two rules each skipped two trades, and each was right about one of them.

<table><caption>Right equally often, with opposite results</caption>
<thead><tr><th scope="col">Rule</th><th scope="col">Right</th><th scope="col">Result</th></tr></thead>
<tbody><tr><td>Skip bets on a rise</td><td>1 of 2</td><td><b>Saved $990</b></td></tr><tr><td>Skip bets on a fall</td><td>1 of 2</td><td><b>Cost $990</b></td></tr></tbody></table>

So a skip is scored by the money it saved or cost, not by how often the rule was right. That means simulating every trade, even the ones that never happened.

## Limits

The prices are made up, so nothing here shows that a strategy makes money. It shows that the replay and the accounting work.

It runs on one computer, with no live prices, and it's still in progress.
