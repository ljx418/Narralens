# NL-011 隔离运行合同修订候选

[首轮停止](V2_NL011_A2_STOP.md) 后禁止续跑。根因是命令使用者没有对照实际生产者，且准备、清理与监控各自推断路径。整体检查生成、读回、负例、清理再开新窗口。本文不授权执行。

以 [R2](V2_NL011_MAIN_FREEZE_R2.json) 和 [分段对照](V2_NL011_R2_GATE_MAPPING.md) 为底，继承 [C-1](V2_NL011_C1_VENDOR.md) 和 [A-2](V2_NL011_A2_MAPPING.md) 的 C-4、N-06 副本、资源和停止要求，不继承旧授权或目录。以下命令逐条替换 R7 第 510、544 行。前者遵循 prepare 第 577 行与 driver 第 629 行的 source_pin，后者与 C-3 共享 BASE。禁止回退到默认目录。

```bash
run_step C-6b "$CHECKOUT" "$PYTHON_BIN" -I -B -c 'import hashlib,json,sys; s=json.load(open(sys.argv[1],encoding="utf-8")); p=s["source_pin"]["manifest_path"]; h=hashlib.sha256(open(p,"rb").read()).hexdigest(); assert h==s["source_pin"]["manifest_sha256"]' "$PREP/acceptance-inputs.json"
run_step X-2 "$CHECKOUT" "$ENV_BIN" -i PATH="$ACTION_PATH" HOME="$SAFE_HOME" TMPDIR="$SAFE_TMP" LC_ALL=C.UTF-8 TZ=UTC NL011_BASE_ROOT="$CAND" NL011_PREP_ROOT="$PREP" NL011_KEEP_PREP=1 "$NODE_BIN" --import tsx "$Q/nl011-v2-materialize-host-prepare.ts" cleanup
```

每步同时核对退出和内容。manifest 必须是本轮 PREP 下的真实清单。X-2 必须核对 cleanup.json 的 prep_root、三项 original_roots、original_roots_unchanged 严格为 true 及前后清单同字节。预检反例覆盖字段缺失、篡改、默认旧根、错误退出和保护停机。原始窗口保持至 ENV-CLOSE，同一终端同一父 shell 与启动 ticks，声明记录 Host 命令行与候选根，结合实际 PID、工作目录和端口验证退出。新 EVID 与 ISO 独占，按声明原路径，无额外子层。监控启动前固定 ISO，禁止扫描 /tmp；保护触发、异常或三联缺失均终止，禁止自动恢复或覆盖。

重新独审增量和启动器，MAIN 据新预算只签 A-1。A-1 证据核对后才可签 A-2。N-GATE 后仍需实根重冻和独审。其他门保持不变。
