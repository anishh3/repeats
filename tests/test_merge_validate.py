"""Merge and validation tests.

Candidates come from the real archive PDF in tests/fixtures. The archive holds
only one run per course, so a second run is a STAND-IN: the same real
questions relabelled as run noc21-cs99. It exercises the merge rules only.
"""
import copy
import json
import unittest
from datetime import datetime, timezone
from pathlib import Path

from nptelbank import importer, merge, text, validate

ROOT = Path(__file__).resolve().parent.parent
FIX = Path(__file__).parent / "fixtures"
REG = importer.load_registry()
NOW = datetime(2026, 12, 13, tzinfo=timezone.utc)
NAME = "noc20-cs35_Week_02_Assignment_01.pdf"


def real_candidates():
    return importer.import_archive_pdf((FIX / NAME).read_bytes(), "106106182", NAME, REG, NOW).candidates


def relabelled(q, run="noc21-cs99"):
    c = copy.deepcopy(q)
    c["runs"][0].update(run=run, sourceUrl=q["runs"][0]["sourceUrl"].replace("noc20-cs35", run))
    return c


def real_course_doc():
    return json.loads((ROOT / "data" / "106106182.json").read_text(encoding="utf-8"))


class Merge(unittest.TestCase):
    def test_same_text_in_a_second_run_joins_and_records_both_runs(self):
        base = real_candidates()
        qs, rep = merge.merge_course(base, [relabelled(base[0])])
        self.assertEqual(len(qs), 10)
        self.assertEqual(rep["exact"], 1)
        self.assertEqual([r["run"] for r in qs[0]["runs"]], ["noc20-cs35", "noc21-cs99"])

    def test_similar_questions_of_one_assignment_stay_separate(self):
        # Week 2 asks "colours in the domain of region B" and "... region C" in one
        # assignment; they differ by one letter yet are different questions.
        name = "noc18-cs19_Week_02_Assignment_01.pdf"
        cands = importer.import_archive_pdf((FIX / name).read_bytes(), "106106158", name, REG, NOW).candidates
        stems = [q["stem"] for q in cands]
        self.assertTrue(any("region B" in s for s in stems) and any("region C" in s for s in stems))
        qs, rep = merge.merge_course([], cands)
        self.assertEqual((len(qs), rep["near"], rep["conflicts"]), (len(cands), 0, []))

    def test_questions_whose_option_pictures_differ_stay_separate(self):
        # STAND-IN second run: one real question, and the same stem over another question's option pictures.
        name = "noc20-cs06_Week_09_Assignment_01.pdf"
        cands = importer.import_archive_pdf((FIX / name).read_bytes(), "106105171", name, REG, NOW).candidates
        search = cands[5]
        other = relabelled(search)
        other["options"] = copy.deepcopy(cands[7]["options"])
        other["id"] = "q" + "0" * 20
        qs, rep = merge.merge_course([search], [other])
        self.assertEqual((len(qs), rep["near"], rep["conflicts"]), (2, 0, []))

    def test_same_page_by_upload_and_by_archive_is_one_appearance(self):
        archived = real_candidates()
        uploaded = importer.import_student_file(FIX / NAME, REG, NOW).candidates
        qs, rep = merge.merge_course(archived, uploaded)
        self.assertEqual((len(qs), rep["already"]), (10, 10))
        self.assertTrue(all(len(q["runs"]) == 1 for q in qs))
        qs, rep = merge.merge_course(uploaded, archived)
        self.assertEqual((len(qs), rep["already"]), (10, 10))

    def test_importing_the_same_page_twice_changes_nothing(self):
        base = real_candidates()
        qs, rep = merge.merge_course(base, real_candidates())
        self.assertEqual((len(qs), rep["already"]), (10, 10))
        self.assertTrue(all(len(q["runs"]) == 1 for q in qs))

    def test_reworded_question_joins_as_a_near_duplicate(self):
        base = real_candidates()
        reworded = relabelled(base[1])
        reworded["stem"] = reworded["stem"].rstrip("?.") + " exactly?"
        reworded["id"] = "qreworded"
        qs, rep = merge.merge_course(base, [reworded])
        self.assertEqual((rep["near"], len(qs)), (1, 10))
        self.assertEqual(len(qs[1]["runs"]), 2)

    def test_same_text_with_a_different_answer_is_dropped_as_ambiguous(self):
        base = real_candidates()
        other = relabelled(base[0])
        other["accepted"] = [o["id"] for o in other["options"] if o["id"] not in base[0]["accepted"]][:1]
        qs, rep = merge.merge_course(base, [other])
        self.assertEqual(rep["dropped"], [base[0]["id"]])
        self.assertEqual(len(qs), 9)

    def test_index_counts_questions_that_repeat_across_runs(self):
        base = real_candidates()
        qs, _ = merge.merge_course(base, [relabelled(base[0])])
        doc = merge.course_document("106106182", REG["courses"]["106106182"], qs)
        entry = merge.index_document(REG["courses"], {"106106182": doc})["courses"][0]
        self.assertEqual((entry["questionCount"], entry["repeatedQuestionCount"]), (10, 1))
        self.assertEqual(entry["runs"], ["noc20-cs35", "noc21-cs99"])


class Validation(unittest.TestCase):
    def check(self, mutate):
        doc = real_course_doc()
        mutate(doc["questions"][0])
        return validate.validate_course(doc, "x.json", ROOT)

    def test_shipped_data_is_valid(self):
        self.assertEqual(validate.validate_data(), [])

    def test_item_without_an_accepted_answer_is_rejected(self):
        self.assertTrue(self.check(lambda q: q.update(accepted=[])))

    def test_item_without_a_source_is_rejected(self):
        self.assertTrue(self.check(lambda q: q.pop("sourceUrl")))

    def test_links_of_the_withdrawn_papers_open_the_archived_copy_of_their_own_paper(self):
        # NPTEL answers 404 for these two courses' papers, and a student's Source PDF link must still open the paper.
        for course in ("106106179", "106106131"):
            doc = json.loads((ROOT / "data" / f"{course}.json").read_text(encoding="utf-8"))
            for q in doc["questions"]:
                for run in q["runs"]:
                    paper = f"{run['run']}_Week_{run['week']:02d}_Assignment_{run['assignment']:02d}.pdf"
                    self.assertRegex(run["sourceUrl"],
                                     r"^https://web\.archive\.org/web/\d{14}if_/https://nptel\.ac\.in/content/storage2/"
                                     rf"courses/downloads_new/{course}/{paper}$", q["id"])

    def test_an_archived_copy_of_a_page_outside_nptel_is_not_a_source(self):
        def elsewhere(q):
            url = "https://web.archive.org/web/20210415014745if_/https://example.com/paper.pdf"
            q["sourceUrl"] = q["runs"][0]["sourceUrl"] = url
        errs = self.check(elsewhere)
        self.assertTrue(any("sourceUrl" in e for e in errs), errs)

    def test_accepted_answer_that_is_not_an_option_is_rejected(self):
        errs = self.check(lambda q: q.update(accepted=["zzz"]))
        self.assertTrue(any("accepted" in e for e in errs))

    def test_edited_text_no_longer_matches_its_id(self):
        errs = self.check(lambda q: q.update(stem=q["stem"] + " edited"))
        self.assertTrue(any("id" in e for e in errs))

    def test_question_with_three_options_is_not_exam_format(self):
        def drop(q):
            q["options"] = q["options"][:3]
            q["accepted"] = [a for a in q["accepted"] if a in {o["id"] for o in q["options"]}] or [q["options"][0]["id"]]
        errs = self.check(drop)
        self.assertTrue(any("exam format" in e for e in errs))

    def test_credit_must_name_the_course_instructor_institute_and_nptel(self):
        errs = self.check(lambda q: q.update(credit="Course notes. Source: NPTEL. Licensed CC BY-NC-SA 4.0."))
        self.assertTrue(any("credit does not name the instructor" in e for e in errs))

    def test_missing_option_picture_is_reported(self):
        doc = json.loads((ROOT / "data" / "106105171.json").read_text(encoding="utf-8"))
        q = next(q for q in doc["questions"] if "image" in q["options"][0])
        q["options"][0]["image"] = "data/images/106105171/0000000000000000.webp"
        errs = validate.validate_course(doc, "x.json", ROOT)
        self.assertTrue(any("0000000000000000.webp is missing" in e for e in errs), errs)

    def test_missing_image_file_is_reported(self):
        doc = real_course_doc()
        q = next(q for q in doc["questions"] if q["images"])
        q["images"] = ["data/images/106106182/0000000000000000.webp"]
        self.assertTrue(any("image" in e for e in validate.validate_course(doc, "x.json", ROOT)))


class Text(unittest.TestCase):
    def test_normalise_folds_case_space_quotes_and_width(self):
        self.assertEqual(text.normalise("  Print(“Hi”)\n  Ａ "), 'print("hi") a')

    def test_id_ignores_option_order_and_spacing(self):
        a = text.question_id("Q  one", ["x", "y"], [])
        b = text.question_id("q one", ["y", "x"], [])
        self.assertEqual(a, b)
        self.assertNotEqual(a, text.question_id("q two", ["y", "x"], []))
        self.assertRegex(a, r"^q[0-9a-f]{20}$")

    def test_markdown_escapes_so_prices_and_stars_are_not_formatting(self):
        self.assertEqual(text.to_markdown("a*b $5"), "a\\*b \\$5")


if __name__ == "__main__":
    unittest.main()
