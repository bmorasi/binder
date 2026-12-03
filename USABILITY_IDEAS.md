# Usability review

Reviewed from the client code (`public/js`), not from a live session. Ordered by value for effort.

## Collection and lists (highest traffic)

1. **No sorting inside a list.** `currentList` in `app.js` is only filtered. Add sort by name, newest, set, rarity, price and quantity, remembered per list.
2. **No quantity control.** Changing a count means opening the edit modal. Put a +/- stepper on the card tile and in the details modal (the server now merges quantities, so `+` can POST).
3. **Removing a card is instant with no undo.** Deleting a list has an Undo toast, a single card does not. Reuse the list-undo pattern.
4. **Card tiles show no price.** Value is only in the totals chart. Show the market price on each tile and a list total next to the title.
5. **Filters hide behind a dropdown** and only cover game and card type. Add condition, foil, graded and rarity as chips, with an "x filters active" summary and a one-click clear.
6. **No bulk actions.** Add multi-select to move, copy, change condition or delete many cards (needed after a scan or an import).
7. **Search box is not debounced and has no clear button**, and the list filters on every keystroke over the full array. Debounce and memoize.
8. **Large collections:** the grid renders every card. Virtualize or paginate past ~300 cards. Add a compact table view for people who want to scan a list quickly.
9. **Stats bar mixes lists and totals**: "Total cards" vs "Total copies" is unclear. Rename to "Unique cards" and "Copies", and show the collection value there.

## Adding cards

10. **Adding goes through a confirm modal every time.** Offer a quick-add (default condition and list, remembered from last time) with the modal as "more options". Show "x2 in Binder" on search results for cards already owned.
11. **After adding, there is no way to keep going.** Add "Add another" in the toast or modal for batch entry.
12. **Scanner results need a review step** that lets you fix the match, set foil and condition, and add all at once. Show confidence.

## Navigation and feedback

13. **Empty states are generic** ("Create a list to get started"). Give a first-run path: create list, search a set or scan, add. Offer to import a CSV.
14. **Realtime status** says "live" or "offline" but does not explain it. Add a tooltip and a retry action.
15. **Native `alert()` and `confirm()`** are used in Settings and Socials. Replace with the in-app modal and toast so they look consistent and work well on phones.
16. **Back navigation:** inside a list, "Back to lists" is the only exit and the browser back button leaves the app. Put tab and list in the URL hash.
17. **Error messages** often show raw server text. Map common ones (offline, session expired, rate limited) to plain language with a retry.

## Accessibility and polish

18. **Few ARIA labels and no keyboard path on cards.** Tiles are clickable divs. Make them buttons or give them `role="button"`, `tabIndex` and Enter handling, and label the icon-only edit and remove buttons.
19. **Modals:** most close on overlay click but only some on Escape, and none trap focus. Use one shared modal wrapper.
20. **Tap targets:** the edit and remove icons on tiles are small and sit close together. Increase the hit area on touch screens, and move remove behind the edit menu.
21. **Brand:** `index.html` says "Mimix" while the repo, README and sharing say Babel/Binder. Pick one name.
22. **Cookie banner and ad placeholders** load on first visit before the app is usable. Defer them until after the first action.

## Suggested first batch

Sort (1), quantity stepper (2), undo for card removal (3), price on tiles (4) and the debounced search with clear (7). All are client-only and sit in `ListsTab.js`, `CardItem.js` and `app.js`.
