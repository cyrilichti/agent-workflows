import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Event
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import conversation_worker as conversation
from conversation_worker import admit, drain, history_path, open_history, path_key, process_event, user_directory


def event(message_id, user="Alice", thread="Root"):
    return {
        "platform": "rocketchat", "workspace_id": "local", "conversation_id": "Room",
        "thread_id": thread, "user_id": user, "event_id": message_id, "text": message_id,
    }


class AdmissionTest(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)

    def test_same_event_concurrently_gets_one_entry(self):
        message = event("A1")
        with ThreadPoolExecutor(max_workers=5) as pool:
            outcomes = list(pool.map(lambda _: admit(self.root, message), range(5)))
        self.assertCountEqual(outcomes, ["queued", "pending", "pending", "pending", "pending"])
        pending = user_directory(self.root, "pending", message)
        self.assertEqual(list(pending.glob("*.json")), [pending / f'{path_key("A1")}.json'])

    def test_admission_order_and_completed_deduplication(self):
        first, second = event("z"), event("a")
        for message in (first, second):
            self.assertEqual(admit(self.root, message), "queued")
        pending = user_directory(self.root, "pending", first)
        z, a = (f"{path_key(value)}.json" for value in ("z", "a"))
        self.assertEqual(json.loads((pending / z).read_text())["sequence"], 1)
        self.assertEqual(json.loads((pending / a).read_text())["sequence"], 2)
        completed = user_directory(self.root, "completed", first)
        completed.mkdir(parents=True)
        (pending / z).rename(completed / z)
        self.assertEqual(admit(self.root, first), "completed")
        self.assertFalse((pending / z).exists())

    def test_rejects_unsafe_identifiers(self):
        with self.assertRaises(ValueError):
            admit(self.root, event("../outside"))

    def test_drains_same_user_in_order_and_another_user_in_parallel(self):
        a1, a2, b1 = event("A1"), event("A2"), event("B1", "Bob")
        first_running, release = Event(), Event()
        processed = []

        def process(message, _path):
            if message == a1:
                first_running.set()
                self.assertTrue(release.wait(3))
            processed.append(message["event_id"])

        admit(self.root, a1)
        with ThreadPoolExecutor() as pool:
            worker = pool.submit(drain, self.root, a1, process)
            try:
                self.assertTrue(first_running.wait(3))
                admit(self.root, a2)
                admit(self.root, b1)
                self.assertEqual(drain(self.root, a2, process), 0)
                self.assertEqual(drain(self.root, b1, process), 1)
                self.assertEqual(processed, ["B1"])
            finally:
                release.set()
            self.assertEqual(worker.result(3), 2)
        self.assertEqual(processed, ["B1", "A1", "A2"])
        self.assertFalse(list(user_directory(self.root, "pending", a1).glob("*.json")))

    def test_failed_processing_leaves_pending_user_for_recovery(self):
        message = event("A1")
        admit(self.root, message)

        def fail(_message, _path):
            raise RuntimeError("interrupted")

        with self.assertRaises(RuntimeError):
            drain(self.root, message, fail)
        self.assertEqual(len(list(user_directory(self.root, "pending", message).glob("*.json"))), 1)
        self.assertEqual(drain(self.root, message, lambda *_: None), 1)
        self.assertEqual(admit(self.root, message), "completed")

    def test_enqueue_during_unlock_is_picked_up_by_current_drainer(self):
        a1, a2 = event("A1"), event("A2")
        admit(self.root, a1)
        original = conversation.fcntl.flock
        enqueue = True

        def flock(file, operation):
            nonlocal enqueue
            if enqueue and operation == conversation.fcntl.LOCK_UN:
                enqueue = False
                admit(self.root, a2)
            return original(file, operation)

        with patch("conversation_worker.fcntl.flock", flock):
            self.assertEqual(drain(self.root, a1, lambda *_: None), 2)

    def test_recovers_an_uncertain_post_without_duplicate_inference_or_history(self):
        a1, a2 = event("A1"), event("A2")
        for message in (a1, a2):
            admit(self.root, message)
        config = {"modelUrl": "http://bridge/", "bridgeToken": "test",
                  "providerUrl": "http://rocket", "botUserId": "Agent", "botToken": "test",
                  "historyDirectory": str(self.root / "history")}
        requests, posts = [], {}

        def request(url, _headers, payload=None, timeout=None):
            if url == config["modelUrl"]:
                data = json.loads(payload["prompt"].splitlines()[-1])
                requests.append(data)
                return 200, {"status": "completed", "text": f'answer to {data["text"]}'}
            if "getMessage" in url:
                stored = posts[url.split("msgId=")[-1]]
                return 200, {"success": True, "message": stored}
            reply = {**payload["message"], "u": {"_id": "Agent"}}
            posts[reply["_id"]] = reply
            if len(posts) == 1:
                raise TimeoutError("the server accepted the reply before disconnecting")
            return 200, {"success": True, "message": reply}

        def process(message, path):
            process_event(self.root, message, path, config)

        with patch("conversation_worker.request_json", request):
            with self.assertRaises(TimeoutError):
                drain(self.root, a1, process)
            self.assertEqual(drain(self.root, a1, process), 2)

        self.assertEqual([request["text"] for request in requests], ["A1", "A2"])
        self.assertIn("answer to A1", requests[1]["history"])
        self.assertEqual(len(posts), 2)
        self.assertTrue(all(reply["tmid"] == "Root" for reply in posts.values()))
        history = history_path(Path(config["historyDirectory"]), a1).read_text()
        self.assertEqual(history.count("<!-- event:A1 -->"), 1)
        self.assertEqual(history.count("<!-- event:A2 -->"), 1)
        self.assertNotEqual(history_path(self.root, a1), history_path(self.root, event("A1", thread="Other")))
        self.assertNotEqual(str(history_path(self.root, a1)).lower(),
                            str(history_path(self.root, event("A1", user="alice"))).lower())

    def test_moves_legacy_history_before_the_next_turn(self):
        message = event("A1")
        legacy = history_path(self.root / "memories", message)
        legacy.parent.mkdir(parents=True)
        legacy.write_text("Previous answer", encoding="utf-8")
        history = open_history(self.root, self.root / "history", message)
        self.assertEqual(history.read_text(encoding="utf-8"), "Previous answer")
        self.assertFalse(legacy.exists())
