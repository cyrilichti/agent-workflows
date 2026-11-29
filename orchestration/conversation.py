#!/usr/bin/env python3
"""Persistent file queue for the Kestra conversation flow."""

import fcntl
import json
import os
from pathlib import Path
import re
import sys
from tempfile import NamedTemporaryFile


def sync_directory(path):
    descriptor = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(descriptor)
    finally:
        os.close(descriptor)


def ensure_directory(path):
    if path.is_dir():
        return
    ensure_directory(path.parent)
    path.mkdir(exist_ok=True, mode=0o700)
    sync_directory(path.parent)


def write_atomic(path, text):
    ensure_directory(path.parent)
    with NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as temporary:
        try:
            temporary.write(text)
            temporary.flush()
            os.fsync(temporary.fileno())
            os.replace(temporary.name, path)
            sync_directory(path.parent)
        finally:
            Path(temporary.name).unlink(missing_ok=True)


def identifier(value):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", value):
        raise ValueError("Invalid conversation identifier")
    return value


def user_directory(root, kind, event):
    return root / kind / identifier(event["platform"]) / identifier(event["workspace_id"]) / identifier(event["user_id"])


def admit(root, event):
    for name in ("platform", "workspace_id", "conversation_id", "thread_id", "user_id", "event_id"):
        identifier(event[name])
    if event["platform"] != "rocketchat" or not isinstance(event["text"], str) or not event["text"].strip():
        raise ValueError("Invalid conversation event")

    pending = user_directory(root, "pending", event)
    completed = user_directory(root, "completed", event)
    ensure_directory(pending)
    name = f'{event["event_id"]}.json'
    with (pending / "admission.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if (pending / name).exists():
            return "pending"
        if (completed / name).exists():
            return "completed"
        counter = pending / "sequence"
        sequence = int(counter.read_text(encoding="utf-8")) + 1 if counter.exists() else 1
        write_atomic(counter, str(sequence))
        write_atomic(pending / name, json.dumps({"sequence": sequence, "event": event}, ensure_ascii=False))
    return "queued"


def main():
    root = Path(sys.argv[1]).absolute()
    operation = sys.argv[2]
    if operation != "admit":
        raise ValueError("Unknown conversation operation")
    print(admit(root, json.load(sys.stdin)))


if __name__ == "__main__":
    main()
