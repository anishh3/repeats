# Repeats UX fixes

What changed for each finding in [UX_AUDIT.md](UX_AUDIT.md). The pages, colours, typefaces and database are the same as before.

## Account and sign-in

| # | Change |
|---|---|
| 1, 21 | The phone menu is gone. Signed out, the header has Sign in; signed in, a round picture button (the Google picture, or the first letter of the name) at every width and on practice screens. It opens the name, email, save state and Sign out. Its space is held while the session loads, so nothing moves. |
| 5 | A cancelled or failed Google sign-in shows one line beside the sign-in control, also on the first-visit screen, and the error is removed from the address. |
| 6 | A failed online save marks the picture button, and the menu says so. Signing out with unsaved answers asks first. Those answers stay on the device under the student's own id and never join another account. |
| 13 | "Sign in to save your progress" and "Sign-in is optional" are hidden when signed in. Privacy has the same header as other pages and says what happens to unsaved answers. |
| 17 | The buttons read "Opening Google…" and "Signing out…" while they work. |

## Practice

| # | Change |
|---|---|
| 3 | Quick recall lists the options under a question whose wording or accepted answer points at them. |
| 7 | The course name sits under the week or mode, and in the page heading. |
| 9 | A picture's space is reserved from its real size. One that fails to load offers Try again and the source PDF. |
| 10 | Each missed question shows its number and picture. |
| 11 | A mistake report says whether it was sent, could not reach the site, or could not be filed. The form closes once sent. |
| 14 | By keyboard, focus moves to "I knew it" after Show answer and to Show answer on the next card. |
| 15 | Starting a practice set from a shared link adds the course to Continue revising. |
| 24 | Source PDF, Report a mistake and footer links are 44 px high; the other options fade to 80% instead of 55%. |
| 26 | Course pages fit at 320 px, and a slow practice page shows "Loading questions" from the start. |

## Home and course pages

| # | Change |
|---|---|
| 2 | End-of-week buttons sit two to a row on narrow screens, so none is off screen. |
| 4 | The "due now" badge now counts questions tried, such as "8 of 100 tried". |
| 8 | On narrow screens the introduction is hidden while searching, so results come first. |
| 12 | The exam date is one row ("12 days left", "Today", "Over") with Remove date in its sheet. |
| 19 | Quick recall says "10 at a time". |
| 20 | The extra Courses button is gone from the course header. |
| 22 | From 640 px wide the exam date sheet is centred. |
| 23 | The list below Continue revising is headed "More courses". |
| 25 | The search match is marked white on the yellow cards, and "Every match is shown above." names no hidden heading. |

## Two additions

- A week shows "5 of 10 done" or "Done", and reopens at the first question not yet answered. Only answers given in the week count; Quick recall self-marks do not.
- The end of a week offers the next week.

## Not changed

- Finding 16 (code lines run together) is not part of these fixes. It was fixed separately, in #10.
- Finding 27 (heading style differs between pages) is left as it is.
- The accepted answer is not listed under missed questions.

## Limits

- Sign-in and saving were checked against a local stand-in for the sign-in service, not a real Google account.
- The rule behind finding 3 also matches "What is the output of the following" questions, so those list their options too.
- A device copy left by the earlier version has no owner recorded, so the next student to sign in on that device still receives it.
