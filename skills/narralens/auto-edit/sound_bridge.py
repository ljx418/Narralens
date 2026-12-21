"""NL-024/027 环境声桥接：为 export-candidate.ts 现有的 FFmpeg filter_complex 生成音频滤镜串。

    audio_filter(clips, bridges) -> str

    clips   [{"frames": 30fps 正整数, "mute": bool}, ...]，对应输入序号 1..N
    bridges {前镜号(1 起): "J" | "L"}；J = 后镜声音先入，L = 前镜声音延后
    返回    可直接交给 -filter_complex 的字符串：读 [1:a]..[N:a]，输出 [mix]

每段 48kHz 立体声，按 frames*1600 精确计样，总样本数不变。边界只取相邻镜头自身的样本
（atrim 定界 + aloop 兜底补足），不越界；静音镜头只合成静音，从不读它的音轨；
桥接涉及静音镜头、镜头过短或参数不合法一律拒绝。仅用于环境声，不适用于对白。
纯函数：不读文件、不改入参。
"""

SAMPLE_RATE = 48000
SAMPLES_PER_FRAME = 1600
BRIDGE_SAMPLES = 9600  # 0.2 秒短叠化窗口
MODES = ("J", "L")


def _require(condition, message):
    if not condition:
        raise ValueError(message)


def _samples(clip):
    return clip["frames"] * SAMPLES_PER_FRAME


def _index(clips):
    _require(isinstance(clips, (list, tuple)) and clips, "clips must be a non-empty list")
    for i, clip in enumerate(clips, 1):
        _require(isinstance(clip, dict), f"clip {i} must be a dict")
        frames = clip.get("frames")
        _require(isinstance(frames, int) and not isinstance(frames, bool) and frames > 0,
                 f"clip {i} frames must be a positive integer")
        _require(isinstance(clip.get("mute"), bool), f"clip {i} mute must be a bool")


def _bridges(bridges, count):
    _require(bridges is None or isinstance(bridges, dict), "bridges must be a dict or None")
    planned = {}
    for key, mode in (bridges or {}).items():
        _require(isinstance(key, int) and not isinstance(key, bool),
                 f"bridge key must be an integer: {key!r}")
        _require(1 <= key < count, f"bridge key out of range: {key}")
        _require(mode in MODES, f"unsupported bridge mode: {mode!r}")
        planned[key] = mode
    return dict(sorted(planned.items()))


def _plan(clips, bridges):
    """返回 (host_head, host_tail, sources, beds)：窗口与取材区都落在镜头自身的样本范围内。"""
    window = BRIDGE_SAMPLES
    host_head, host_tail, sources, beds = {}, {}, {}, {}
    for key, mode in bridges.items():
        prev, nxt = key, key + 1
        for i in (prev, nxt):
            _require(not clips[i - 1]["mute"], f"bridge {key} touches muted clip {i}")
            _require(_samples(clips[i - 1]) >= window, f"clip {i} too short for bridge {key}")
        if mode == "J":
            host_tail[prev] = key
            sources.setdefault(nxt, []).append(key)
            beds[key] = (nxt, 0, _samples(clips[prev - 1]) - window, "in")
        else:
            host_head[nxt] = key
            sources.setdefault(prev, []).append(key)
            beds[key] = (prev, _samples(clips[prev - 1]) - window, 0, "out")
    for i in set(host_head) & set(host_tail):
        _require(_samples(clips[i - 1]) >= 2 * window,
                 f"clip {i} too short for two bridge windows")
    return host_head, host_tail, sources, beds


def audio_filter(clips, bridges):
    """生成 filter_complex：各段精确计样，边界处用短叠化让环境声先入或延后。"""
    _index(clips)
    count = len(clips)
    planned = _bridges(bridges, count)
    host_head, host_tail, sources, beds = _plan(clips, planned)
    window = BRIDGE_SAMPLES
    parts = []

    labels = {}
    for i, clip in enumerate(clips, 1):
        if clip["mute"]:
            parts.append(f"anullsrc=r={SAMPLE_RATE}:cl=stereo,"
                         f"atrim=end_sample={_samples(clip)},asetpts=PTS-STARTPTS[s{i}]")
            continue
        parts.append(f"[{i}:a]aformat=sample_rates={SAMPLE_RATE}:channel_layouts=stereo,"
                     f"apad,atrim=end_sample={_samples(clip)},asetpts=PTS-STARTPTS[b{i}]")
        taken = sources.get(i, [])
        if taken:
            copies = [f"b{i}c{j}" for j in range(1 + len(taken))]
            parts.append(f"[b{i}]asplit={len(copies)}" + "".join(f"[{c}]" for c in copies))
            labels[i] = (copies[0], dict(zip(taken, copies[1:])))
        else:
            labels[i] = (f"b{i}", {})

    for key, (src, start, delay, fade) in beds.items():
        parts.append(f"[{labels[src][1][key]}]atrim=start_sample={start}:end_sample={start + window},"
                     f"asetpts=PTS-STARTPTS,aloop=loop=-1:size={window},atrim=end_sample={window},"
                     f"afade=t={fade}:start_sample=0:nb_samples={window}[d{key}]")
        parts.append(f"[d{key}]adelay=delays={delay}S:all=1[e{key}]")

    for i, clip in enumerate(clips, 1):
        if clip["mute"]:
            continue
        total = _samples(clip)
        current = labels[i][0]
        fades = []
        if i in host_head:
            fades.append(f"afade=t=in:start_sample=0:nb_samples={window}")
        if i in host_tail:
            fades.append(f"afade=t=out:start_sample={total - window}:nb_samples={window}")
        if fades:
            parts.append(f"[{current}]{','.join(fades)}[f{i}]")
            current = f"f{i}"
        hosted = [k for k in (host_head.get(i), host_tail.get(i)) if k]
        for k in hosted:
            out = f"s{i}" if k == hosted[-1] else f"m{i}_{k}"
            parts.append(f"[{current}][e{k}]amix=inputs=2:normalize=0:duration=first[{out}]")
            current = out
        if current != f"s{i}":
            parts.append(f"[{current}]anull[s{i}]")

    parts.append("".join(f"[s{i}]" for i in range(1, count + 1))
                 + f"concat=n={count}:v=0:a=1[mix]")
    return ";".join(parts)
