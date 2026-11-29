import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Event
from tempfile import TemporaryDirectory
import unittest

from conversation import admit, drain, queued_users, user_directory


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
        self.assertEqual(list(pending.glob("*.json")), [pending / "A1.json"])

    def test_admission_order_and_completed_deduplication(self):
        first, second = event("z"), event("a")
        for message in (first, second):
            self.assertEqual(admit(self.root, message), "queued")
        pending = user_directory(self.root, "pending", first)
        self.assertEqual(json.loads((pending / "z.json").read_text())["sequence"], 1)
        self.assertEqual(json.loads((pending / "a.json").read_text())["sequence"], 2)
        completed = user_directory(self.root, "completed", first)
        completed.mkdir(parents=True)
        (pending / "z.json").rename(completed / "z.json")
        self.assertEqual(admit(self.root, first), "completed")
        self.assertFalse((pending / "z.json").exists())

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
        self.assertEqual(queued_users(self.root), [])

    def test_failed_processing_leaves_pending_user_for_recovery(self):
        message = event("A1")
        admit(self.root, message)

        def fail(_message, _path):
            raise RuntimeError("interrupted")

        with self.assertRaises(RuntimeError):
            drain(self.root, message, fail)
        self.assertEqual(queued_users(self.root), [dict(platform="rocketchat", workspace_id="local", user_id="Alice")])
        self.assertEqual(drain(self.root, message, lambda *_: None), 1)
        self.assertEqual(admit(self.root, message), "completed")
