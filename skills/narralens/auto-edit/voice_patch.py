"""NL-023 口语稿局改：只改目标句的文本与重音，清空其估计时长，其余原样保留。

合同见 docs/execution/v1-creative-quality/voice-intent-example.json；每句另带 shot_slot 正整数。
纯函数：不改入参，返回独立新稿；script_version 由调用者负责。
"""
import copy

NOT_REQUESTED = "NOT_REQUESTED"


def _require(condition, message):
    if not condition:
        raise ValueError(message)


def _index(draft):
    """校验稿件结构与稳定唯一句 ID，返回 {utterance_id: 句}。"""
    _require(isinstance(draft, dict), "draft must be a dict")
    items = draft.get("utterances")
    _require(isinstance(items, list) and items, "draft.utterances must be a non-empty list")
    index = {}
    for item in items:
        _require(isinstance(item, dict), "utterance must be a dict")
        uid = item.get("utterance_id")
        _require(isinstance(uid, str) and uid.strip(), "utterance_id must be a non-empty string")
        _require(uid not in index, f"duplicate utterance_id: {uid}")
        slot = item.get("shot_slot")
        _require(isinstance(slot, int) and not isinstance(slot, bool) and slot > 0,
                 f"shot_slot must be a positive integer: {uid}")
        index[uid] = item
    return index


def patch(draft, utterance_id, spoken_text, emphasis):
    """返回独立新稿：目标句换文本与重音、估计时长置空；实声与实测一律拒改。"""
    index = _index(draft)
    _require(isinstance(utterance_id, str) and utterance_id in index,
             f"unknown utterance_id: {utterance_id!r}")
    _require(isinstance(spoken_text, str) and spoken_text.strip(),
             "spoken_text must be a non-empty string")
    _require(isinstance(emphasis, list)
             and all(isinstance(word, str) and word.strip() for word in emphasis),
             "emphasis must be a list of non-empty strings")
    _require(all(word in spoken_text for word in emphasis),
             "emphasis must appear in the new spoken_text")
    _require(draft.get("generation_status") == NOT_REQUESTED,
             "generation_status must be NOT_REQUESTED")
    _require(draft.get("service_binding") is None, "service_binding must be null")
    target = index[utterance_id]
    _require(target.get("audio_asset_id") is None, "target is already bound to audio")
    _require(target.get("actual_duration_seconds") is None, "target has a measured duration")
    _require(isinstance(target.get("delivery_intent"), dict),
             "target delivery_intent must be a dict")

    out = copy.deepcopy(draft)
    patched = next(item for item in out["utterances"] if item["utterance_id"] == utterance_id)
    patched["spoken_text"] = spoken_text
    patched["delivery_intent"]["emphasis"] = list(emphasis)
    patched["estimated_duration_seconds"] = None
    return out
