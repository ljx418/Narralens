# 只读独审 · V2_ROUTE_REEXPORT.json（nl-008-workflow-reuse）

SHA-256 9c8dbda246bd34ff0b564879b8db9fca407cbeb336f29458b7ea0b9b0c6e82d5 复算相符。

## 四份列明文件哈希复算（全部相符）
- tests/agent-driven/integration/v2-route-reexport.test.ts c298d1d6…33a9 相符
- V2_ROUTE_REEXPORT.txt 34018107…6a43 相符
- V2_ROUTE_RESOURCES.jsonl 3f9e059c…41c9 相符
- V2_ROUTE_FRAMES.png cfb952db…954d 相符

## 护栏与日志
- V2_ROUTE_RESOURCES.jsonl 76 行：preflight blocked 空、started pid 1001477（与日志 node:1001477 一致）、cleanup remaining_owned 空、finished exit_code 0、resource_stop 空、sampled_peak_rss_bytes 1332494336（采样峰值 1331040256）、缓存最大 75702772，与 JSON 的 resources 与 max_sample_cache_bytes 逐字相符；仅一轮完整运行，无 cancelled/stop 事件。
- V2_ROUTE_REEXPORT.txt：1 test passed，660354 ms，总时长 674.49 s，与 JSON 的 result/guard 口径一致。
- base fc9d042 等于当前 HEAD；四个文件均未入 git（git ls-files 报 unknown），属工作树证据。

## 测试覆盖（tests/agent-driven/integration/v2-route-reexport.test.ts）
- 路由：v1 保存并发布、v2 派生（version 2、parent_version 1、definition_sha256 不同）再发布；重建 Host 后 v1/v2 均可读且 published=true，list 只返回 v2。
- 冷重开读回：同进程新建 NarralensHost（同一 dbPath），首份交付 delivery_id 与 media sha256 逐字节一致，结尾再次读回首份交付仍为 ready/qc passed。
- 同快照重导出：run2 下新建 Job（job_id 与第二份不同）、snapshot_id 等于第二份快照、交付 key 与 media sha256 与第二份一致（新 Job 与新渲染绑定证明，不是新 delivery id）。
- 素材：视频 recording_origin null、音频 synthetic，60 秒 320×180 合成色片与正弦音。
- 像素与帧图不由测试产生，JSON 中 881/0 与 box 来自测试外的 ffmpeg 分析，JSON 未给出该分析脚本的路径或哈希。

## 反例与限缩
1. 进程身份只是库内记账：created_render_settlement_process 的 job_id/lease_attempt/pid/start_ticks/lease_owner，无 pgid/sid/cmdline、无 /proc 或 pidfd 核验；每个任务出现三条同 lease_owner 绑定，JSON 未说明哪条是渲染器、另两条是谁。因此不能声明“专属渲染进程身份已核实”。
2. “全片重渲染、非局部帧渲染”未被证明：重导出与已发布包字节完全相同，与“只重渲变更段、复用其余帧缓存”的实现同样相容；无帧数、无逐帧重编码、无渲染时长的对照证据。
3. 改色结论只能限缩到采样帧：仅第 540、1350 帧，阈值 32，540 帧改动 881 像素、单框 [164,70,245,83]，1350 帧 0 改动；帧图 V2_ROUTE_FRAMES.png 也只有“生产指数”一根柱由青转琥珀，右侧两帧目视一致；测得 bar_rgb (105,214,166)/(239,196,115) 与申报填色 #6cd9ad/#f4c778 有偏差（4:2:0 与舍入），应标注为编码后测值。首镜字幕换行仍待处理。
4. 范围：隔离环境、合成素材、走 API 非用户界面，无人验、无真片、无 Windows 入口，不满足 NL-008 集中人验与入口要求。
5. 耐久性：四份文件与 JSON 未入库，只保留末轮护栏，前两轮（有缺陷）的证据未随件；JSON 自述“最终轮独立完整运行”，但本次未在文档中登记。
6. 重开属同进程重建 Host 并读回，不是独立服务进程的冷启动读回。

## 结论
可接受为隔离工程事实包：路由版本与发布、路由复用、同进程冷重开读回、同快照重导出（字节一致、确定性成立）、以及一处强调色变化的可视证据。不能接受为：渲染进程身份已核实、全片重渲染已证明、视觉改色已验证、用户入口或人验已通过。

## MAIN 补充 · ctx_75ce537413ba · msg_da2cbbc79974

以整片任务提交，未验证各帧缓存命中情况。两个任务分别有多条进程绑定，不把记录条数当作渲染次数。运行时曾单独观察到第三次 staging 下 .parts-1007889 的输出。该观察不能补全内核进程身份。两帧采样仅适用于指定时刻。以下为实际抽帧脚本，复查时需有按回执 SHA 匹配的两版媒体。将脚本同目录 live12 文本写为日志去掉 .log 的路径，媒体放在相应的 .capture 目录。仓库仅收录日志与对照图，隔离目录按测试约定清场。

```python
from pathlib import Path
import hashlib,json,subprocess as sp,numpy as np
b=Path(__file__).parent;q=Path((b/'live12').read_text().strip())
facts=json.loads(Path(str(q)+'.log').read_text().split('ROUTE_REEXPORT_FACTS ')[-1].splitlines()[0])
files={hashlib.sha256(f.read_bytes()).hexdigest():f for f in Path(str(q)+'.capture').glob('*.mp4')}
out={}
for k in ['first_artifact','second_artifact']:
 f=files[facts[k]['media_sha256']]
 def ff(*args):
  return sp.check_output(['ffmpeg','-nostdin','-v','error','-threads','1','-i',str(f),'-threads','1',*args,'-'])
 raw=ff('-vf','select=eq(n\\,540)+eq(n\\,1350)','-vsync','0','-pix_fmt','rgb24','-f','rawvideo')
 a=np.frombuffer(raw,dtype=np.uint8).reshape(2,180,320,3)
 out[k]=dict(audio_pcm_sha256=hashlib.sha256(ff('-f','s16le')).hexdigest(),bar_rgb=a[0,76,190].tolist(),samples=[hashlib.sha256(x).hexdigest() for x in a])
 if k=='first_artifact':first=a
 else:
  dif=np.abs(a.astype(int)-first).max(axis=-1)
  out['changed_pixels_over_32']=(dif>32).sum(axis=(1,2)).tolist()
  y,x=np.where(dif[0]>32)
  if len(y):out['box']=[int(x.min()),int(y.min()),int(x.max()),int(y.max())]
  from PIL import Image
  Image.fromarray(np.vstack((np.hstack(first),np.hstack(a)))).save(b/'compare12.png')
print(json.dumps(out))
```
