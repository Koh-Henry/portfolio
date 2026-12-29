---
title: "Login System"
summary: "Keeps users and admins apart, down to the database."
card: "Users and admins, kept apart"
result: "Built to replace a login system with 11 serious problems"
line: "Keeps users and admins apart, down to the database."
when: "Jul – Sep 2026"
stack: ["Django", "React", "TypeScript", "PostgreSQL", "Valkey", "Docker"]
order: 2
team: false
palette: { ground: "#16284C", ink: "#EFE8DA", dot: "#FFB547", onDot: "#16284C" }
front: "../../assets/pictures/login-front.webp"
overview:
  - "It handles sign-up, login, password resets and account support. Each side has its own website, service, cache and database tables, and both run the same login code."
  - "I started it after a review of an earlier login system turned up 11 critical or high-severity problems. Most came from replacing the framework's own login tools with custom ones, copied into two services. This version uses the framework's tools and keeps the rules in one place."
shortHeadings:
  "If the admin service is broken into": "If it's broken into"
diagram:
  intro:
    - "One side reaches into the other in only one place: admins can look up, disable or sign out a user."
    - "Users are on the left and admins are on the right. Select any part, or follow one admin login."
  follow: "Follow one login"
  example: "One admin login, from password to session"
  start: aapi
  layers:
    - name: "Websites, in React"
      parts:
        - id: usite
          label: "User site"
          text: "Where people sign up, log in, reset a password and sign out their other devices. It holds no login token. To know who's signed in, it asks the server."
        - id: asite
          label: "Admin site"
          text: "Where admins look up a user, disable an account or sign out its devices. It has its own address and its own login cookie."
    - name: "Services, in Django"
      parts:
        - id: uapi
          label: "User service"
          text: "Handles sign-up, email checks, login and password resets. Its database account can't open the admin tables at all."
        - id: aapi
          label: "Admin service"
          text: "Handles admin login and user support. It can look up, disable or sign out a user, but the database won't show it their password hash."
    - name: "Database, PostgreSQL"
      parts:
        - id: udata
          label: "User data"
          text: "Accounts, sessions, login attempts and a record of events. Passwords are stored only as Argon2id hashes."
        - id: adata
          label: "Admin data"
          text: "Admins live in their own tables, so changing a field can't turn a user into an admin. The database also records every change to an admin account, even one made outside the app."
    - name: "Caches, in Valkey, one beside each service"
      parts:
        - id: ucache
          label: "User cache"
          text: "Quick copies of sessions, and counts of failed logins. The database has the real record, so losing the cache signs nobody out."
        - id: acache
          label: "Admin cache"
          text: "The same job for admins, in its own container. The two sides share nothing here."
    - name: "Shared code, inside both services"
      parts:
        - id: pass
          label: "Password check"
          text: "One set of login rules, so a fix reaches both sides. An unknown email and a wrong password get the same reply."
        - id: code
          label: "Login codes"
          text: "Six-digit codes from an authenticator app, plus recovery codes that work once each. Admins must use them. Users can't turn them on yet."
        - id: boot
          label: "Settings check"
          text: "A service refuses to start if a secret is missing, or if it finds both sides using the same one."
  steps:
    - part: asite
      title: "An admin signs in"
      text: "They enter an email and password, and the site sends both to the admin service."
    - part: acache
      title: "Too many tries?"
      text: "Before checking the password, the service looks up recent failures for that account and network address. After five, each failure doubles the wait, up to 15 minutes."
    - part: pass
      title: "The password is right"
      text: "That isn't enough to sign in. It only starts a five-minute window to enter a code."
    - part: code
      title: "The code is checked"
      text: "A wrong code counts as a failed login. Going back to the password step doesn't buy more guesses."
    - part: adata
      title: "Now they're signed in"
      text: "Only now is a signed-in session saved. It ends after 8 hours, or after 30 minutes without use."
---

## What failed first

I restarted the cache while signed in. The database holds every session, so the next request should have worked. It returned a server error.

The bigger problem was underneath. Failed logins were counted only in the cache, so losing it meant either no limit on password guesses or nobody able to log in.

<table class="words-only"><caption>When the cache is down</caption>
<thead><tr><td></td><th scope="col">Before</th><th scope="col">After</th></tr></thead>
<tbody><tr><td>People already signed in</td><td>Server error</td><td><b>Stay signed in</b></td></tr><tr><td>Limit on password guesses</td><td>Kept only in the cache</td><td><b>Counted from the database</b></td></tr></tbody></table>

A cache can make login faster, but it can't be the only thing protecting it. The cost is slower requests until the cache is back.

## If the admin service is broken into

The database enforces the split, not only the code. Someone who breaks in and runs their own SQL is still held to these limits on user accounts:

<table><caption>What the admin service can do to a user account</caption>
<thead><tr><th scope="col">Action</th><th scope="col">Database says</th></tr></thead>
<tbody><tr><td>See name, email and status</td><td>Allowed</td></tr><tr><td>Change the name or status, or sign out its devices</td><td>Allowed</td></tr><tr><td>Read the password hash</td><td><b>Refused</b></td></tr><tr><td>Change the password or email</td><td><b>Refused</b></td></tr></tbody></table>

The cost is that Django's usual queries ask for every column and get refused, so I wrote these few by hand.

## Limits

The admin service can still read the keys of active user sessions, so a break-in there could take over someone who's signed in.

It also isn't online yet. The part that would add HTTPS and keep the admin site off the public internet is designed but not built.
