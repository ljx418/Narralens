# 单树迁移的 C-1 参数

MAIN 只修订 R7 第 500 行 C-1 的干净环境白名单。原命令在 env -i 后丢失 ENV-08，nl011-v2-candidate-build.mjs 第 41、42、86、139 行会采用已退役目录。A-2 若获准，必须先核实 CHECKOUT 是唯一主树、vendor/openfilm 的实检 HEAD 与该树 gitlink 相符、VENDOR_ROOT 等于该目录的规范路径，随后使用

```bash
run_step C-1 "$CHECKOUT" "$ENV_BIN" -i PATH="$ACTION_PATH" HOME="$SAFE_HOME" TMPDIR="$SAFE_TMP" LC_ALL=C.UTF-8 TZ=UTC NL011_VENDOR_PARENT="$CHECKOUT" "$NODE_BIN" "$Q/nl011-v2-candidate-build.mjs" --root "$CAND" --port "$CAND_PORT"
```

构建回执 vendor_root 必须与核定 VENDOR_ROOT 相同，否则停止。C-3 继续显式传 NL011_VENDOR_ROOT。禁止创建旧目录、链接或修改冻结源码。保留原有端口、子进程退出及 C-2 全部要求。此修订不授权任何运行。
