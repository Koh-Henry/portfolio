---
title: "PrecisionArena"
summary: "An aim trainer where the server decides every ranked shot."
card: "Aim trainer, with a teammate"
result: "On a simulated bad network, cut the time a round loses from 1.11 s to 0.05 s"
line: "Aim trainer. The server decides every ranked shot. With a teammate."
part: "The ranked server, the game client and most of the later protocol"
with: "A teammate"
when: "Nov 2026 – now"
stack: ["C#", ".NET 10", "Godot 4.7", "SQLite"]
repo: "https://github.com/Koh-Henry/PrecisionArena"
order: 1
team: true
palette: { ground: "#F6CBD4", ink: "#4A0F24", dot: "#2DC92A", onDot: "#4A0F24" }
hero:
  src: "../../assets/pictures/precision-arena-result.webp"
  alt: "An official ranked result in PrecisionArena, with score, accuracy and global rank. Sample data."
  focus: center
overview:
  - "You click targets for 60 seconds and get a score. Practice works offline. Ranked signs in through Steam and goes on a global board."
  - "In ranked, the game never reports a score. It sends clicks, and the server works out the rest."
diagram:
  intro:
    - "Select any part, or follow one shot."
  follow: "Follow one shot"
  example: "One ranked shot, from click to leaderboard"
  start: round
  layers:
    - name: "Game, in Godot"
      parts:
        - id: input
          label: "Screens and input"
          text: "Draws the arena and records each click. In ranked it shows what the server says, and never keeps its own score."
        - id: practice
          label: "Offline practice"
          text: "Runs a full round on your own PC with no server or Steam. These results stay local and can never become ranked."
    - name: "Connection"
      parts:
        - id: wss
          label: "Sign-in and standings"
          text: "A secure web connection for Steam sign-in, the lobby and the leaderboard. The game checks that it has reached the right server."
        - id: udp
          label: "Round channel"
          text: "Encrypted UDP, used only while a round is running. Each message is repeated until the other side confirms it."
    - name: "Ranked server, in .NET"
      parts:
        - id: identity
          label: "Steam identity"
          text: "Checks each player's Steam ticket, so a result belongs to a real account."
        - id: round
          label: "Round control"
          text: "Owns the clock and the targets. Positions come from a secret key made for each round, which the game never receives."
        - id: writer
          label: "Result writer"
          text: "Saves the result and its replay together. If the save fails, nothing is awarded. If it can't tell whether the save worked, it says so and doesn't try again."
    - name: "Storage"
      parts:
        - id: db
          label: "Results, replays and rankings"
          text: "In SQLite, on the server only. The game can ask for standings but can't write to them."
    - name: "Shared code, inside both the game and the server"
      parts:
        - id: sim
          label: "Simulation"
          text: "The rules of a round: timing, movement and hit tests. It has no game engine code, so the same version runs in both places. My teammate wrote the original."
        - id: proto
          label: "Protocol"
          text: "The exact shape and size limit of every message. Anything else is refused."
  steps:
    - part: input
      title: "You click"
      text: "The game sends where you clicked, which target you saw and when. It doesn't say whether you hit."
    - part: udp
      title: "The click travels"
      text: "It goes over encrypted UDP and is repeated until the server confirms it. A lost packet doesn't hold up your next click."
    - part: round
      title: "The server takes over"
      text: "It checks your timing against its own clock."
    - part: sim
      title: "Hit or miss"
      text: "The simulation works out where the target was at that moment, and whether you hit it."
    - part: writer
      title: "The round ends"
      text: "The server totals the round, then saves the result and its replay together."
    - part: db
      title: "Now it's official"
      text: "Only after the save is confirmed does the game show your score and rank."
---

## What failed first

Ranked rounds first ran over a secure web connection. When one packet goes missing there, everything behind it waits. On a simulated bad network, a round lost more time than my limit. Time is lost while the game shows a target somewhere the server doesn't have it.

<table><caption>Average time lost in a 60-second round</caption><thead><tr><th scope="col">Network</th><th scope="col">Limit</th><th scope="col">Before</th><th scope="col">After</th></tr></thead>
<tbody><tr><td>100 ms round trip, 1% packet loss</td><td>0.5 s</td><td>1.11 s</td><td><b>0.05 s</b></td></tr><tr><td>150 ms round trip, 2% packet loss</td><td>1 s</td><td>3.63 s</td><td><b>0.27 s</b></td></tr></tbody></table>

Rounds now use encrypted UDP, and each message repeats until it's confirmed. The cost is a second connection to test and maintain.

## Limits

A modified game can't send a fake score. A bot that plays within the rules can still earn a real one, so I don't call it cheat-proof.

## Who built what

My teammate: the original simulation, the first protocol and the project setup.

Me: the ranked server, the game client and most of the later protocol.
