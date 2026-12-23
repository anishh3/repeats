# Repeats UX audit

Audited as a student at 1280, 820, 390 and 320 px in headless Chromium, signed out and signed in, with a local stand-in for the sign-in service. Audited on commit 74ccfb3; the findings marked * were run again on `main` at 583440e, after the first-visit choice screen merged, and still hold.

The Status column says where each finding stands; [UX_FIXES.md](UX_FIXES.md) says what was changed. No Critical finding: nothing loses a signed-in student's saved answers in normal use.

## 1. Actual usability problems

| # | Severity | Page | Problem | Why it hurts | Recommendation | Status |
|---|---|---|---|---|---|---|
| 1* | High | Home, phone | The open menu sits under the search box. A tap on "Courses" lands in the search field. Sign-in and Sign out exist only in this menu on phones. | The only menu on a phone looks broken and hides the account. | Remove the phone menu. Show the account control in the header at every width. | Fixed |
| 2* | High | End of a week, phone | The page is 533 px wide on a 390 px phone when a question was missed (320 to 480 px affected). "Back to the course" is off the screen. | The main next step cannot be seen; the page slides sideways. | Two buttons per row under 640 px, the main one full width. | Fixed |
| 3* | High | Quick recall | Options are hidden, but 165 of 634 questions (26%) point at them: 135 stems such as "Which of the following is true?" and 43 answers such as "All of the above" (some are both). In the Python course it is 38 of 100. | The question cannot be answered, so the self-mark is meaningless. | Show A to D under those questions. | Fixed |
| 4* | High | Home | "7 due now" opens the course page, which never mentions due, tried or missed questions. Straight after missing 7 of 8 the card says "Nothing due"; 15 minutes later "7 due now". | A promise with no action behind it. | Show "8 of 100 tried" instead. | Fixed |
| 5* | High | Sign-in | A cancelled or failed Google sign-in returns to the page with no message; `?error=` or `?code=` stays in the address. | The student does not know whether they are signed in. | Read the error on return, show one plain line beside the sign-in control and on the choice screen, clean the address. | Fixed |
| 6* | High | Practice, all signed-in pages | When saving online fails, practice screens show nothing; on phones it is inside the menu. Signing out then gives no warning and leaves the answers in the browser, where the next person to sign in would receive them. | Answers can be lost or land in another student's account without anyone knowing. | Mark on the picture button on every screen; words in the account menu; a warning before signing out with unsaved answers. Keep unsaved answers tied to the account that made them. | Fixed |
| 9* | Medium | Practice | Options jump about 200 px when the picture loads (228 to 431 px), and one tap grades at once. A picture that fails shows a broken icon. 67 of 100 Python questions have pictures. | Mis-taps are recorded as wrong answers. | Hold the space from the picture's real size; on failure show "Picture did not load" with Try again and the source PDF link. | Fixed |
| 10* | Medium | End of a week | Missed questions are bare text; several read "What is the output of the following". | They cannot be told apart. | Show the question's number and its picture. | Fixed |
| 11* | Medium | Report a mistake | Any failure, offline included, says "The review queue is not set up on this copy." After success the form stays open and Send stays on. | Wrong reason, developer wording, duplicate reports. | "Could not send. Check your connection and try again."; after success, "Thanks, sent" and close. | Fixed |
| 13 | Medium | Home, footer, Privacy | Signed-in students still read "Sign in to save your progress" and "Sign-in is optional". The Privacy header shows no account. | Looks signed out. | Hide those sentences when signed in; same header on Privacy. | Fixed |
| 14* | Medium | Quick recall, keyboard | After Show answer the focus is lost; 7 Tab presses reach "I knew it". | Unusable by keyboard. | Move focus to "I knew it" after Show answer, and to Show answer on the next card. | Fixed |
| 15* | Medium | Practice from a direct link | Practising from a shared week link never adds the course to Continue revising. | The course is not there next time. | Set the opened date when a practice set starts. | Fixed |
| 16 | Medium | About 25 questions, 19 of them in Programming, Data Structures and Algorithms using C | Program code is run together in one paragraph, because the importer joins the PDF's lines. | The code cannot be read. | Keep line breaks and indentation in the importer and import those courses again. Question ids ignore white space, so saved progress stays. | Open: needs a re-import, handled separately |

## 2. Visual inconsistencies

| # | Severity | Page | Problem | Recommendation | Status |
|---|---|---|---|---|---|
| 12* | Medium | Course | Exam card says "Passed until the exam on Mon 21 Dec" and "Today until the exam on…"; a date cannot be removed; the empty card pushes Weeks down on phones. | One slim row: "12 days left, Tue 5 Jan", "Today", "Over, it was on Mon 21 Dec"; "Remove date" in the sheet. | Fixed |
| 20 | Low | Course | The yellow "Courses" button repeats the logo and "All courses", and looks like the yellow Sign in button. | Remove it from the course header. | Fixed |
| 21* | Low | Header | Signed out is a boxed button, signed in is bare text ("Asha Sign out"); the header moves when the account appears. | One round picture button; its space is held while the session loads. | Fixed |
| 22 | Low | Course, computer | The exam date sheet sticks to the bottom of the screen with a drag handle. | Centre it from 640 px, no handle. | Fixed |
| 25* | Low | Home, search | The matched word is marked yellow on a yellow card, so it cannot be seen; "Every match is under Continue revising" names a heading that is not shown. | White mark on course cards; "Every match is shown above." | Fixed |
| 27 | Low | Home and course | Section headings are boxed on home and plain on the course page. | Left as it is: a matter of taste, no student is held up. | Left as it is |

## 3. Navigation and interaction improvements

| # | Severity | Page | Problem | Recommendation | Status |
|---|---|---|---|---|---|
| 7* | Medium | Practice | The practice screens never name the course, only "Week 1 1 of 8". | Course name under the week, and in the page heading. | Fixed |
| 8* | Medium | Home, phone | The first search result is 509 px down an 844 px screen, under the keyboard. | Hide the intro while searching under 900 px. | Fixed |
| 17 | Medium | Sign-in | Nothing changes between pressing Sign in and Google opening, or after signing out. | "Opening Google…", "Signing out…". | Fixed |
| 18* | Medium | Practice, course | Closing at question 6 of 10 reopens at 1 of 10, and the week tile shows nothing. | Optional enhancement A below. | Fixed |
| 19* | Low | Course | Quick recall says "100 cards" and gives 10. | "10 at a time". | Fixed |
| 23* | Low | Home | "All courses [9 courses]" after opening one of ten. | "More courses" once Continue revising is shown. | Fixed |
| 24 | Low | Practice, footer | Source PDF and Report are 36 px high, footer links 32 px; the other options fade to 55% after checking. | 44 px targets; fade no lower than 80%. | Fixed |
| 26* | Low | Course, 320 px; slow connection | Course page 2 px too wide at 320 px; first 1.5 s of a slow practice page is blank. | Two week tiles per row under 360 px; show the loading line from the start. | Fixed |

## 4. Optional design enhancements

- A. Weeks show "5 of 10 done" or "Done", and reopen at the first question not yet answered. **Added.**
- B. "Next: Week 2" button on the end-of-week screen. **Added.**
- C. The accepted answer under each missed question on the end-of-week screen. **Not added.**
- Not proposed: Profile and Settings pages (name and email come from Google; there is nothing to set), going back to the previous question, dark mode, animations, a new homepage.

## What already worked

Sign in and Sign up disappear after sign-in; signing out restores the guest pages and clears the browser copy once saved online; no wrong button flashes while the session loads; a course that fails to load offers Try again; search has a no-results state; the focus ring is visible; a signed-in student keeps their account when the service cannot be reached; no sideways scroll at 390 px outside the end-of-week screen.

## Not checked

A real Google sign-in, real phones, a screen reader, and the live site. Whether mistake reports reach GitHub from the live site: that needs `GITHUB_TOKEN` and `GITHUB_REPO` set where the site is hosted, and only the two Supabase values are known to be set there.
