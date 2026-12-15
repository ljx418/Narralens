# NL-011 隔离运行合同修订候选

[首轮停止](V2_NL011_A2_STOP.md) 后禁止续跑。根因是命令使用者没有对照实际生产者，且准备、清理与监控各自推断路径。整体检查生成、读回、负例、清理再开新窗口。本文不授权执行。

以 [R2](V2_NL011_MAIN_FREEZE_R2.json) 和 [分段对照](V2_NL011_R2_GATE_MAPPING.md) 为底，继承 [C-1](V2_NL011_C1_VENDOR.md) 和 [A-2](V2_NL011_A2_MAPPING.md) 的 C-4、N-06 副本、资源和停止要求，不继承旧授权或目录。以下命令逐条替换 R7 第 510、544 行。前者遵循 prepare 第 577 行与 driver 第 629 行的 source_pin，后者与 C-3 共享 BASE。禁止回退到默认目录。

```bash
run_step C-6b "$CHECKOUT" "$PYTHON_BIN" -I -B -c 'import hashlib,json,sys; s=json.load(open(sys.argv[1],encoding="utf-8")); p=s["source_pin"]["manifest_path"]; h=hashlib.sha256(open(p,"rb").read()).hexdigest(); assert h==s["source_pin"]["manifest_sha256"]' "$PREP/acceptance-inputs.json"
run_step X-2 "$CHECKOUT" "$ENV_BIN" -i PATH="$ACTION_PATH" HOME="$SAFE_HOME" TMPDIR="$SAFE_TMP" LC_ALL=C.UTF-8 TZ=UTC NL011_BASE_ROOT="$CAND" NL011_VENDOR_ROOT="$VENDOR_ROOT" NL011_PREP_ROOT="$PREP" NL011_KEEP_PREP=1 "$NODE_BIN" --import tsx "$Q/nl011-v2-materialize-host-prepare.ts" cleanup
```

每步同时核对退出和内容。manifest 必须是本轮 PREP 下的真实清单。X-2 必须核对 cleanup.json 的 prep_root、三项 original_roots、original_roots_unchanged 严格为 true 及前后清单同字节。预检反例覆盖字段缺失、篡改、默认旧根、错误退出和保护停机。原始窗口保持至 ENV-CLOSE，同一终端同一父 shell 与启动 ticks，声明记录 Host 命令行与候选根，结合实际 PID、工作目录和端口验证退出。新 EVID 与 ISO 独占，按声明原路径，无额外子层。监控启动前固定 ISO，禁止扫描 /tmp；保护触发、异常或三联缺失均终止，禁止自动恢复或覆盖。

重新独审增量和启动器，MAIN 据新预算只签 A-1。A-1 证据核对后才可签 A-2。N-GATE 后仍需实根重冻和独审。其他门保持不变。

## MAIN 预检反例与判定

在失败样本上只读运行 C-6b 内层检查，原始 sheet 通过，删除 source_pin 或改变摘要均拒绝。同字节清单换路径会通过单独的摘要检查。因此在 C-3 输出后，先要求 manifest_path 和 closure_manifest_path 分别精确绑定 PREP/execution-manifest.txt 和 PREP/execution-closure.txt，文件实际路径相同且为常规文件。N-05 只在准备副本内核对真实路径，跨目录仅比较内容摘要。SRC-01、02 集合来自 SOURCE_LOCK_ROOT_CONTRACT_R2.json 的 roots，映射到激活合同 expected_sets 的 56 和 66。

临时样本用真实 cleanup 入口，X-2 显式绑定与 C-3 相同的候选根和 vendor。正常、错根、文件变化三组的进程退出均为 0，布尔回执依次 true、false、false。错根或内容变化必须判失败。所有样本均未使用生产 Host 或渲染器，不构成真实执行结论。

## 运行绑定

MAIN 使用下列本地一次性启动文件，目录 /tmp/nl-v2-1545。按清单复算 SHA 后运行，不在旧窗口重试。authnext 和 verifynext 在主控使用，a1next、runbound、closenext 均在同一 Orca Bash 中以 /usr/bin/python3 -B 运行。A-2 唯一入口是 runbound.py，顺序传入实施脚本、A-1 授权、A-1 回执、A-2 授权的 SHA。它收紧 a2next 的路径判断，限定进程清理仅及本次子进程，运行中观察资源，并对照 T-03、T-22。独立临时样本验证原清单、临时正常清单、两种同字节错误路径、两种软链接合计 6/6。关闭仅在另行授权后执行，X-5 另行汇总。

```text
9ed2c9eeb6dca731c765a6cb06c2a077d6bb5fb4c6107dcb6d01c8dc45648ca0  a1next.py
5cba5bfbd07c671b99a0d35c7e85c809464091a22db8b9944038f0d997edb0d5  authnext.py
628c712289ec7d70e9f18dbe47867959f7c4953862003cb5e4e7b90186121549  verifynext.py
a1229d9f9da59655f61c7b3b367eedc271445b01e76c13905afe31fa1a5961d3  a2next.py
0564137ddc8d3dcec2fd95cabddcdc3917de0c80bb5391bd3cbd2efd677472c0  runbound.py
3f67aa377c73fcd59e9466c49ff8c022373c6cebed3f18283d30b6c104cda774  closenext.py
66cf3099688a4a80aab080bab22747d2e18152b404ae82bd4ebfd6f16e7e59d7  guard-test.py
87b95565643a48453da076e10f86794e9f0bef71687a03c2936f69acb7cf4ab4  delta-test.py
```
