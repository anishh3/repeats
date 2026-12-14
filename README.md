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

`id` (hash of the normalised text), `courseId`, `type` (`single`, `multiple`, `numeric`, `fill` in the schema; the bank itself holds `single`), `runs` (each: run code such as `noc20-cs35`, week, assignment, number, due date, source URL, origin), `stem` (Markdown with KaTeX), `options`, `accepted`, `sourceUrl`, `images`, `topic`, `credit`.

A question seen in several runs keeps one record listing every run, so repeats are countable.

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

## Launch set

Courses are taken in order of learners enrolled across all runs (the "Enrolled across all runs" figure on each course page at nptel.ac.in/courses/<courseId>, read on 13 Dec 2026), among the courses whose assignment PDFs are in the public archive. A course is skipped when fewer than 20 of its questions fit the exam format (Brief Introduction to Psychology, with 25, is in; Basic Electronics, with 17, is out). Rank is among those archived courses; the full ranking is in `docs/enrolment-ranking.txt`.

| Rank | Course | Id | Enrolled | Questions |
| --- | --- | --- | --- | --- |
| 3 | The Joy of Computing using Python | 106106182 | 774,496 | 100 |
| 4 | Problem Solving through Programming In C | 106105171 | 546,521 | 54 |
| 5 | Data Science for Engineers | 106106179 | 352,790 | 126 |
| 6 | Design and analysis of algorithms | 106106131 | 299,285 | 33 |
| 8 | Introduction to Modern Application Development | 106106156 | 237,463 | 42 |
| 10 | Programming, Data Structures and Algorithms using C | 106106127 | 110,602 | 53 |
| 11 | AI: Constraint Satisfaction | 106106158 | 67,033 | 34 |
| 13 | Brief Introduction to Psychology | 109104093 | 53,900 | 25 |
| 33 | Wireless Adhoc And Sensor Networks (extra) | 106105160 | 15,505 | 72 |
| 38 | Six Sigma (extra) | 110105039 | 11,381 | 95 |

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
- Questions whose stem or options are pictures only are skipped. Image-only courses (Java gives 1 usable question, C++ none) and courses with non-four-option questions (Chemistry) yield almost nothing.
- For Data Science for Engineers and Design and analysis of algorithms, `archive.nptel.ac.in` no longer serves the PDFs; `sourceUrl` still names NPTEL's address and the file is readable only from the Wayback Machine copy. Other courses' links resolve.
- The archive holds one run per course, so cross-run repeats are not yet present in the data; the merge is tested on a relabelled stand-in.
- Importing saved HTML is tested only on a hand-written stand-in page.

## Revision site

Repeats is the static practice site in this repository. It asks NPTEL's assignment questions back. It does not teach.

```
npm install
npm test
npm run build
npm run test:site
npm exec astro preview
```

`npm run test:site` reads the built `dist/` and checks that the home page lists every course as a plain link, so the list still works when the script does not.

A first visit loads the page, one stylesheet, one script, two typefaces (text and code), the icon and, on a course page, one course file. The home page carries its course list inside the page, so search needs no extra request. Progress stays in the browser. A backup file or a QR code moves it, and a restore keeps the newer record of each question.

The mock's exam mark is a floor: 65% times the mock accuracy times 100, with every other exam question counted as 0, then scaled to 75. The student's own weekly assignment marks out of 25 are added. That 65% is the share of exam questions taken from assignments. It is not the 75-mark exam weight.

`api/report.js` and `api/upload.js` open a review issue when `GITHUB_TOKEN` and `GITHUB_REPO` (as `owner/name`) are set. Without them the forms say the queue is not set up, and they never write `data/`.

## Deploy on Vercel

The site is hosted on Vercel's Hobby plan and deploys production from `main`. `vercel.json` sets the build: `npm ci`, then `npm run build`, serving `dist/`. Analytics stay off. The address is the free `*.vercel.app` one.

Caching in `vercel.json`:

- `/data/*` (question files and pictures): one week in the browser. A new semester's file reaches a returning student within a week.
- `/fonts/*`: one year, immutable.
- `/build/*` and `/paper.css`: one day. Pages link them with a version taken from their content (`?v=`), so after a deploy a page asks for its own stylesheet and script, and the offline copy never pairs it with older ones.

Moving the same static build to Cloudflare Pages is the fallback if monthly CDN requests pass 600,000 or transfer passes 60 GB on Vercel. Measure both on the Vercel usage page first.

1. In Cloudflare Pages, connect this repository and set the build command to `npm run build`, the output directory to `dist`, and the Node version to 22.
2. Re-express the four rules in `vercel.json` as a `_headers` file in `public/`, with the same paths and `Cache-Control` values.
3. The two forms in `api/` are Vercel functions. Port `api/report.js` and `api/upload.js` to Cloudflare Pages Functions in `functions/` before the forms work there. The practice, mock and backup pages do not depend on them.

## Licence

Code: MIT (`LICENSE`). Data under `data/` and the NPTEL material in `tests/fixtures/`: CC BY-NC-SA 4.0 (`LICENSE-DATA`); each question carries a credit line naming course, instructor, institute and NPTEL.
