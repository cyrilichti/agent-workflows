from urllib.parse import urlencode


def publish(event, answer, reply_id, config, already_attempted, request_json):
    url = config["providerUrl"] + "/api/v1/"
    headers = {"X-User-Id": config["botUserId"], "X-Auth-Token": config["botToken"]}

    def verify(result):
        message = result.get("message", {})
        if (message.get("_id") != reply_id or message.get("rid") != event["conversation_id"]
                or message.get("tmid") != event["thread_id"] or message.get("u", {}).get("_id") != config["botUserId"]):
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
