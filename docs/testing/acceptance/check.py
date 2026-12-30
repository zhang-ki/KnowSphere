"""Validate the Markdown catalog and manage a local, evidence-backed run sheet."""

import argparse
import csv
import re
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
RUNS = ROOT / "var" / "acceptance"
HEAD = ["编号", "级别", "方式", "场景", "操作与输入", "通过标准", "需求", "接口"]
COLUMNS = HEAD + ["分支", "状态", "实测或受阻原因", "证据文件", "问题单"]
STATES = ("TODO", "BLOCKED", "FAIL", "PASS")
VARIANTS = {
    "ST-11": ["OWNER", "ADMIN", "EDITOR", "CONTRIBUTOR", "VIEWER", "非成员"],
    "ST-15": [
        "PDF",
        "DOCX",
        "MD",
        "TXT",
        "HTML",
        "PY",
        "ZIP",
        "无有效文本 ZIP",
        "类型与签名",
        "空文件与路径",
        "体积上限",
        "存储失败补偿",
    ],
    "ST-19": ["分支", "标签", "固定提交", "受限仓库"],
    "ST-29": [
        f"{mode}/{kind}"
        for mode in ("问答", "调查")
        for kind in ("空库", "直接冲突", "同值", "条件不同", "缺一侧证据")
    ],
    "ST-48": ["学习指南", "专题简报", "常见问题", "冲突与差异核查"],
    "RG-01": ["第1次", "第2次", "第3次"],
    "RG-06": [
        f"{lib}/{entry}"
        for lib in ("P1", "P2", "P")
        for entry in ("直接按页", "先点目录")
    ],
    "RG-07": [
        f"{pages}页/{entry}" for pages in (3, 65) for entry in ("详情", "Studio")
    ],
    "RG-20": [
        f"{scope}/第{i}次"
        for scope in ("C", "C+G", "C+G含待索引", "C+P")
        for i in range(1, 4)
    ],
    "RG-25": ["刷新", "跨会话返回", "服务组重启", "独立引擎重启并重新登录"],
    "RG-30": ["430px", "558px", "1280px"],
}


def require(ok, why):
    if not ok:
        raise ValueError(why)


def ids(prefix, count):
    return {f"{prefix}-{i:02}" for i in range(1, count + 1)}


def same(want, got, label):
    require(
        want == got, f"{label} 缺失 {sorted(want - got)}，多出 {sorted(got - want)}"
    )


def baseline():
    docs = ROOT / "docs"
    prd = (docs / "01-产品需求文档.md").read_text(encoding="utf-8-sig")
    plan = (HERE.parent / "FULL_SYSTEM_TEST_PLAN_2026-12.md").read_text(
        encoding="utf-8-sig"
    )
    spec = (ROOT / "contracts/platform/openapi-v1.yaml").read_text(encoding="utf-8-sig")
    fr = set(re.findall(r"(?m)^- (FR-\d+)", prd))
    st = set(re.findall(r"(?m)^\| \*\*(ST-\d+)\*\*", plan))
    intent = set()
    for first, last in re.findall(r"(?m)^\| `INT-(\d+)` ～ `INT-(\d+)`", plan):
        intent.update(f"INT-{i:02}" for i in range(int(first), int(last) + 1))
    intent.update(re.findall(r"(?m)^\| `(INT-\d+)` \|", plan))
    # This project's path methods and operationId use block-style YAML.
    paths = spec.split("\npaths:\n", 1)[-1].split("\ncomponents:", 1)[0]
    methods = re.findall(
        r"(?m)^    (?:get|post|patch|put|delete|head|options|trace):", paths
    )
    ops = re.findall(r"(?m)^      operationId: ([\w.-]+) *$", paths)
    require(
        len(methods) == len(ops) == len(set(ops)) >= 53,
        "OpenAPI 方法与唯一 operationId 数量异常",
    )
    for name, n, actual in (("FR", 22, fr), ("ST", 56, st), ("INT", 25, intent)):
        require(ids(name, n) <= actual, f"请检查来源格式或基线变更 {name}")
    return fr, st, intent, set(ops)


def catalog():
    fr, st, intent, ops = baseline()
    rows = {}
    for n, line in enumerate(
        (HERE / "CASES.md").read_text(encoding="utf-8-sig").splitlines(), 1
    ):
        if not line.startswith("|") or line.startswith("|---"):
            continue
        cells = [v.strip() for v in line.strip("|").split("|")]
        if cells == HEAD:
            continue
        require(len(cells) == len(HEAD) and all(cells), f"CASES.md 第 {n} 行字段不完整")
        key, priority, mode = cells[:3]
        require(key not in rows, f"用例重复 {key}")
        require(priority in {"P0", "P1", "P2"}, f"优先级异常 {key}")
        require(
            set(mode.split("+")) <= {"UI", "API", "自动", "隔离", "评测"},
            f"方式异常 {key}",
        )
        rows[key] = cells
    groups = {"ST": st, "INT": intent, "RG": ids("RG", 38), "QA": ids("QA", 11)}
    same(set.union(*groups.values()), set(rows), "用例")
    for i, (name, expected) in enumerate([("FR", fr), ("OpenAPI", ops)], 6):
        mapped = {v for row in rows.values() for v in row[i].split() if v != "-"}
        same(expected, mapped, name)
    print(
        "设计映射",
        "  ".join(
            f"{name} {len(s)}/{len(s)}"
            for name, s in {**groups, "FR": fr, "OpenAPI": ops}.items()
        ),
    )
    return {
        (k, v): row + [v] for k, row in rows.items() for v in VARIANTS.get(k, ["全部"])
    }


def initialize(folder, plan):
    from samples import generate

    folder.mkdir(parents=True, exist_ok=False)
    (folder / "evidence").mkdir()
    generate(folder / "samples")
    with (folder / "results.csv").open("x", newline="", encoding="utf-8-sig") as f:
        writer = csv.writer(f)
        writer.writerow(COLUMNS)
        writer.writerows(r + ["TODO", "", "", ""] for r in plan.values())
    print(f"已创建 {folder}，所有分支均未执行。")


def report(folder, plan):
    states = {}
    with (folder / "results.csv").open(newline="", encoding="utf-8-sig") as f:
        reader = csv.reader(f)
        require(next(reader, []) == COLUMNS, "CSV 表头已改变")
        for n, row in enumerate(reader, 2):
            require(len(row) == len(COLUMNS), f"CSV 第 {n} 行列数错误")
            key = row[0], row[8]
            require(
                key not in states and row[:9] == plan.get(key),
                f"重复、未知或定义变化 {key}",
            )
            status, detail, path, issue = (v.strip() for v in row[9:])
            require(status in STATES, f"状态错误 {key}")
            require(status == "TODO" or detail, f"缺实测结果或受阻原因 {key}")
            if status in {"PASS", "FAIL"}:
                root = (folder / "evidence").resolve()
                target = (root / path).resolve()
                require(
                    target.is_relative_to(root)
                    and target.is_file()
                    and target.stat().st_size,
                    f"需提供 evidence 下非空证据文件 {key}",
                )
            require(status != "FAIL" or issue, f"缺问题编号 {key}")
            states[key] = status
    same(set(plan), set(states), "执行分支")
    by_case = {}
    for (case, variant), status in states.items():
        by_case.setdefault(case, []).append(status)
        if status in {"FAIL", "BLOCKED"}:
            print(status, case, variant)
    complete = {c for c, values in by_case.items() if set(values) <= {"PASS", "FAIL"}}
    passed = {c for c, values in by_case.items() if set(values) == {"PASS"}}
    counts = Counter(states.values())
    print("分支", "  ".join(f"{s} {counts[s]}" for s in STATES))
    for label in ["全部", "P0", "P1", "P2", "ST", "INT", "RG", "QA"]:
        subset = {
            c for (c, _), r in plan.items() if label in ("全部", r[1], c.split("-")[0])
        }
        total = len(subset)
        done, ok = len(subset & complete), len(subset & passed)
        print(
            f"{label}  完整执行 {done}/{total} ({done / total:.1%})  全分支通过 {ok}/{total} ({ok / total:.1%})"
        )
    for i, label in ((6, "FR"), (7, "OpenAPI")):
        mapped = {}
        for (case, _), row in plan.items():
            for item in row[i].split():
                if item != "-":
                    mapped.setdefault(item, set()).add(case)
        print(
            label,
            "全部关联用例通过",
            sum(v <= passed for v in mapped.values()),
            "/",
            len(mapped),
        )
    return len(passed) == len(by_case)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--init", metavar="RUN")
    mode.add_argument("--report", metavar="RUN")
    parser.add_argument(
        "--strict", action="store_true", help="非全通过时返回 2，仅配合 --report"
    )
    args = parser.parse_args()
    if args.strict and not args.report:
        parser.error("--strict 需要 --report")
    plan = catalog()
    print(len({c for c, _ in plan}), "条用例，", len(plan), "个执行分支")
    run = args.init or args.report
    if run is not None:
        require(
            re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}", run),
            "运行名请使用字母、数字、短横或下划线",
        )
        if args.init:
            initialize(RUNS / run, plan)
        elif not report(RUNS / run, plan) and args.strict:
            return 2
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (ValueError, OSError, csv.Error) as exc:
        raise SystemExit(f"校验失败：{exc}") from exc
