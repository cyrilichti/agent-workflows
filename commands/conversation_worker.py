#!/usr/bin/env python3
"""Persistent file queue for the Kestra conversation flow."""

import fcntl
from functools import lru_cache
from hashlib import sha256
from importlib.util import module_from_spec, spec_from_file_location
import json
import os
from pathlib import Path
import re
import sys
from tempfile import NamedTemporaryFile, TemporaryDirectory
from time import monotonic, sleep
from urllib.error import HTTPError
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
    if not isinstance(event["text"], str) or not event["text"].strip():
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
    return (root / identifier(event["platform"]) / path_key(event["workspace_id"])
            / path_key(event["conversation_id"]) / path_key(event["thread_id"]) / f'{path_key(event["user_id"])}.md')


def open_history(state_root, history_root, event):
    history = history_path(history_root, event)
    legacy = history_path(state_root / "memories", event)
    if not history.exists() and legacy.is_file():
        ensure_directory(history.parent)
        os.replace(legacy, history)
        sync_directory(history.parent)
        sync_directory(legacy.parent)
    return history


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


def model_prompt(skill, history, text):
    instructions = f"{skill}\n\nConversation input (JSON)\n"

    def render(context):
        return instructions + json.dumps({"history": context, "text": text})

    allowance = 16_000 - len(render(""))
    if allowance < 0:
        return None
    context = history[-allowance:] if allowance else ""
    prompt = render(context)
    while len(prompt) > 16_000:
        context = context[max(1, len(context) // 4):]
        prompt = render(context)
    return prompt


def generate_answer(config, event, history):
    skill_file = Path(__file__).resolve().parent.parent / "skills" / "conversation" / "SKILL.md"
    skill = skill_file.read_text(encoding="utf-8").split("---", 2)[-1].strip()
    prompt = model_prompt(skill, history, event["text"])
    if prompt is None:
        return "Ce message est trop long pour un seul échange. Peux-tu le raccourcir ?"
    request_id = "chat-" + sha256(json.dumps([event["workspace_id"], event["event_id"]]).encode()).hexdigest()[:32]
    session_id = sha256(json.dumps([event["workspace_id"], event["thread_id"], event["user_id"]]).encode()).hexdigest()
    headers = {"Authorization": f'Bearer {config["bridgeToken"]}'}
    deadline = monotonic() + 15
    with TemporaryDirectory(prefix="conversation-model-") as directory:
        payload = {
            "requestId": request_id, "directory": directory, "prompt": prompt, "timeoutMs": 120_000,
            "trace": {"name": "conversation", "observationName": "answer-message",
                      "tags": [event["platform"], "conversation"], "sessionId": session_id},
        }
        while True:
            status, response = request_json(config["modelUrl"], headers, payload, timeout=125)
            if status != 429 or monotonic() >= deadline:
                break
            sleep(1)
    text = response.get("text")
    if status != 200 or response.get("status") != "completed" or not isinstance(text, str) or not text.strip():
        raise RuntimeError("The model did not return a response. The message remains queued.")
    return text.strip()


@lru_cache
def provider_for(name):
    path = Path(__file__).resolve().parent.parent / "providers" / identifier(name) / "conversation.py"
    spec = spec_from_file_location("conversation_provider", path)
    provider = module_from_spec(spec)
    spec.loader.exec_module(provider)
    return provider


def process_event(root, event, record_path, config):
    record = json.loads(record_path.read_text(encoding="utf-8"))
    if record.get("published"):
        return
    history = open_history(root, Path(config["historyDirectory"]), event)
    if "answer" not in record:
        record["answer"] = generate_answer(config, event, recent_history(history))
        write_atomic(record_path, json.dumps(record, ensure_ascii=False))

    record_turn(history, event, record["answer"])
    already_attempted = record.get("attempted", False)
    if not already_attempted:
        record["attempted"] = True
        write_atomic(record_path, json.dumps(record, ensure_ascii=False))

    identity = (event["platform"], event["workspace_id"], event["conversation_id"], event["event_id"])
    reply_id = "agent" + sha256("/".join(identity).encode("ascii")).hexdigest()[:32]
    provider_for(event["platform"]).publish(event, record["answer"], reply_id, config, already_attempted, request_json)
    record["published"] = True
    write_atomic(record_path, json.dumps(record, ensure_ascii=False))


def main():
    root = Path(sys.argv[1]).absolute()
    operation = sys.argv[2]
    if operation == "admit":
        print(admit(root, json.load(sys.stdin)))
    elif operation == "drain":
        config = json.load(sys.stdin)
        print(drain(root, config["key"], lambda event, path: process_event(root, event, path, config)))
    else:
        raise ValueError("Unknown conversation operation")


if __name__ == "__main__":
    main()
