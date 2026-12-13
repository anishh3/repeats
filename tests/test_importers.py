"""Importer tests on real NPTEL archive PDFs (tests/fixtures).

Expected answers were typed from the printed "Accepted Answers:" text of each
PDF, read with pdftotext -raw, an extraction independent of the importer.
student-saved-page.html is a hand-written stand-in: a saved assignment page
needs a signed-in session, so no real one is available.
"""
import unittest
from datetime import datetime, timezone
from pathlib import Path

from nptelbank import cdx, importer
from nptelbank.importer import Refused

FIX = Path(__file__).parent / "fixtures"
REG = importer.load_registry()
AFTER = datetime(2026, 12, 13, tzinfo=timezone.utc)


def archive(name, now=AFTER):
    return importer.import_archive_pdf((FIX / name).read_bytes(), "106106182", name, REG, now)


def accepted(q):
    by_id = {o["id"]: o["text"] for o in q["options"]}
    return [by_id[a] for a in q["accepted"]]


class ArchivePdf(unittest.TestCase):
    def test_week2_answers_match_the_printed_accepted_answers(self):
        res = archive("noc20-cs35_Week_02_Assignment_01.pdf")
        got = [accepted(q)[0] for q in res.candidates]
        self.assertEqual(len(got), 10)
        self.assertEqual(got[1:3], ["Hi Hi Arjuna Bhimaa", ".py"])
        self.assertEqual(got[4:], ["Syntax error", "displays numbers from 0 to 4",
                                   "none of the above", "120", "4 3 2 1", "Error"])
        self.assertIn("Hurry Up!!", got[0])
        self.assertIn("Enter the value", got[3])

    def test_record_fields(self):
        q = archive("noc20-cs35_Week_02_Assignment_01.pdf").candidates[0]
        self.assertEqual(q["type"], "single")
        self.assertEqual(q["courseId"], "106106182")
        self.assertEqual(len(q["options"]), 4)
        self.assertEqual(q["runs"], [{
            "run": "noc20-cs35", "week": 2, "assignment": 1, "number": 1, "due": "2020-02-12",
            "sourceUrl": "https://archive.nptel.ac.in/content/storage2/courses/downloads_new/106106182/"
                         "noc20-cs35_Week_02_Assignment_01.pdf",
            "origin": "archive"}])
        self.assertEqual(q["sourceUrl"], q["runs"][0]["sourceUrl"])
        for part in ("The Joy of Computing using Python", "Prof. Sudarshan Iyengar", "IIT Ropar", "NPTEL"):
            self.assertIn(part, q["credit"])

    def test_letter_spaced_italic_answers_are_matched_to_the_options(self):
        # Week 10 prints answers as "s . u p p e r ( )"; pdftotext -raw reads s.upper().
        res = archive("noc20-cs35_Week_10_Assignment_01.pdf")
        first = next(q for q in res.candidates if q["runs"][0]["number"] == 1)
        self.assertEqual([t.replace("\\", "") for t in accepted(first)], ["s.upper()"])

    def test_wrapped_options_stay_one_option_each(self):
        res = archive("noc20-cs35_Week_08_Assignment_01.pdf")
        self.assertTrue(res.candidates)
        for q in res.candidates:
            self.assertEqual(len(q["options"]), 4)

    def test_programming_assignment_is_refused(self):
        with self.assertRaisesRegex(Refused, "programming"):
            archive("noc20-cs35_Week_02_Assignment_02.pdf")

    def test_truncated_pdf_is_refused_not_fatal(self):
        whole = (FIX / "noc20-cs35_Week_02_Assignment_01.pdf").read_bytes()
        with self.assertRaisesRegex(Refused, "unreadable PDF"):
            importer.import_archive_pdf(whole[:len(whole) // 2], "106106182", "noc20-cs35_Week_02_Assignment_01.pdf", REG, AFTER)

    def test_unknown_course_is_refused(self):
        with self.assertRaisesRegex(Refused, "not in courses.json"):
            importer.import_archive_pdf(b"", "999999999", "noc20-cs35_Week_02_Assignment_01.pdf", REG, AFTER)


class DueDate(unittest.TestCase):
    NAME = "noc20-cs35_Week_02_Assignment_01.pdf"  # due 2020-02-12 23:59 IST

    def test_refused_one_minute_before_due(self):
        with self.assertRaisesRegex(Refused, "has not passed"):
            archive(self.NAME, datetime.fromisoformat("2020-02-12T23:58:00+05:30"))

    def test_imported_one_minute_after_due(self):
        res = archive(self.NAME, datetime.fromisoformat("2020-02-13T00:00:00+05:30"))
        self.assertEqual(len(res.candidates), 10)

    def test_missing_due_date_is_refused(self):
        with self.assertRaisesRegex(Refused, "no due date"):
            importer.check_due(None, AFTER)


class StudentUploads(unittest.TestCase):
    def test_printed_pdf_reads_its_url_from_the_page_footer(self):
        res = importer.import_student_file(FIX / "noc20-cs35_Week_02_Assignment_01.pdf", REG, AFTER)
        run = res.candidates[0]["runs"][0]
        self.assertEqual((run["run"], run["week"], run["origin"]), ("noc20-cs35", 2, "upload"))
        self.assertTrue(run["sourceUrl"].startswith("https://onlinecourses.nptel.ac.in/noc20_cs35/"))
        self.assertEqual(len(res.candidates), 10)

    def test_saved_html_page_stand_in(self):
        res = importer.import_student_file(FIX / "student-saved-page.html", REG, AFTER)
        self.assertEqual(len(res.candidates), 2)
        self.assertIn("Hurry Up!!", accepted(res.candidates[0])[0])
        self.assertEqual(accepted(res.candidates[1]), [".py"])
        run = res.candidates[1]["runs"][0]
        self.assertEqual((run["run"], run["week"], run["number"], run["due"], run["origin"]),
                         ("noc20-cs35", 2, 2, "2020-02-12", "upload"))

    def test_saved_html_before_due_date_is_refused(self):
        with self.assertRaisesRegex(Refused, "has not passed"):
            importer.import_student_file(FIX / "student-saved-page.html", REG,
                                         datetime.fromisoformat("2020-02-01T00:00:00+05:30"))

    def test_course_missing_from_the_registry_is_refused(self):
        with self.assertRaisesRegex(Refused, "not listed in courses.json"):
            importer.import_student_file(FIX / "student-saved-page.html", {"courses": {}}, AFTER)


class Discovery(unittest.TestCase):
    ROWS = cdx.parse_cdx_json((FIX / "cdx-106106182.json").read_bytes())

    def test_real_index_answer_lists_the_course_pdfs(self):
        items = cdx.assignments_from_rows(self.ROWS, "106106182")
        self.assertEqual(len(items), 45)
        self.assertEqual((items[0]["run"], items[0]["week"], items[0]["assignment"]),
                         ("noc20-cs35", 1, 1))
        self.assertEqual(items[0]["url"], "https://archive.nptel.ac.in/content/storage2/courses/"
                                          "downloads_new/106106182/noc20-cs35_Week_01_Assignment_01.pdf")

    def test_wayback_copy_is_read_from_the_address_that_was_crawled(self):
        # Real index rows are for nptel.ac.in; the same file on archive.nptel.ac.in has no copy.
        first = cdx.assignments_from_rows(self.ROWS, "106106182")[0]
        self.assertEqual(cdx.snapshot_url(first), "https://web.archive.org/web/" + first["timestamp"] +
                         "id_/https://nptel.ac.in/content/storage2/courses/downloads_new/106106182/"
                         "noc20-cs35_Week_01_Assignment_01.pdf")

    def test_other_courses_are_ignored(self):
        self.assertEqual(cdx.assignments_from_rows(self.ROWS, "106105191"), [])

    def test_offline_page_is_not_read_as_an_empty_course(self):
        with self.assertRaises(cdx.Unavailable):
            cdx.parse_cdx_json(b"<html><title>Temporarily Offline</title></html>")

    def test_fetch_falls_back_to_the_wayback_copy(self):
        item = {"file": "a.pdf", "url": "https://archive.nptel.ac.in/x/a.pdf", "timestamp": "20200101000000"}
        calls = []

        def get(url):
            calls.append(url)
            if url == item["url"]:
                raise OSError("404")
            return b"%PDF-1.4 body"
        self.assertEqual(cdx.fetch_pdf(item, get), b"%PDF-1.4 body")
        self.assertEqual(calls[1], "https://web.archive.org/web/20200101000000id_/"
                                   "https://archive.nptel.ac.in/x/a.pdf")


if __name__ == "__main__":
    unittest.main()
