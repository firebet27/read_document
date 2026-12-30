import unittest
from unittest import mock

import server
from question_search import analyze_question, search_plan


class QuestionSearchTests(unittest.TestCase):
    def test_vietnamese_question_keeps_only_technical_words(self):
        plan = search_plan("Hãy giải thích cho tôi cách hoạt động của tính năng Carrier Aggregation")
        self.assertEqual(plan[0], ("Carrier Aggregation feature", "full"))

    def test_translates_vietnamese_terms(self):
        parts = analyze_question("chuyển giao giữa các cell NR bị rớt")
        self.assertEqual(parts["technical"], ["cell", "NR"])
        self.assertIn("handover", parts["translated"])

    def test_longest_phrase_is_translated_first(self):
        self.assertEqual(analyze_question("Mentor cần dữ liệu đầu vào nào")["translated"], ["input", "data"])
        self.assertEqual(analyze_question("RanPlan các bước thiết kế indoor")["translated"], ["procedure", "design"])

    def test_long_question_does_not_lose_words_at_the_end(self):
        parts = analyze_question("Làm sao để tôi có thể kiểm tra trạng thái các cell đang bị lỗi trên Baseband bằng lệnh AMOS")
        self.assertEqual(parts["technical"], ["cell", "Baseband", "AMOS"])

    def test_capitalised_vietnamese_word_is_not_a_term(self):
        self.assertEqual(analyze_question("Tham số pMax dùng để làm gì")["technical"], ["pMax"])
        self.assertEqual(analyze_question("Quy trình thay card Baseband")["technical"], ["card", "Baseband"])

    def test_acronyms_survive_the_filler_list(self):
        self.assertEqual(analyze_question("CA là gì")["technical"], ["CA"])

    def test_question_typed_without_marks(self):
        parts = analyze_question("cach cau hinh handover nhu the nao")
        self.assertEqual(parts["technical"], ["handover"])
        self.assertEqual(parts["translated"], ["configuration"])

    def test_vendor_names_become_filters(self):
        parts = analyze_question("So sánh Massive MIMO của Ericsson và ZTE")
        self.assertEqual(parts["vendors"], ["ericsson", "zte"])
        self.assertEqual(parts["technical"], ["Massive", "MIMO"])

    def test_vietnamese_document_question_still_searches_original_words(self):
        question = "quy định vận hành của trung tâm"
        self.assertIn((question, "any"), search_plan(question))

    def test_many_words_are_ranked_instead_of_all_required(self):
        plan = search_plan("Quy trình thay thế card Baseband 6630 khi gặp sự cố phần cứng cần lưu ý gì về license")
        self.assertEqual({mode for words, mode in plan if "replace" in words}, {"any"})

    def test_empty_question_has_a_plan(self):
        self.assertEqual(search_plan("là gì"), [("là gì", "any")])

    def test_follow_up_borrows_the_earlier_topic(self):
        history = server.clean_history([
            {"role": "user", "content": "Carrier Aggregation là gì"},
            {"role": "assistant", "content": "Là tính năng gộp sóng mang."},
        ])
        self.assertIn("Carrier Aggregation", server.question_with_topic("nó có lợi gì?", history))
        self.assertEqual(server.question_with_topic("MIMO là gì?", history), "MIMO là gì?")

    def test_follow_up_with_a_term_still_keeps_the_topic(self):
        history = [{"role": "user", "content": "Carrier Aggregation là gì"}]
        self.assertIn("Carrier Aggregation", server.question_with_topic("Muốn bật nó thì cần license gì?", history))
        self.assertIn("Carrier Aggregation", server.question_with_topic("tính năng này cần phần cứng gì?", history))

    def test_definition_stubs_wait_for_real_explanations(self):
        calls = []

        def fake(words, package_id, limit, *, vendor=None, mode="", min_chars=0):
            calls.append(min_chars)
            return []

        with mock.patch.object(server, "search_pages", side_effect=fake):
            server.search_question("Massive MIMO là gì", None)
            explained, calls[:] = calls[:], []
            server.search_question("Tham số pMax là gì", None)
        self.assertEqual(explained[:3], [server.STUB_PAGE_CHARS, server.EMPTY_PAGE_CHARS, 0])
        self.assertEqual(calls[:2], [server.EMPTY_PAGE_CHARS, 0])

    def test_history_is_trimmed_and_checked(self):
        self.assertEqual(server.clean_history("x"), [])
        turns = [{"role": "user", "content": "a" * 5000}] * 9 + [{"role": "system", "content": "x"}, 3]
        cleaned = server.clean_history(turns)
        self.assertEqual(len(cleaned), 6)
        self.assertEqual(len(cleaned[0]["content"]), 1200)

    def test_history_reaches_the_model_and_errors_do_not_break_it(self):
        with mock.patch.object(server, "retrieve_context", return_value=("nguồn", [])) as retrieve, \
                mock.patch.object(server, "run_ai_routes", return_value=("xong", "9router", False)) as routes:
            server.call_ai("nó có lợi gì?", None, None, [{"role": "user", "content": "Carrier Aggregation là gì"}])
        self.assertIn("Carrier Aggregation", retrieve.call_args.args[0])
        self.assertIn("CÂU HỎI HIỆN TẠI:\nnó có lợi gì?", routes.call_args.args[1])

    def test_bare_label_answer_is_asked_again(self):
        with mock.patch.object(server, "retrieve_context", return_value=("nguồn", [])), \
                mock.patch.object(server, "run_ai_routes",
                                  side_effect=[("[THIẾU NGUỒN]", "9router", False), ("đã có phần", "9router", False)]):
            result = server.call_ai("Mentor cần dữ liệu gì", None, None, [], True, False)
        self.assertEqual(result["answer"], "đã có phần")

    def test_connection_errors_are_readable(self):
        refused = server.urllib.error.URLError(ConnectionRefusedError(111, "Connection refused"))
        self.assertIn("Không kết nối được", server.connection_reason(refused))
        self.assertIn("Quá thời gian", server.connection_reason(server.urllib.error.URLError(TimeoutError())))
        self.assertEqual(server.connection_reason(RuntimeError("hết quota")), "hết quota")


if __name__ == "__main__":
    unittest.main()
