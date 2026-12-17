"""六章总验准备 · 流式审计（只读）。校验包内 comparison.json digest 与成片摘要，单线程 ffmpeg
一遍扫描黑屏／画面冻结／静音，输出时码、阈值与疑点。疑点不自动判失败、不签收；
坏媒体与缺文件明确失败。不写任何文件、不提交。
用法: python3 -B stream_audit.py <Windows 包路径> [--expect-mp4 SHA] [--expect-digest HEX]
      python3 -B stream_audit.py --log-stdin   # 仅解析 stdin 中的 ffmpeg 日志
      python3 -B stream_audit.py --selftest    # 内存日志解析 + 缺文件自测，不碰媒体"""
import argparse
from pathlib import Path
import hashlib, json, re, subprocess, sys

FPS = 30
THRESH = {'黑屏': {'滤镜': 'blackdetect', 'd': 0.5, 'pix_th': 0.10},
          '画面冻结': {'滤镜': 'freezedetect', 'n': 0.003, 'd': 2.0},
          '静音': {'滤镜': 'silencedetect', 'noise': '-50dB', 'd': 1.0}}
KIND = {'black': '黑屏', 'freeze': '画面冻结', 'silence': '静音'}
SAMPLE = """[blackdetect @ 0x1] black_start:0 black_end:2.5 black_duration:2.5
[freezedetect @ 0x1] lavfi.freezedetect.freeze_start: 3.2
[freezedetect @ 0x1] lavfi.freezedetect.freeze_duration: 2.1
[freezedetect @ 0x1] lavfi.freezedetect.freeze_end: 5.3
[silencedetect @ 0x1] silence_start: 1.0
[silencedetect @ 0x1] silence_end: 2.5 | silence_duration: 1.5
"""
stamp = lambda f: '%02d:%02d:%02d' % (f // 1800, f // 30 % 60, f % 30)          # 分:秒:帧（30 fps）


def note(lst, key, val):
    if key == 'start':
        lst.append({'start': val})
    elif lst and 'start' in lst[-1]:          # 同一行的 end/duration 归入当前事件；孤立字段忽略
        lst[-1][key] = val


def parse_log(lines, events):
    for line in lines:
        m = re.search(r'black_start:([0-9.]+) black_end:([0-9.]+) black_duration:([0-9.]+)', line)
        if m:
            events['black'].append({'start': float(m[1]), 'end': float(m[2]), 'duration': float(m[3])})
            continue
        for key, val in re.findall(r'(?:freeze|silence)_(start|duration|end):\s*(-?[0-9.]+)', line):
            note(events['freeze' if 'freeze' in line else 'silence'], key, float(val))
    return events


def suspects(events):
    out = []
    for kind, rows in events.items():
        for r in rows:
            start, end, dur = r.get('start'), r.get('end'), r.get('duration')
            if end is None and dur is not None:
                end = round(start + dur, 3)
            rec = {'类型': KIND[kind], '开始秒': start, '开始帧': round(start * FPS), '开始时码': stamp(round(start * FPS))}
            if end is None:                      # 持续到 EOF 未给结束：保留未知，不报 0 秒
                rec.update({'结束秒': None, '时长秒': None, '结束帧': None, '结束时码': None, '未知结束': True})
            else:
                fs = round(end * FPS)
                rec.update({'结束秒': end, '时长秒': dur if dur is not None else round(end - start, 3),
                            '结束帧': fs, '结束时码': stamp(fs), '未知结束': False})
            out.append(rec)
    return out


def sha256(path):
    with path.open('rb') as fh:
        return hashlib.file_digest(fh, 'sha256').hexdigest()


def scan_cmd(mp4):
    b, f, s = THRESH['黑屏'], THRESH['画面冻结'], THRESH['静音']
    return ['ffmpeg', '-nostdin', '-hide_banner', '-nostats', '-xerror', '-threads', '1', '-filter_threads', '1',
            '-i', str(mp4), '-map', '0:v:0', '-map', '0:a:0',
            '-vf', 'blackdetect=d=%s:pix_th=%s,freezedetect=n=%s:d=%s' % (b['d'], b['pix_th'], f['n'], f['d']),
            '-af', 'silencedetect=noise=%s:d=%s' % (s['noise'], s['d']), '-f', 'null', '-']


def audit(pkg, expect_mp4=None, expect_digest=None):
    pkg, fails, info = Path(pkg), [], {}
    if not pkg.is_dir():
        fails.append('包目录不存在: %s' % pkg)
        return dict(状态='失败', 包=str(pkg), 失败=fails, 摘要校验=info, 阈值=THRESH, 扫描=None)
    comp, mp4, sums = pkg / 'comparison.json', pkg / '六章精修试排.mp4', pkg / 'SHA256SUMS'
    for name, p in (('comparison.json', comp), ('六章精修试排.mp4', mp4), ('SHA256SUMS', sums)):
        if not p.is_file():
            fails.append('缺文件: %s' % name)
    if fails:
        return dict(状态='失败', 包=str(pkg), 失败=fails, 摘要校验=info, 阈值=THRESH, 扫描=None)
    manifest = {}
    for line in sums.read_text(errors='replace').splitlines():
        parts = line.split()
        if len(parts) >= 2 and re.fullmatch(r'[0-9a-f]{64}', parts[0]):
            manifest[' '.join(parts[1:]).removeprefix('./')] = parts[0]
    digest = json.loads(comp.read_text()).get('digest')
    info['comparison_digest字段'] = digest
    if not isinstance(digest, str) or not digest:
        fails.append('comparison.json 缺少 digest 字段')
    prefix = re.search(r'Narralens-V3-([0-9a-f]{8})', pkg.name)
    info['目录前缀'] = prefix.group(1) if prefix else None
    if prefix and isinstance(digest, str) and not digest.startswith(prefix.group(1)):
        fails.append('comparison digest 与包目录前缀 %s 不符' % prefix.group(1))
    if expect_digest and digest != expect_digest:
        fails.append('comparison digest 与期望 %s 不符' % expect_digest)
    info['comparison.json实际哈希'] = sha256(comp)
    if manifest.get('comparison.json') != info['comparison.json实际哈希']:
        fails.append('comparison.json 实际哈希与 SHA256SUMS 不符')
    info['成片实际哈希'] = sha256(mp4)
    if '六章精修试排.mp4' not in manifest and not expect_mp4:
        fails.append('成片无可比对摘要来源（清单无该条目且未给 --expect-mp4）')
    if manifest.get('六章精修试排.mp4') and manifest['六章精修试排.mp4'] != info['成片实际哈希']:
        fails.append('成片实际哈希与 SHA256SUMS 不符')
    if expect_mp4 and info['成片实际哈希'] != expect_mp4:
        fails.append('成片实际哈希与期望 %s 不符' % expect_mp4)
    if fails:
        return dict(状态='失败', 包=str(pkg), 失败=fails, 摘要校验=info, 阈值=THRESH, 扫描=None)
    cmd = scan_cmd(mp4)
    events = {'black': [], 'freeze': [], 'silence': []}
    try:
        proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, errors='replace')
        parse_log(proc.stderr, events)
        code = proc.wait()
    except FileNotFoundError:
        fails.append('未找到 ffmpeg，无法扫描')
        return dict(状态='失败', 包=str(pkg), 失败=fails, 摘要校验=info, 阈值=THRESH, 扫描=None)
    if code != 0:
        fails.append('ffmpeg 退出码 %d：坏媒体或解码错误' % code)
    found = suspects(events)
    scan = {'命令': cmd, '退出码': code, '线程': 1,
            '疑点计数': {k: sum(1 for x in found if x['类型'] == k) for k in KIND.values()}, '疑点': found}
    return dict(状态='失败' if fails else '完成', 包=str(pkg), 失败=fails, 摘要校验=info, 阈值=dict(帧率=FPS, **THRESH),
                扫描=scan, 说明='疑点仅供人工复核：不自动判失败、不签收。')


def parser():
    p = argparse.ArgumentParser(description='六章总验准备 · 流式审计（只读）')
    p.add_argument('package', nargs='?', help='已完成 Windows 包路径')
    p.add_argument('--expect-mp4', help='成片期望 SHA-256')
    p.add_argument('--expect-digest', help='comparison.json digest 期望值')
    p.add_argument('--log-stdin', action='store_true', help='仅解析 stdin 中的 ffmpeg 日志')
    p.add_argument('--selftest', action='store_true', help='内存日志解析 + 缺文件自测，不碰媒体')
    return p


def selftest():
    blank = lambda: {'black': [], 'freeze': [], 'silence': []}
    got = suspects(parse_log(SAMPLE.splitlines(), blank()))
    assert [x['类型'] for x in got] == ['黑屏', '画面冻结', '静音']
    assert (got[0]['开始帧'], got[0]['结束帧'], got[0]['结束时码']) == (0, 75, '00:02:15')
    assert (got[1]['开始秒'], got[1]['时长秒'], got[1]['未知结束']) == (3.2, 2.1, False)
    assert (got[2]['开始秒'], got[2]['结束秒']) == (1.0, 2.5)
    eof = suspects(parse_log(['[freezedetect @ 0x1] lavfi.freezedetect.freeze_start: 8.0'], blank()))
    assert eof[0]['未知结束'] is True and eof[0]['结束秒'] is None and eof[0]['结束时码'] is None and eof[0]['时长秒'] is None
    cmd = scan_cmd(Path('/nonexistent/x.mp4'))
    assert cmd[:9] == ['ffmpeg', '-nostdin', '-hide_banner', '-nostats', '-xerror', '-threads', '1', '-filter_threads', '1']
    assert cmd[cmd.index('-map') + 1:cmd.index('-map') + 4] == ['0:v:0', '-map', '0:a:0']
    ns = parser().parse_args(['/tmp', '--expect-mp4', 'a' * 64, '--expect-digest', 'b' * 64])
    assert (ns.package, ns.expect_mp4, ns.expect_digest) == ('/tmp', 'a' * 64, 'b' * 64)
    a = audit('/nonexistent/stream-audit-package')
    b = audit(ns.package, ns.expect_mp4, ns.expect_digest)
    assert a['状态'] == '失败' and a['扫描'] is None and a['失败'][0].startswith('包目录不存在')
    assert b['状态'] == '失败' and b['扫描'] is None and len(b['失败']) == 3 and all(x.startswith('缺文件') for x in b['失败'])
    return {'自测': '通过',
            '内存日志解析': {'黑屏': 1, '画面冻结': 1, '静音': 1, '样例结束时码': got[0]['结束时码']},
            'EOF未结束': {'类型': eof[0]['类型'], '开始秒': eof[0]['开始秒'], '结束秒': eof[0]['结束秒'], '未知结束': True},
            '命令': {'前缀': cmd[:9], '映射': ['0:v:0', '0:a:0']},
            '参数': {'package': ns.package, 'expect_mp4长度': len(ns.expect_mp4), 'expect_digest长度': len(ns.expect_digest)},
            '缺文件': {'不存在目录': a['失败'], '空目录': b['失败']}, '未运行 ffmpeg': True}


ns = parser().parse_args()
if ns.selftest:
    print(json.dumps(selftest(), ensure_ascii=False, indent=1))
    sys.exit(0)
if ns.log_stdin:
    ev = parse_log(sys.stdin, {'black': [], 'freeze': [], 'silence': []})
    print(json.dumps({'阈值': dict(帧率=FPS, **THRESH), '疑点': suspects(ev)}, ensure_ascii=False, indent=1))
    sys.exit(0)
if not ns.package:
    parser().error('需要包路径，或使用 --log-stdin / --selftest')
result = audit(ns.package, ns.expect_mp4, ns.expect_digest)
print(json.dumps(result, ensure_ascii=False, indent=1))
sys.exit(1 if result['失败'] else 0)
