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

Eight courses, chosen by how many learners enrolled across all runs (the "Enrolled across all runs" figure on each course page at nptel.ac.in/courses/<courseId>, read on 13 Dec 2026) among the courses whose assignment PDFs are in the public archive, skipping any that cannot fit the exam format:

| Course | Id | Enrolled | Questions |
| --- | --- | --- | --- |
| The Joy of Computing using Python | 106106182 | 774,496 | 100 |
| Problem Solving through Programming In C | 106105171 | 546,521 | 54 |
| Data Science for Engineers | 106106179 | 352,790 | 126 |
| Design and analysis of algorithms | 106106131 | 299,285 | 33 |
| Introduction to Modern Application Development | 106106156 | 237,463 | 42 |
| AI: Constraint Satisfaction | 106106158 | 67,033 | 23 |
| Wireless Adhoc And Sensor Networks | 106105160 | 15,505 | 72 |
| Six Sigma | 110105039 | 11,381 | 95 |

Skipped although more enrolled: Programming In Java (picture-only questions), Programming, Data Structures And Algorithms Using Python (mostly programming assignments, 7 usable questions), Programming in C++ and An Introduction to Programming Through C++ (picture-only questions).

## Limits

- Answers are read from the printed "Accepted Answers:" lines by a program (`verification: machine-verified`); no person has re-checked each one. Conflicting copies of a question are dropped.
- Questions whose stem or options are pictures only are skipped. Image-only courses (Java, C++) and courses with non-four-option questions (Chemistry) yield nothing.
- For Data Science for Engineers and Design and analysis of algorithms, `archive.nptel.ac.in` no longer serves the PDFs; `sourceUrl` still names NPTEL's address and the file is readable only from the Wayback Machine copy. Other courses' links resolve.
- The archive holds one run per course, so cross-run repeats are not yet present in the data; the merge is tested on a relabelled stand-in.
- Importing saved HTML is tested only on a hand-written stand-in page.

## Licence

Code: MIT (`LICENSE`). Data under `data/`: CC BY-NC-SA 4.0 (`LICENSE-DATA`); each question carries a credit line naming course, instructor, institute and NPTEL.
