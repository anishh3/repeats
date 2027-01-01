# NPTEL question bank

Questions from public NPTEL weekly assignments, for a revision-only practice site. It does not teach; it asks.

The bank holds only NPTEL exam-format questions: one correct answer, exactly four options.
Everything is collected from public archived PDFs and from pages students save themselves; nothing is fetched behind a sign-in.
An assignment is imported only after its due date has passed, and programming assignments are left out.

## Layout

- `data/index.json`: one entry per course (counts, runs, verification level).
- `data/<courseId>.json`: all questions of one course.
- `data/images/<courseId>/<hash>.webp`: lossless pictures used by stems or options.
- `schema/*.schema.json`: JSON Schemas for both files. CI runs `python -m nptelbank validate`, which also rejects any question without an accepted answer or a source link.
- `courses.json`: registry of courses (title, instructor, institute, run codes) the importers accept.

## Question fields

`id` (hash of the normalised text the question was first published with), `courseId`, `type` (`single`, `multiple`, `numeric`, `fill` in the schema; the bank itself holds `single`), `runs` (each: run code such as `noc20-cs35`, week, assignment, number, due date, source URL, origin), `stem` (Markdown with KaTeX; program code imported from a PDF keeps its line breaks and indentation, a power the PDF prints raised is written in Unicode's raised characters, such as `n²`, a lowered i as `ᵢ`, which the site draws as a subscript, and a matrix stands in square brackets with one printed row per line, which the site draws between tall brackets), `options` (each `id` and `text`; one NPTEL prints as a picture, or whose formula does not survive reading, also has `image`, and its `text` may then be empty), `accepted`, `sourceUrl`, `images`, `topic`, `credit`.

A question seen in several runs keeps one record listing every run, so repeats are countable.

## Text and pictures shared by several questions

NPTEL often prints a table, a story or a data description once, above a question or under an earlier one. Each question that needs it carries its own copy, so it can be answered alone. `nptelbank/shared.json` says, per assignment and question number, what a PDF import puts before the stem, in order:

- `{"above": n}`: the text and pictures printed above question `n`'s number.
- `{"question": n}`: question `n`'s stem and pictures, headed "From question n:".
- `{"picture": [page, top, bottom]}`: a strip of a page as drawn (page counted from 0, heights in points from the foot), for a table whose text loses its columns when read.
- `{"text": "..."}`: words NPTEL prints only in another assignment.
- `{"drawn": "stem"}` or `{"drawn": "options"}`: keep that part as a picture of the page, for formulas and tables that do not survive reading.
- `{"answer": "b"}`: the accepted option of a question with drawn options, read off the page when the answer cannot be matched.
- `{"unsplit": "word"}`: close a gap NPTEL's own page prints inside a word, such as "N ext[i]".

A string in place of the list leaves the question out and gives the reason. Read the assignment's page before adding an entry: nothing finds these by itself. An import of a saved HTML page, or of an upload that does not name its assignment, adds nothing shared. An upload adds no picture strips or drawn parts, because their positions are those of the archived print.

A question that needs a data file keeps NPTEL's description and its link to the file, which the site makes clickable. The files are NPTEL's, on Google Drive; the bank holds no copy.

## Adding data

```
pip install -r requirements.txt
python -m nptelbank discover <courseId> --out items.json     # lists archived PDFs via the Internet Archive CDX index
python -m nptelbank import-archive <courseId> --items items.json --out candidates.json
python -m nptelbank import-file saved-page.pdf saved-page.html --out candidates.json   # student uploads
python -m nptelbank merge candidates.json                    # exact, then near-duplicate merge into data/
python -m nptelbank validate
python -W ignore -m unittest discover -s tests -t .
```

Add the course to `courses.json` first (with its run codes). Pages whose due date has not passed are refused.

`merge` adds questions and runs; it never rewrites the text of a question already in the bank. When a published question's text is corrected, its id must stay, because students' progress is saved under it: add `"<hash of the corrected text>": "<published id>"` to `nptelbank/kept_ids.json`. `validate` fails on a corrected question that is missing there.

## Launch set

Courses are taken in order of learners enrolled across all runs (the "Enrolled across all runs" figure on each course page at nptel.ac.in/courses/<courseId>, read on 13 Dec 2026), among the courses whose assignment PDFs are in the public archive. A course is skipped when fewer than 20 of its questions fit the exam format (Brief Introduction to Psychology, with 25, is in; Basic Electronics, with 17, is out). Rank is among those archived courses; the full ranking is in `docs/enrolment-ranking.txt`.

| Rank | Course | Id | Enrolled | Questions |
| --- | --- | --- | --- | --- |
| 3 | The Joy of Computing using Python | 106106182 | 774,496 | 119 |
| 4 | Problem Solving through Programming In C | 106105171 | 546,521 | 109 |
| 5 | Data Science for Engineers | 106106179 | 352,790 | 169 |
| 6 | Design and analysis of algorithms | 106106131 | 299,285 | 40 |
| 8 | Introduction to Modern Application Development | 106106156 | 237,463 | 45 |
| 10 | Programming, Data Structures and Algorithms using C | 106106127 | 110,602 | 73 |
| 11 | AI: Constraint Satisfaction | 106106158 | 67,033 | 41 |
| 13 | Brief Introduction to Psychology | 109104093 | 53,900 | 29 |
| 33 | Wireless Adhoc And Sensor Networks (extra) | 106105160 | 15,505 | 79 |
| 38 | Six Sigma (extra) | 110105039 | 11,381 | 118 |

Eight courses are ranked launch courses. Wireless Adhoc and Six Sigma were imported earlier, before the ranking was complete; they stay as extras.

Skipped although ranked higher than the last launch course:

| Rank | Course | Why |
| --- | --- | --- |
| 1 | Programming In Java (106105191) | pictures only: 1 usable question |
| 2 | Programming, Data Structures And Algorithms Using Python (106106145) | mostly programming assignments: 7 usable questions |
| 7 | Programming in C++ (106105151) | pictures only |
| 9 | An Introduction to Programming Through C++ (106101208) | programming assignments, and no usable question in the 6 other PDFs sampled |
| 12 | Basic Electronics (108101091) | numeric and picture questions: 17 usable questions of about 170 |

## Limits

- Answers are read from the printed "Accepted Answers:" lines by a program (`verification: machine-verified`); no person has re-checked each one. Conflicting copies of a question are dropped.
- Picture options are read from a PDF page with radio circles; a page without them skips such a question. Courses with non-four-option questions (Chemistry) yield almost nothing. The two tables above were drawn up while picture questions were still skipped.
- NPTEL no longer serves the PDFs of Data Science for Engineers and Design and analysis of algorithms, so their `sourceUrl` is the Internet Archive's copy of the older `nptel.ac.in` address, in its `if_` form, which returns the PDF without the archive's toolbar. These links depend on the Internet Archive, which refuses a visitor who opens many in quick succession (HTTP 429). `import-archive` still writes the `archive.nptel.ac.in` address, so a question newly imported for either course needs its link changed the same way.
- The archive holds one run per course, so cross-run repeats are not yet present in the data; the merge is tested on a relabelled stand-in.
- Importing saved HTML is tested only on a hand-written stand-in page.
- A matrix is read only from a PDF, in square brackets. Those in round brackets come out as loose numbers and pieces of brackets, so such a question is kept as a picture through `shared.json`.
- Lowered digits read as plain digits (`x1`), and so do raised ones in a saved HTML page.
- A saved HTML page does not keep program code as printed: a `<pre>` block becomes one line, and lines split by `<br>` lose their indentation.

## Revision site

Repeats is the static practice site in this repository. It asks NPTEL's assignment questions back. It does not teach.

```
npm install
npm run dev       # builds the app, rebuilds it on save, serves the site
npm test
npm run build
npm exec astro preview
```

`npm run dev` runs `scripts/dev.mjs`: it bundles `src/islands/main.tsx` into `public/build/app.js` with esbuild's own API, keeps rebuilding it on every save, and starts `astro dev` once the first build is done. It works the same on Windows.

A first visit loads the page, one stylesheet, one script, two typefaces (text and code), the icon and, on a course page, one course file. On Vercel it also loads Vercel's analytics script, which sends one page view. The home page carries its course list inside the page, so search needs no extra request. A guest's progress lasts until the tab closes; signing in saves it.

### Search engines

Every page is written at build time with its words in it: the home page links every course, a course page links every week, and a week page holds its first question and a closed list of all the week's questions, each answer behind Show answer. The app draws over that markup when it starts, except the question list, which sits after the app's root and stays as sent. The rest comes from the same views in both (`src/islands/views.tsx`, written out by `src/lib/html.ts`); so a change to one of them changes the page as sent and the app together, and a view used at build time cannot use hooks. While the app is slow to start, the page's buttons wait for it, and a student with saved or signed-in progress sees a loading line in place of the first question.

Titles, descriptions and the labels for search engines (WebSite, BreadcrumbList) are in `src/lib/seo.ts`. `site` in `astro.config.mjs` and the last line of `public/robots.txt` hold the site's address; change both if it moves. `/sitemap.xml` lists every page but the practice pages, which open empty and carry `noindex`.

### Exam date and study plan

A student can set an exam date on a course page. While the exam is ahead, the course page shows a Today row under it and each unfinished week carries its day, and the home card of an opened course names today's work (it fetches that course's file after the page is drawn).

`src/lib/plan.ts` works the plan out on every view from the date and the times of the answers, so nothing new is stored. Unfinished weeks are taken in order: with more weeks than days, neighbouring weeks share days so that the busiest day is as small as possible; with more days than weeks, weeks sit evenly apart, never more than 7 days. The last two days are kept free of new weeks, or one or none if keeping them would put more than 20 questions on one day. Only answers given in a week count, a missed day spreads the weeks left over the days left, and today's answers do not move today's plan. Once every week is done, the row offers the questions whose latest answer was wrong. On exam day and after it there is no plan.

`public/sw.js` only unregisters the offline worker that earlier versions installed and clears its cache.

`api/report.js` opens a review issue when `GITHUB_TOKEN` and `GITHUB_REPO` (as `owner/name`) are set. Without them the form says reports are not switched on, and it never writes `data/`. It refuses a post that does not name the site itself as its origin, and files at most 20 reports in any 24 hours, all students together; past that the form asks the student to try again later. It counts them in the repository's own issue list before each report, so the token must be able to read issues as well as create them.

## Student accounts (optional Google sign-in)

On a first visit every page but Privacy shows a box under its header that asks the student to sign up, sign in or continue as a guest, with the page readable below it; signing up and signing in are the same Google step. Pressing any sign-in button replaces it with Google's own button and Back: Google's script loads only after that press, and its button opens a small Google window over the page. That window names this site's address, because the sign-in starts here; the page passes Google's token to Supabase with a fresh nonce and stays where it is. If Google's script cannot load, such as behind an ad blocker, the press leaves the page for Google through Supabase instead, and that page names the Supabase address. The browser remembers a guest, who is not asked again and from then on sees the guest notice on the home page instead. Everything works for a guest, but nothing is saved: progress sits in the tab's `sessionStorage` and is gone when the tab closes, unless the student signs in from that tab first. Signing in with Google saves each student's progress online, one row per user, so it follows them to any device. On sign-in the browser's progress and the online progress are merged, question by question: the newer record by `updatedAt` decides it, and the answers of both sides are kept (`mergeProgress` in `src/lib/backup.ts`); after that the progress is saved online after every answer and exam-date change. Signed in, the header of every page and practice screen shows the account picture; its menu holds the name, email, save state and Sign out. Signing out clears the browser's copy once it is saved online. If some answers are not saved yet, it warns first; signing out anyway sets the copy aside on that device under the student's id (`src/lib/local.ts`), where only that student's next sign-in picks it up.

Setup, once:

1. Create a free Supabase project. In the SQL editor run `schema/supabase.sql`: it creates the `progress` table (`user_id`, `data` as the progress JSON, `updated_at`) with row-level security and a grant to signed-in users only (anon is revoked) (new Supabase projects need the explicit grant, or every read and save fails with permission denied), so a signed-in student can read and write only the row whose `user_id` is their own.
2. In Google Cloud's console create an OAuth client of type Web application. Put Supabase's callback address (shown under Authentication, Providers, Google) in its authorised redirect URIs, and the deployed address, `http://localhost` and `http://localhost:4321` in its authorised JavaScript origins (Google's button is refused from any other origin), then paste the client ID and secret into Supabase's Google provider. Leave that provider's Skip nonce check off. Then, under Google Auth Platform, Branding, add the site address as the home page and `<address>/privacy` as the privacy link, and the address as an authorised domain, and under Audience choose Publish app so that anyone with a Google account can sign in (the basic email and profile scopes need no verification); while the app is in Testing, only listed test users can.
3. In Supabase, Authentication, URL configuration: set the Site URL to the deployed address and add it as `<address>/**`, and `http://localhost:4321/**`, to the redirect URLs (the wildcard lets a sign-in return to the course page it started from).
4. Give the build its public values. On Vercel, add `PUBLIC_SUPABASE_URL` (project URL) and `PUBLIC_SUPABASE_PUBLISHABLE_KEY` (the publishable key, which starts with `sb_publishable_`) to the project's environment variables. Add `PUBLIC_GOOGLE_CLIENT_ID` (the OAuth client ID from step 2) the same way; a build against Repeats' own Supabase project has it already (`scripts/app-options.mjs`), and without it sign-in leaves the page through Supabase. For local work put them in a git-ignored `.env.local`. Never use the secret key (the old service key): the site ships only the publishable key, and row-level security is what protects the data.

Without the two Supabase values the build has no first choice and no sign-in button, and progress stays in the browser. The Supabase library is a separate script, `build/account.js`, which the page loads only for students who sign in, return from signing in or hold a stored session; everyone else downloads nothing extra.

The free Supabase plan covers 50,000 monthly active users and 500 MB per project. It pauses a project after one week of low activity: sign-in and online saving stop until someone restores the project from the Supabase dashboard (progress already in the database is kept), and students keep practising from their browser meanwhile. Paid plans never pause.

The `/privacy` page states what is stored (email, name, progress) and where.

## Deploy on Vercel

The site is hosted on Vercel's Hobby plan and deploys production from `main`. `vercel.json` sets the build: `npm ci`, then `npm run build`, serving `dist/`. Vercel Web Analytics is on in the project settings, and every page of a production build loads its script from `/_vercel/insights/script.js` (`src/layouts/Base.astro`). It counts page views only; Vercel serves that address only while Web Analytics is on. The address is the free `*.vercel.app` one.

Caching in `vercel.json`:

- `/data/*` (question files and pictures): one week in the browser. A new semester's file reaches a returning student within a week.
- `/fonts/*`: one year, immutable.
- `/build/*` and `/paper.css`: one day. Pages link them with a version taken from their content (`?v=`), so after a deploy a page asks for its own stylesheet and script.

Moving the same static build to Cloudflare Pages is the fallback if monthly CDN requests pass 600,000 or transfer passes 60 GB on Vercel. Measure both on the Vercel usage page first.

1. In Cloudflare Pages, connect this repository and set the build command to `npm run build`, the output directory to `dist`, and the Node version to 22.
2. Re-express the four rules in `vercel.json` as a `_headers` file in `public/`, with the same paths and `Cache-Control` values.
3. The report form in `api/` is a Vercel function. Port `api/report.js` to a Cloudflare Pages Function in `functions/` before the form works there. Practice does not depend on it.

## Licence

Code: MIT (`LICENSE`). Data under `data/` and the NPTEL material in `tests/fixtures/`: CC BY-NC-SA 4.0 (`LICENSE-DATA`); each question carries a credit line naming course, instructor, institute and NPTEL.
