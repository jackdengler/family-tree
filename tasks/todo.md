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

## Photos open with the passcode (26 December 2026)

- [x] Photos and clippings are encrypted files in `photos/`, opened with the passcode. The GitHub token step is gone and any saved token is erased.
- [x] Family data merged from two work streams and refreshed.
- [x] Checked in a browser at desktop and phone size: all pictures open, no errors, no calls to GitHub.

## Choose the starting person (26 December 2026)

- [x] Menu beside Family Tree: self, brothers and sisters, first cousins, read from the family data
- [x] Every view shows only people related to the starting person, with relationships worded from their side
- [x] Computed wording checked against all 369 hand-written blood relationships: 362 identical, 7 differ in style only
- [x] Origins no longer guesses for a missing parent of the starting person
- [x] Browser tests at desktop and phone size: all six views, search, reload, lock

## Stories (26 December 2026)

- [x] Read the original accounts before writing; tradition and probable family links are labelled
- [x] Stories view reads its text, people and sources from the encrypted family data
- [x] Only stories about the starting person's relatives are shown
- [x] Browser tests at 1280, 390, 360 and 320 pixels: all seven views, sources, person links, reload, lock

## Filter by grandparent's line (26 December 2026)

- [x] Menu beside the starting person: all lines, or one grandparent's line, read from the family data
- [x] Applies to the tree, timeline, places, photos, stories, summary, research, search and Origins
- [x] Head counts for all four lines match a separate calculation; everybody is in at least one line
- [x] Timeline's Stories / All events switch moved to the bottom right with the other view controls
- [x] Browser tests at 1280, 820, 390 and 360 pixels: no overlapping controls, reload, lock, no errors

## Tree layout switch (26 December 2026)

- [x] Compact is the layout as before; Blanks gives every place in a generation the same size and leaves missing people empty
- [x] Blanks opens on eight generations, with all of them in the menu; the choice is remembered
- [x] With a grandparent's line chosen, the grid starts at that grandparent
- [x] Measured: equal angles in every generation, 2, 4, 8 … places per ring, Compact identical after switching back
- [x] Browser tests at 17 widths from 320 to 1600 pixels: no overlapping controls, no errors, zooming as fast as Compact

## Pinch and scroll on iPhones (26 December 2026)

- [x] The address bar hiding or showing no longer resets the tree or an open scan; turning the phone still refits
- [x] Menus with small type no longer make Safari zoom the page; if the page is zoomed, a pinch can undo it
- [x] A finger whose lift is never reported no longer counts as a second finger
- [x] Place markers are reused instead of rebuilt, so the one being touched never disappears
- [x] Redraws happen once per frame: about four times faster for the tree on a slowed-down phone
- [ ] Confirm on a real iPhone (tests used simulated fingers in Chromium)
