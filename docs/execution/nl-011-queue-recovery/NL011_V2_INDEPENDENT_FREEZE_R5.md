# NL-011 v2 candidate g：MAIN 独立冻结记录

日期：2026-12-10  
签署角色：Codex MAIN（非 candidate g 实施者，也未参与 candidate g 复核）  
范围：只冻结 candidate `nl011-v2-candidate-bbe753e86db99cfc`，供一次隔离的 NL-011 v2 Host 竞争验收；不是 NL-011 阶段 PASS、产品验收或用户签署。

## 独立复核依据

- candidate g 独立窄复核：`docs/execution/nl-014-consolidated-acceptance/NL011_V2_CANDIDATE_G_CLOSURE_REVIEW.md`，SHA-256 `94e57b7144fcb15439f7d34ef29db172328aba1b7fa21c5f869b7b16e2742a9c`，结论 B0/M0/m1。
- 独立复核限定候选身份为 g，确认 candidate 与 prep ledger 主文件摘要相同、manifest/closure pins 匹配、两个依赖树已物化且无出界链接、runner/loader pins 匹配、5 项 closure mutations 和 34 项 guard mutations 均按预期恢复；唯一 MINOR 是 Node 只钉版本/路径、未钉二进制摘要。该边界接受为本次隔离执行的有界风险，不被表述为已解决。
- MAIN 另外核对了审查报告 SHA、candidate/prep SQLite SHA、未签名 capture SHA、prep 输入表 SHA、manifest/closure SHA，以及 candidate f 的归档 capture SHA。候选 f 的失败执行不重试。

## 冻结对象

| 对象 | SHA-256 / 值 |
|---|---|
| candidate id | `nl011-v2-candidate-bbe753e86db99cfc` |
| candidate root | `/tmp/nl011-v2cand.2026-12-10g` |
| prep root | `/tmp/nl011-v2prep.2026-12-10g` |
| candidate SQLite | `64264d91360482be576e7cf8d0a4bb3f9b2c2f9ee012a5e308cf6003d6dd5e28` |
| prepared SQLite | `64264d91360482be576e7cf8d0a4bb3f9b2c2f9ee012a5e308cf6003d6dd5e28` |
| unsigned capture | `8f9f7c9a0910c28fd6966ea708d45a15668ceabb3f2f49c2ed018c736fef6ff0` |
| unsigned input sheet | `f2191879e68765988bfe1cc5432520a589fdd5e26a5bfd10931bcf6edf490db7` |
| source manifest | `00027405a889619104fe827dbffca0a487b9261f803ef93d57db07b004942cbd` |
| execution closure | `5c382a33f4ae0f7cff1b4e3bd3dc1ad17d3d3fc591126c614fb5136d2de1f649` |
| acceptance inputs after MAIN freeze | `b8423b45d9eecc8665837e2a0e590a8e12b8ce787452cfd8555ead2c614f2dc6` |
| frozen capture mirror | `889b1b4fa65b4319bbf855e27d6fe153506eda45ee6641f537372a05e84d0980` |
| post-freeze PLAN | exit 0; log SHA-256 `d4ca02bb64f2c9f2fd2c5f6f9b51f376208d6c69910d6c0a7cf5a6a93ba6bf6f` |

The attestation in `acceptance-inputs.json` and the mirrored capture binds `frozen_by` to the full independent review SHA above. The original unsigned capture and input sheet remain archived under `round4-evidence/`. The prior f frozen capture and its failed EXECUTE log remain unchanged.

## MAIN decision and authorized boundary

MAIN independently signs/f freezes only the exact candidate g bytes shown above. The frozen PLAN re-reads the same 4,622-entry execution closure and 454-entry source manifest, and all preflight checks, including the independent source pin, are green. The only authorized next action is one bounded `NL011_ACCEPTANCE_EXECUTE=1` against prep g. The driver itself enforces its deadline and cleanup boundary. No browser, media renderer, provider, GPU task, production root or user-facing interface is included.

This record is a candidate freeze and limited execution authorization only. It does not certify that the Host starts, that producer contention succeeds, that cleanup is proven, or that NL-011 passes. If EXECUTE fails, preserve the evidence and do not retry candidate g.
