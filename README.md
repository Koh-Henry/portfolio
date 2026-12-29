# Henry Koh's portfolio

One site with two front pages. `/` is formal and quick to read. `/creative/` is for playing with. A switch at the top moves between them, and both lead to the same project pages.

It's a static [Astro](https://astro.build/) site in TypeScript and plain CSS, built and hosted by Vercel. It has no UI framework, animation library or 3D library, and no cookies. Vercel Web Analytics counts the visits.

## The dot

One dot runs through the site. It comes from the target in PrecisionArena, an aim trainer that's one of the projects here.

- On `/`, it's the full stop after "Hi, I'm Henry".
- On the switch, it's the knob. Switching to the creative side grows it until it fills the screen.
- On `/creative/`, it's the full stop after HENRY, and a target that starts a 15-second aim round. On the last screen it grows into the page.
- On project pages, it marks the selected part of the diagram and your place in the contents list.

## Rules apart from drawing

`src/lib` holds the rules: how a round is scored, how the letters move and collide, what each diagram step shows, how the liquid flows. These files never touch the page. Time and randomness are passed in, so the tests in `tests/unit` can run them without a browser.

`src/scripts` handles input and draws the results.

## Run it

You need Node 24.

```sh
npm ci
npm run dev
```

## Check it

The page tests, the link check and Lighthouse read the built site, so build first. The page tests also need Playwright's browsers.

```sh
npx playwright install chromium firefox webkit
npm run build
```

| Command | What it checks |
|---|---|
| `npm test` | The rules in `src/lib`, and the colors |
| `npm run test:pages` | The pages in Chromium, Firefox and a phone-sized WebKit, including accessibility (axe), layout shift, sideways scrolling, script size and share tags |
| `npm run check:links` | Links and anchors within the site |
| `npm run lighthouse` | Lighthouse scores. Needs Chrome |
| `npm run test:speed` | Late frames with the processor slowed four times. Run it with nothing else going on |

`npm run build` also type-checks, and fails if a content file is missing a field. GitHub runs everything except the speed test on each push.

`npm run images` redraws the share picture and Login System's picture from the HTML files in `scripts/images`.

## Add a project

1. Put its picture in `src/assets/pictures`.
2. Copy a file in `src/content/projects`, rename it and edit it. The file name becomes the address.

A project without a picture has a drawing on its card instead. Make it a component like `LoginDrawing.astro`, and add it to `drawings` in `ProjectCard.astro`. The creative page still needs a picture, set as `front` in place of `hero`.

Both front pages and the project pages pick it up. `order` sets where it comes, and `draft: true` hides it. `result` is the one thing it achieved, for its card. A project needs a `## Limits` section, and a team project also needs `part`, which says what you did yourself, and `## Who built what`.

Each job is one file too, in `src/content/experience`.

Some page tests list the projects and jobs by name, to catch one going missing. After adding one, add it to `creative.spec.ts`, `formal.spec.ts` and, for a project, `project.spec.ts` in `tests/pages`.

## Fonts

- [EB Garamond](https://github.com/octaviopardo/EBGaramond12), by The EB Garamond Project Authors
- [Anybody](https://github.com/Etcetera-Type-Co/Anybody), by The Anybody Project Authors

Both are under the [SIL Open Font License 1.1](https://openfontlicense.org), and are served from the site itself.
