# NL-004A/B/C 候选核对包

入口：review.html

Windows：C:\workSpace\videoWorkLine\Narralens\docs\execution\nl-004-candidates\review.html

本轮出门：CANDIDATE_DIRECTIONS_READY_FOR_HUMAN_REVIEW。这是候选准备完成，不是NL-004A/B/C全功能或整个NL-004通过。NL-004D尚未开始。

## 使用步骤

1. 在Windows打开review.html，先读三版文案；记录哪句自然、哪句仍像报告，以及事实边界是否被改变。
2. 看三张实际静态合成与关键帧。可手动开一个源演示；它无配音、不自动播，关闭释放媒体。浏览器实际布局/播放未验，如打不开仍可直接看previews/*.jpg。
3. 选声音演绎方向；这里没有新声音。若希望先比较三种真实短样，选择“选稿后比较三版”。
4. 最后一节导出JSON并返回主对话。导出只是意见，不赋予正式采用权，不运行模型。若浏览器下载不工作，直接回复选项和修改意见即可。

## 当前产物

三份同事实边界文案325/372/364字；三份显式旧Script投影；三份SceneSpec和SVG/HTML源、12张静态合成、Excalidraw可编辑文件（实际导入未验）；三份VoiceDirection及NOT_SUBMITTED真实API请求；三份schema、语义校验器、38反例测试、13 DOM测试；能力快照/来源/资源记录与独立只读复核。

UNIDO PDF真实归档，PWT从冻结工作簿独立ZIP/XML重算。来源文件hash、估计属性、年份与不同分母不省略。新事实数据未由Comfy生成。

## 未做与准入

没有新音频、Comfy推理或正式OpenFilm写入；没有新增生产Renderer/时间线/Job库。声音C3须先选稿，再健康/队列/资源准入；B5原生Compiler薄适配及C4/C5音轨/字幕/揭示尚未实施。浏览器预检Windows可用约6.38GiB<8GiB，exit3；本轮未启动浏览器、无其清理残留。静态图与HappyDOM不能替代原生或浏览器验收。

原片、NL-004.0及19个受保护实现/Skill来源保持原字节。现有AGENTS与project-plan只同步最新入口及NL-004C/NL-005职责映射，前态存evidence。没有Git提交或push，未声称干净树。

## 复验（轻量，无模型）

从本目录执行：

```
python3 scripts/validate_candidates.py
python3 scripts/test_candidates.py
node scripts/check_review.mjs
python3 scripts/check_links.py
python3 verify-evidence.py
```

这些命令验证候选而非全产品全量门。语义/页面检查会更新各自结果，正式封存后以verify-evidence.py只读核验为准；不要无故重新生成覆盖封存产物。
