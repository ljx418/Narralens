# NL-014 集中验收入口 · Windows 路径预检

2026-12-10 从 Windows PowerShell 用 `Get-Item -LiteralPath` 和 `Get-FileHash -Algorithm SHA256` 读回以下六项，进程退出 0。此快照覆盖当前工作机的文件可访问性和字节身份。干净 Windows 的首次启动、真实工作台操作和集中人验仍待执行。

统一根目录为 `C:\workspace\videoworkline`。

| 根目录下的文件 | 字节 | SHA-256 |
|---|---:|---|
| `Narralens-agents\main-integration\Narralens-Personal-V1.cmd` | 114 | `fec727e17409f2a27e0113f682ddd28d8a2c0013f400e6a46ee714ad9fc3ea9f` |
| `Narralens-agents\main-integration\tools\windows\Start-Personal-V1.ps1` | 3180 | `7972304fef5d50dbe1bc3cbaf9795730cfa2bbb30c894f7c55cb0fd2e917fa1d` |
| `Narralens-agents\main-integration\tools\launch-personal-v1.sh` | 7911 | `db3693ef0238216a441e0b9bf7b90c896118e468f4838ab089f1394a2fb176a9` |
| `Narralens\docs\execution\nl-007-personal-v1\acceptance\Start-NL007-Workbench.cmd` | 155 | `0bbda630bdbc3ba49af65876b769698872fe9fd48982319c120c718e9dfa6eaa` |
| `Narralens\docs\execution\nl-012-long-film-performance\evidence\c02_p05_r3_slot_render\REVIEW.html` | 2076 | `abb3b3afeaf01aad1b18673d884c600a150009dfc8b2cbf5b3770146d559a115` |
| `Narralens\docs\execution\nl-012-long-film-performance\evidence\c02_p05_r3_slot_render\render\c02-p05-slot.mp4` | 12236155 | `3d5f1dab5a24ae561fbba5797073a32ac234c7430c6ada79e2d871b15ca56191` |

- **AD-E01、AD-E09。** 已核实 Windows 工作台的历史转发脚本与当前工作树入口均存在。入口解析 WSL 路径后先执行 `launch-personal-v1.sh start`，随后才判断 `-CheckOnly`。因此本次仅用文件级预检确认路径，未来干净启动用例需记录实际 Host 就绪及工作台操作。
- **AD-E16。** 32.43 秒候选的 MP4 摘要与已复核交付一致。审片页可定位旧全片的同一段。它为跨版本局部对照提供一处工件。完整长片的实际局部修改、重开、恢复、双导出及 100+ 镜头性能要求仍按原动作分别取证。 [片段对照说明](../nl-012-long-film-performance/evidence/c02_p05_r3_slot_render/COMPARISON_NOTE.md) · [原体验动作](UX_CRITERIA_CROSSWALK.md#ad-e16)
- **79 秒历史交付。** Windows PowerShell 对原导出与浏览器取回副本各计算一次 SHA-256，两份均为 `e25fc123cdb965cb135028101a24856c020b7ba12c7d80ab132cd10a8956c354`，浏览器副本为 3,020,879 字节。集中准备页直接链接该副本。本次只读对账沿用原交付。 [浏览器保存件](../nl-010-services-delivery/live-chain/delivery-media/browser-delivery.mp4)
