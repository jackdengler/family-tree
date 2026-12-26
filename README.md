# The Dengler Family Tree

An interactive, single-page ancestor-tree website for the Dengler family, built as
a digital heirloom. It is a fully static site — no build step is required to view
it and it has **zero runtime dependencies** except Google Fonts.

## What it is

- A centered, generational ancestor tree (root person at the bottom on desktop; a
  vertically-stacked, indented outline on mobile).
- Collapsible/expandable branches, click-to-open person detail modals, a debounced
  keyboard-navigable search that expands and jumps to a person, and a persisted
  dark/light theme.
- **Collateral relatives** (uncles, aunts, grand-aunts — people in the data who are
  on nobody's direct ancestor line) don't get tree nodes, but they ARE searchable:
  selecting one opens their detail modal directly. Every modal has a **Family**
  section (Parents / Spouse / Children / Siblings) with clickable links that
  navigate modal-to-modal, and ancestor cards with off-line children show a subtle
  "+N more children" chip that opens the modal at the Family section.
- Built with **Tailwind CSS** (precompiled to a static stylesheet) and
  **vanilla JavaScript**. Custom heirloom detailing (paper texture, connectors,
  animations) lives in `css/custom.css`.
- **Password-protected.** No identifying family data is present on the page until a
  visitor unlocks the archive with a passphrase. The data ships **encrypted**
  (AES-256-GCM) and is decrypted in the browser with the Web Crypto API.

## Project layout

```
index.html          Page shell (relative asset paths for GitHub Pages project sites)
css/tailwind.css     Precompiled Tailwind utilities (committed; do not edit by hand)
css/custom.css       Heirloom styling layered on top of Tailwind
js/data.enc.js       window.FAMILY_DATA_ENC — encrypted family data (ciphertext only)
js/app.js            Unlock gate + all interactivity (tree, modal, search, theme)
.nojekyll            Tells GitHub Pages to serve files as-is
js/modern.js         Modern design (fan chart, panel, Timeline, Places, Summary, Research)
css/modern.css       Styles for the modern design
js/geo.js            Generated public map data, loaded on demand
js/geo-lookup.js     Offline place-name matching
tools/               Build tooling — Tailwind CLI + encrypt-data.mjs (NOT deployed)
```

## Two designs

The archive has two interchangeable interfaces over the same decrypted data:

- **Classic** (`js/app.js`, `css/custom.css`) — the original parchment map. Hidden for now: set
  `SHOW_CLASSIC` to `true` in `js/app.js` to bring back the switch described below.
- **Modern** (`js/modern.js`, `css/modern.css`) — a fan chart coloured by grandparent
  line (Compact, or Blanks with equal places and gaps for missing people), a side panel per person, and Timeline, Places, Summary and Research views.

Switch with **New look** in the classic header and **Classic** in the modern one. The
choice is remembered on that device (`localStorage`, `dengler-design`).

**Places** works entirely offline: `js/geo.js` bundles the base map and a gazetteer, and
`js/geo-lookup.js` matches place names in the browser, so no family place is ever sent
to a mapping service. Both load only when Places is first opened. County, region and
country matches are marked approximate; anything it cannot match is listed under "not on
map". To pin a place exactly, add an optional top-level `places` object to the data:

```js
places: { "Siennów, Galicia": [49.96, 22.5] }   // exact place text -> [lat, lon]
```

Regenerate the bundled map data with `cd tools && npm install && npm run build:geo`.
Map data: Natural Earth, US Census, and GeoNames (CC BY 4.0).

## Starting person

The menu beside **Family Tree** sets whose family is shown: the person the archive was written for,
their brothers and sisters, or their first cousins. The list comes from the family data, so a cousin
added there appears by itself. For anyone else, every view keeps only the people related to them, and
relationships are worked out from their side. The choice is remembered on that device.

## Photos

The **Photos** view shows pictures and clippings listed in the encrypted family data. The picture
files are in `photos/`, encrypted with the same key as the scans, so the passcode opens them and
nothing else is needed. The originals and the build script stay in the owner's private repository.

## Grandparents' lines

A second menu narrows every view to one grandparent's side of the starting person's family: anyone
who shares an ancestor with that grandparent, and the people those relatives married. The other
grandparents' lines are left out. Research counts and the Origins panel are worked out from that
grandparent. The choice is remembered on the device.

## Stories

The **Stories** view lists short true tales from `stories` in the encrypted family data, in the
order given there. Each has a title, a date line, the text, the people it concerns and its sources.
When another starting person is chosen, only stories about that person's relatives are shown.

## Privacy gate & encryption

On load the site shows a full-screen **unlock gate** styled as an iPhone-style
numeric passcode: a row of progress dots (one per digit — the count derives from
`PASSCODE_LENGTH` in `js/app.js`, currently 8) above an iOS-style circular keypad
(1–9, then blank / 0 / delete). Digits can be entered by tapping the keypad or by
typing on a physical keyboard (number keys enter, Backspace deletes); the typed
digits are never shown — only the dots fill. When the last digit is entered the
code **auto-submits**: `app.js` derives an AES-256-GCM key from the digits via
PBKDF2 (SHA-256, 310,000 iterations) and attempts to decrypt `js/data.enc.js`. A
wrong code produces an AES-GCM authentication failure, which the app catches by
shaking the dot row, announcing "Wrong passcode", and clearing the dots. On success
the gate fades away and the tree renders. **Nothing identifying — no names, dates,
or places — exists in the page, its source, or its network payload before unlock**;
`js/data.enc.js` contains only base64 ciphertext, salt and IV. To change the code
length, adjust `PASSCODE_LENGTH` and re-encrypt the data with a code of that length.

The derived key bytes are cached in `sessionStorage` so a refresh doesn't re-prompt;
ticking **"Remember this device"** promotes the cache to `localStorage`. The **Lock**
button in the header clears the cache, purges the decrypted data from the DOM, and
re-shows the gate.

### The encrypted data file (`js/data.enc.js`)

```js
window.FAMILY_DATA_ENC = { v: 1, kdf: "PBKDF2-SHA256", iter: 1000000,
                           salt: "<base64>", iv: "<base64>", ct: "<base64>" };
```

The shipped file is the **placeholder sample dataset** (12 people, 4 generations)
encrypted with the development passphrase **`placeholder-preview`**. This passphrase
is safe to document because it protects only fake data; the real archive will be
re-encrypted with a private passphrase that is never committed.

### Generating / rotating `data.enc.js`

Plaintext family data is **never committed** — not as `data.js`, not as a JSON
fixture (`tools/placeholder-data.json` and `*.plain.json` are git-ignored). The
genealogical research lives in a **separate private repository**; a script there
emits a plaintext JSON object matching the schema below, which is then encrypted
into `js/data.enc.js` with `tools/encrypt-data.mjs` (Node 22, built-in crypto, no
dependencies). Living relatives are emitted with `living: true`, which suppresses
all details except name, relationship, and a "Living" badge.

```bash
# Encrypt (passphrase as an argument)
node tools/encrypt-data.mjs path/to/data.json 'the-passphrase' > js/data.enc.js

# Or keep the passphrase out of shell history via an env var
FAMILY_KEY='the-passphrase' node tools/encrypt-data.mjs path/to/data.json > js/data.enc.js
```

**To rotate the passphrase:** re-run the encrypt script over the same plaintext with
the new passphrase and commit the regenerated `js/data.enc.js`. The passphrase
itself never appears in the repo.

### Schema

```js
window.FAMILY_DATA = {
  meta: { title, subtitle, generated, disclaimer },
  root: "p001",                       // id of the home/base person (generation 0)
  people: {
    p001: {
      id, name: { first, middle, last, maidenName, nickname },
      living,                          // true => details suppressed for privacy
      sex, generation,                 // 0 = root, 1 = parents, 2 = grandparents…
      relation,                        // human label, e.g. "Paternal grandmother"
      birth: { date, precision, place, sourceIds },  // precision: exact|circa|before|after|unknown
      death,                           // same shape as birth, or null
      occupation, story,               // narrative paragraph or null
      uncertainties: [],               // strings describing research doubts
      uncertain,                       // optional true => renders a "?" placeholder
      parents: [],                     // 0–2 person ids: defines the tree edges
      spouses: [ { personId, marriage: { date, precision, place, sourceIds } } ],
      sourceIds: []
    }
  },
  sources: { s001: { label, url, detail } }
}
```

`parents` defines the ancestor-tree edges. Spouses of ancestors render as attached
companion chips on the same node rather than as separate tree columns.

## Rebuilding the CSS

You only need this if you change `index.html`, `js/*.js`, or `css/custom.css` in a
way that introduces new Tailwind utility classes. Node 22+ required.

```bash
cd tools
npm install          # installs Tailwind locally (node_modules is git-ignored)
npm run build:css    # scans ../index.html + ../js/*.js, writes ../css/tailwind.css
```

The compiled `css/tailwind.css` is committed so the deployed site needs no build.

## Deploying with GitHub Pages

1. Commit the site to a branch.
2. In the repository, go to **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**.
4. Select the branch and the **/ (root)** folder, then **Save**.
5. GitHub serves the site at `https://<user>.github.io/<repo>/`. Because this is a
   project site, all asset paths in `index.html` are **relative** (no leading `/`).

## Accessibility & privacy notes

- Real `<button>` elements, `aria-expanded`/`aria-controls` on branch toggles,
  focus-managed `<dialog>` modals, and listbox semantics on search results.
- Respects `prefers-reduced-motion` and `prefers-color-scheme`.
- Living relatives' personal details are withheld from the rendered page.
- All data is compiled from free public records; each person links to sources.
