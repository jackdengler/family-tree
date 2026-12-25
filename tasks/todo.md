# Modern design (toggle beside Classic)

- [x] Toggle in both designs, choice remembered, Classic stays the default
- [x] Fan chart, side panel, search, keyboard navigation
- [x] Timeline (stories / all events), Places (offline map), Summary (printable)
- [x] Phone layout, dark theme, lock clears everything
- [x] Browser tests on a made-up 17-generation family

## Not built
- [x] Photos view: reads pictures and clippings from the private repository
- [x] Passcode is now 8 digits, with slower key derivation

## Review
Tested with made-up data only; the real archive needs a look after unlocking,
especially which places land under "not on map".

# Deeper research (December 2026)

- [x] Research view: completeness per generation, where lines stop, open questions
- [x] Evidence badge and explanation per person (`evidence: {grade, why}`)
- [x] Map: bracketed remarks no longer override the place; pins come from the data
- [x] Every new parent link checked against a second source; findings logged privately
- [x] Publish: re-encrypt `js/data.enc.js` with the owner's passcode

Lesson: a quotation found through a search summary was not on the page it was
credited to. Open the page before grading anything "Documented".

# Photos and clippings (December 2026)

- [x] Search free sources; identify people only by printed captions or records
- [x] Save finds, sources and confidence in the private repository
- [x] Photos view, loaded with a GitHub token; no picture is published with the site
- [x] Browser tests: connect, bad token, open, full page, person link, lock, phone
- [ ] Owner: merge both branches, then connect once with a token
