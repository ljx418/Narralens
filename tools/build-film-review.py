"""Build a local review page for a verified NativeRenderer MP4 and its VTT."""
import argparse
import hashlib
import html
import json
import os
import re
from pathlib import Path
from urllib.parse import quote


def build(folder, media, output, mode, reference=None):
    delivery = json.loads((folder/'delivery.json').read_text(encoding='utf8'))
    summary = json.loads((folder/'shot-summary.json').read_text(encoding='utf8'))
    spec = delivery['manifest']['render_spec']
    with media.open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    if (delivery['artifact_ref']['sha256'] != digest or delivery['state'] != 'ready'
            or delivery['qc'] != 'passed' or summary['project_id'] != delivery['project_id']):
        raise ValueError('Delivery or media mismatch')
    fps = spec['fps_numerator']/spec['fps_denominator']
    if fps != summary['fps']['num']/summary['fps']['den']:
        raise ValueError('Frame rate mismatch')
    cues = (folder/'subtitles.vtt').read_text(encoding='utf-8-sig')
    if not cues.startswith('WEBVTT') or '-->' not in cues:
        raise ValueError('Missing VTT')
    def link(path):
        return quote(os.path.relpath(path,output.parent).replace(os.sep,'/'))
    def jump(frame,label):
        if not 0 <= frame < summary['frame_count']:
            raise ValueError('Invalid seek')
        return f'<button data-frame="{frame}">{html.escape(label)}</button>'
    frame = 0
    chapters = {}
    shots = []
    for item in summary['shots']:
        ident = item['shot_id']
        chapter = re.match(r'shot-c(\d+)-', ident)
        if chapter:
            chapters.setdefault(int(chapter[1]),frame)
        sec = int(frame/fps)
        shots.append(jump(frame,f'{sec//60:02}:{sec%60:02}  {ident}'))
        frame += item['duration_frames']
    if frame != summary['frame_count']:
        raise ValueError('Shot duration mismatch')
    if reference:
        from html.parser import HTMLParser
        class Index(HTMLParser):
            def handle_starttag(self, tag, attrs):
                if tag == 'button' and 'data-frame' in dict(attrs):
                    self.target = int(dict(attrs)['data-frame'])
            def handle_data(self, data):
                if getattr(self, 'target', None) is not None:
                    nav.append(jump(self.target, data))
                    self.target = None
        nav = []
        Index().feed(reference.read_text(encoding='utf8'))
    else:
        nav = [jump(pos,f'第 {number} 章') for number,pos in chapters.items()]
    burned = mode=='burned'
    content = f"""<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>叙镜 · 整片审阅</title>
<style>body{{max-width:1100px;margin:24px auto;padding:0 18px;background:#0f2029;color:#eff8f7;font:16px/1.6 system-ui}}
video{{width:100%;max-height:64vh;position:sticky;top:0;display:block;background:black}}
button,summary,a{{font:inherit;color:#8be5d6;cursor:pointer}}button{{padding:6px 12px;border:1px solid #43606c;border-radius:6px;background:#1c3440;margin:4px}}
button:hover,button:focus{{background:#285566}}small{{color:#b6cace}}h1{{font-size:22px}}</style>
<h1>叙镜　/　整片审阅　<small>{spec['width']} × {spec['height']} · {fps:g} fps · 仅本机核对</small></h1>
<video controls playsinline preload="metadata" src="{link(media)}"></video>
<p>{'字幕已烧录，播放器不叠加字幕。' if burned else '使用单独的中文字幕轨。'}
<a download href="{link(folder/'subtitles.vtt')}">下载 VTT</a>　<a href="{link(media)}">裸片对照</a>　
<a href="{link(folder/'delivery.json')}">交付记录</a></p>
<nav>{''.join(nav)}</nav><details><summary>全部镜头 · {len(shots)}</summary>{''.join(shots)}</details>
<small>快照 {html.escape(delivery['snapshot_id'])} · 媒体 {digest[:16]}</small>
<script>const player=document.querySelector('video');
"""
    if not burned:
        content += """const track=document.createElement('track');
track.kind='subtitles';track.srclang='zh';track.label='中文';track.default=true;
track.src=URL.createObjectURL(new Blob([""" + json.dumps(cues).replace('<',r'\u003c') + """],{type:'text/vtt'}));
player.append(track);track.track.mode='showing';
"""
    content += f"""document.querySelectorAll('[data-frame]').forEach(b=>b.onclick=()=>{{
const seek=()=>player.currentTime=Number(b.dataset.frame)/{fps};
if(player.readyState)seek();else player.addEventListener('loadedmetadata',seek,{{once:true}});
}});</script></html>"""
    output.write_text(content, encoding='utf8')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('media', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--subtitles',choices=['burned','external'],required=True)
    parser.add_argument('--index', type=Path, help='Optional trusted frame index for this same cut')
    args=parser.parse_args()
    if args.output.suffix.lower()!='.html' or args.output.exists():
        parser.error('Choose a new .html file')
    build(args.media.parent,args.media,args.output,args.subtitles,args.index)
