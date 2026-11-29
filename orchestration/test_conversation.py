import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from conversation import admit, user_directory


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
