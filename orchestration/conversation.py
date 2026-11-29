#!/usr/bin/env python3
"""Persistent file queue for the Kestra conversation flow."""

import fcntl
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import sys
from tempfile import NamedTemporaryFile
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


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


def path_key(value):
    # Preserve readable IDs while keeping case-sensitive identities distinct on macOS volumes.
    value = identifier(value)
    return f"{value}-{sha256(value.encode('ascii')).hexdigest()[:32]}"


def user_directory(root, kind, event):
    return root / kind / identifier(event["platform"]) / path_key(event["workspace_id"]) / path_key(event["user_id"])


def admit(root, event):
    for name in ("platform", "workspace_id", "conversation_id", "thread_id", "user_id", "event_id"):
        identifier(event[name])
    if event["platform"] != "rocketchat" or not isinstance(event["text"], str) or not event["text"].strip():
        raise ValueError("Invalid conversation event")

    pending = user_directory(root, "pending", event)
    completed = user_directory(root, "completed", event)
    ensure_directory(pending)
    name = f'{path_key(event["event_id"])}.json'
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


def queued_users(root):
    pending = root / "pending"
    return [
        {"platform": directory.parent.parent.name, "workspace_id": directory.parent.name.rsplit("-", 1)[0],
         "user_id": directory.name.rsplit("-", 1)[0]}
        for directory in sorted(pending.glob("*/*/*"))
        if directory.is_dir() and next(directory.glob("*.json"), None) is not None
    ]


def drain(root, key, process):
    pending = user_directory(root, "pending", key)
    if not pending.is_dir():
        return 0
    completed = user_directory(root, "completed", key)
    count = 0
    with (pending / "processing.lock").open("a") as lock:
        while True:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                return count
            try:
                while True:
                    batch = [(path, json.loads(path.read_text(encoding="utf-8"))) for path in pending.glob("*.json")]
                    if not batch:
                        break
                    for path, record in sorted(batch, key=lambda item: item[1]["sequence"]):
                        process(record["event"], path)
                        ensure_directory(completed)
                        os.replace(path, completed / path.name)
                        sync_directory(completed)
                        sync_directory(pending)
                        count += 1
            finally:
                fcntl.flock(lock, fcntl.LOCK_UN)
            if next(pending.glob("*.json"), None) is None:
                return count


def request_json(url, headers, payload=None, timeout=15):
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8") if payload is not None else None
    request = Request(url, data=body, headers={**headers, "Content-Type": "application/json"})
    try:
        with urlopen(request, timeout=timeout) as response:
            return response.status, json.load(response)
    except HTTPError as error:
        with error:
            try:
                return error.code, json.load(error)
            except ValueError:
                return error.code, {}


def history_path(root, event):
    return (root / "memories" / identifier(event["platform"]) / path_key(event["workspace_id"])
            / path_key(event["conversation_id"]) / path_key(event["thread_id"]) / f'{path_key(event["user_id"])}.md')


def recent_history(path):
    if not path.exists():
        return ""
    with path.open("rb") as file:
        size = file.seek(0, os.SEEK_END)
        file.seek(max(0, size - 16_000))
        return file.read().decode("utf-8", errors="ignore")


def record_turn(path, event, answer):
    marker = f'<!-- event:{event["event_id"]} -->'
    previous = path.read_text(encoding="utf-8") if path.exists() else ""
    if marker in previous.splitlines():
        return
    question = event["text"].replace("<!--", "&lt;!--")
    reply = answer.replace("<!--", "&lt;!--")
    write_atomic(path, f"{previous}{marker}\n\n### User\n\n{question}\n\n### Agent\n\n{reply}\n\n")


def publish(event, answer, reply_id, config, already_attempted):
    url = config["rocketUrl"] + "/api/v1/"
    headers = {"X-User-Id": config["agentId"], "X-Auth-Token": config["agentToken"]}

    def verify(result):
        message = result.get("message", {})
        if (message.get("_id") != reply_id or message.get("rid") != event["conversation_id"]
                or message.get("tmid") != event["thread_id"] or message.get("u", {}).get("_id") != config["agentId"]):
            raise RuntimeError("Rocket.Chat returned a different reply identity")

    if already_attempted:
        status, response = request_json(url + "chat.getMessage?" + urlencode({"msgId": reply_id}), headers)
        if status == 200 and response.get("success") is True:
            verify(response)
            return
        if status not in (400, 404):
            raise RuntimeError("Rocket.Chat reply reconciliation unavailable")

    message = {"_id": reply_id, "rid": event["conversation_id"], "tmid": event["thread_id"], "msg": answer}
    status, response = request_json(url + "chat.sendMessage", headers, {"message": message})
    if status != 200 or response.get("success") is not True:
        raise RuntimeError("Rocket.Chat did not confirm the reply")
    verify(response)


def process_event(root, event, record_path, config):
    record = json.loads(record_path.read_text(encoding="utf-8"))
    if record.get("published"):
        return
    history = history_path(root, event)
    if "answer" not in record:
        status, response = request_json(
            config["answerUrl"], {"Authorization": f'Bearer {config["bridgeToken"]}'},
            {"history": recent_history(history), "text": event["text"]}, timeout=config["answerTimeout"],
        )
        if status != 200 or not isinstance(response.get("text"), str) or not response["text"].strip():
            raise RuntimeError("Conversation skill did not return a response")
        record["answer"] = response["text"]
        write_atomic(record_path, json.dumps(record, ensure_ascii=False))

    record_turn(history, event, record["answer"])
    already_attempted = record.get("attempted", False)
    if not already_attempted:
        record["attempted"] = True
        write_atomic(record_path, json.dumps(record, ensure_ascii=False))

    identity = (event["platform"], event["workspace_id"], event["conversation_id"], event["event_id"])
    reply_id = "agent" + sha256("/".join(identity).encode("ascii")).hexdigest()[:32]
    publish(event, record["answer"], reply_id, config, already_attempted)
    record["published"] = True
    write_atomic(record_path, json.dumps(record, ensure_ascii=False))


def main():
    root = Path(sys.argv[1]).absolute()
    operation = sys.argv[2]
    if operation == "admit":
        print(admit(root, json.load(sys.stdin)))
    elif operation == "users":
        print(json.dumps(queued_users(root)))
    elif operation == "drain":
        config = json.load(sys.stdin)
        print(drain(root, config["key"], lambda event, path: process_event(root, event, path, config)))
    else:
        raise ValueError("Unknown conversation operation")


if __name__ == "__main__":
    main()
