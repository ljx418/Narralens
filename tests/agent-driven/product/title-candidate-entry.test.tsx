// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TitleCandidateEntry } from "../../../src/app/observation/TitleCandidateEntry.js";
import {
  titleCandidateChoices,
  titleCandidatePrompt,
  TITLE_CANDIDATE_QUESTION_ID,
} from "../../../src/app/observation/title-candidates.js";
import type { Intake, Question, QuestionAnswer } from "../../../src/contracts/agent-driven-types.js";
import { BRIEF } from "./support/fixtures.js";

/**
 * The title area of the workbench.
 *
 * These are component cases over fixed facts: they prove what the entry shows, what it
 * sends for a candidate, an edited candidate and a title of the creator's own, what it
 * keeps quiet about, and that it never shows a success the Host did not give. They do
 * not prove that a Host stored anything - the Host side is in `title-question-host.test.ts`.
 */

const DIGEST = "a".repeat(64);
const INTAKE_ID = "intake-1";

/** The second brief version of the same intake: the same choice ids, another digest. */
const BRIEF2 = { ...BRIEF, topic: "海边的灯塔" };
const DIGEST2 = "b".repeat(64);

function titleQuestion(overrides: Partial<Question> = {}): Question {
  return {
    question_id: TITLE_CANDIDATE_QUESTION_ID,
    version: 1,
    intake_id: INTAKE_ID,
    intake_version: 1,
    input_digest: DIGEST,
    prompt: titleCandidatePrompt(BRIEF),
    kind: "choice",
    choices: titleCandidateChoices(BRIEF),
    skip_allowed: true,
    state: "open",
    ...overrides,
  };
}

function titleAnswer(overrides: Partial<QuestionAnswer> = {}): QuestionAnswer {
  return {
    answer_id: "answer-1",
    version: 1,
    intake_id: INTAKE_ID,
    intake_version: 1,
    question_id: TITLE_CANDIDATE_QUESTION_ID,
    question_version: 1,
    input_digest: DIGEST,
    action: "answer_choice",
    text: null,
    choice_id: "title-1",
    source: "trusted_ui",
    source_message_ref: null,
    authority: "content_only",
    state: "current",
    supersedes_answer_id: null,
    recorded_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function titleQuestion2(overrides: Partial<Question> = {}): Question {
  return {
    question_id: TITLE_CANDIDATE_QUESTION_ID,
    version: 1,
    intake_id: INTAKE_ID,
    intake_version: 2,
    input_digest: DIGEST2,
    prompt: titleCandidatePrompt(BRIEF2),
    kind: "choice",
    choices: titleCandidateChoices(BRIEF2),
    skip_allowed: true,
    state: "open",
    ...overrides,
  };
}

function intakeWith(overrides: Partial<Intake> = {}): Intake {
  return {
    intake_id: INTAKE_ID,
    version: 1,
    brief: BRIEF,
    brief_sha256: DIGEST,
    confirmed: false,
    next_actions: ["confirm_brief"],
    questions: [],
    current_answers: [],
    ...overrides,
  };
}

interface Call {
  url: string;
  init: RequestInit;
  body: Record<string, unknown>;
}

function stubFetch(ok = true, body: unknown = {}): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init, body: JSON.parse(String(init.body)) as Record<string, unknown> });
    return { ok, json: async () => body } as unknown as Response;
  });
  return calls;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("the title area of the workbench", () => {
  it("prepares the candidates from the brief and re-reads the intake", async () => {
    const calls = stubFetch(true, titleQuestion());
    const onChanged = vi.fn();
    render(<TitleCandidateEntry intake={intakeWith()} onChanged={onChanged} />);

    expect(screen.getByText(/标题待确认/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "准备标题候选" }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]!.url).toBe("/api/agent/v1/intakes/intake-1/questions");
    expect(calls[0]!.body.question_id).toBe(TITLE_CANDIDATE_QUESTION_ID);
    expect(calls[0]!.body.choices).toEqual(titleCandidateChoices(BRIEF));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it("sends the creator's own choice of a candidate", async () => {
    const calls = stubFetch(true, titleAnswer());
    const onChanged = vi.fn();
    render(
      <TitleCandidateEntry
        intake={intakeWith({ questions: [titleQuestion()] })}
        onChanged={onChanged}
      />,
    );

    const choice = titleCandidateChoices(BRIEF)[0]!;
    fireEvent.click(screen.getAllByRole("button", { name: /^用这一条/ })[0]!);

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]!.url).toBe("/api/agent/v1/intakes/intake-1/questions/title-candidates/ui-answers");
    expect(calls[0]!.body.action).toBe("answer_choice");
    expect(calls[0]!.body.choice_id).toBe(choice.choice_id);
    expect(calls[0]!.body.text).toBeNull();
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it("sends an edited candidate as the creator's own title", async () => {
    const calls = stubFetch(true, titleAnswer({ action: "answer_text", text: "改过的标题", choice_id: null }));
    render(<TitleCandidateEntry intake={intakeWith({ questions: [titleQuestion()] })} />);

    const input = screen.getByLabelText("标题候选 title-1") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "改过的标题" } });
    fireEvent.click(screen.getAllByRole("button", { name: /^用这一条/ })[0]!);

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]!.body.action).toBe("answer_text");
    expect(calls[0]!.body.text).toBe("改过的标题");
    expect(calls[0]!.body.choice_id).toBeNull();
  });

  it("sends a title the creator wrote", async () => {
    const calls = stubFetch(true, titleAnswer({ action: "answer_text", text: "我自己写的标题", choice_id: null }));
    render(<TitleCandidateEntry intake={intakeWith({ questions: [titleQuestion()] })} />);

    fireEvent.change(screen.getByLabelText("自己写标题"), { target: { value: "我自己写的标题" } });
    fireEvent.click(screen.getByRole("button", { name: "保存这个标题" }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]!.body.action).toBe("answer_text");
    expect(calls[0]!.body.text).toBe("我自己写的标题");
  });

  it("lets the creator decide the title later", async () => {
    const calls = stubFetch(true, titleAnswer({ action: "skip", text: null, choice_id: null }));
    render(<TitleCandidateEntry intake={intakeWith({ questions: [titleQuestion()] })} />);

    fireEvent.click(screen.getByRole("button", { name: "稍后再说" }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]!.body.action).toBe("skip");
    expect(calls[0]!.body.text).toBeNull();
    expect(calls[0]!.body.choice_id).toBeNull();
  });

  it("shows the title the creator chose and keeps it changeable until the brief is confirmed", async () => {
    const calls = stubFetch();
    const choice = titleCandidateChoices(BRIEF)[0]!;
    render(
      <TitleCandidateEntry
        intake={intakeWith({
          questions: [titleQuestion({ state: "answered" })],
          current_answers: [titleAnswer({ choice_id: choice.choice_id })],
        })}
      />,
    );

    expect(screen.getByText(`已确认标题：${choice.label}`)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^用这一条/ }).length).toBeGreaterThan(0);
    expect(calls).toHaveLength(0);
  });

  it("shows a title that nobody chose as pending", async () => {
    render(<TitleCandidateEntry intake={intakeWith({ questions: [titleQuestion()] })} />);
    expect(screen.getByText(/标题待确认/)).toBeTruthy();
    expect(screen.queryByText(/已确认标题/)).toBeNull();
  });

  it("keeps a confirmed brief's title fixed", async () => {
    const calls = stubFetch();
    render(
      <TitleCandidateEntry
        intake={intakeWith({ confirmed: true, questions: [titleQuestion()] })}
      />,
    );

    expect(screen.getByText(/内容已确认/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "准备标题候选" })).toBeNull();
    expect(screen.queryAllByRole("button", { name: /^用这一条/ })).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "保存这个标题" })).toBeNull();
    expect(screen.queryByRole("button", { name: "稍后再说" })).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("reports the Host's refusal instead of a success", async () => {
    const calls = stubFetch(false, { code: "REVISION_CONFLICT" });
    render(<TitleCandidateEntry intake={intakeWith({ questions: [titleQuestion()] })} />);

    fireEvent.click(screen.getAllByRole("button", { name: /^用这一条/ })[0]!);

    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("题目已经变化"));
    expect(screen.queryByText(/已确认标题/)).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it("says that a confirmed brief fixed the title", async () => {
    const calls = stubFetch(false, { code: "TARGET_LOCKED" });
    render(<TitleCandidateEntry intake={intakeWith({ questions: [titleQuestion()] })} />);

    fireEvent.click(screen.getAllByRole("button", { name: /^用这一条/ })[0]!);

    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("内容已确认"));
    expect(screen.queryByText(/已确认标题/)).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it("refuses a title that is too long before it sends anything", async () => {
    const calls = stubFetch(true, titleAnswer());
    render(<TitleCandidateEntry intake={intakeWith({ questions: [titleQuestion()] })} />);

    fireEvent.change(screen.getByLabelText("自己写标题"), { target: { value: "标".repeat(61) } });
    fireEvent.click(screen.getByRole("button", { name: "保存这个标题" }));

    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("标题太长"));
    expect(calls).toHaveLength(0);
  });

  it("repeats the same statement with the same key, so it is a replay", async () => {
    const calls = stubFetch(true, titleAnswer());
    render(<TitleCandidateEntry intake={intakeWith({ questions: [titleQuestion()] })} />);

    fireEvent.click(screen.getAllByRole("button", { name: /^用这一条/ })[0]!);
    await waitFor(() => expect(calls).toHaveLength(1));
    fireEvent.click(screen.getAllByRole("button", { name: /^用这一条/ })[0]!);
    await waitFor(() => expect(calls).toHaveLength(2));

    const first = calls[0]!.body.meta as { idempotency_key: string };
    const second = calls[1]!.body.meta as { idempotency_key: string };
    expect(second.idempotency_key).toBe(first.idempotency_key);
  });

  it("does not show a legacy question's labels and prepares this brief's own candidates", async () => {
    const calls = stubFetch(true, titleQuestion());
    const legacy = titleQuestion({ choices: [{ choice_id: "title-1", label: "旧候选标题" }] });
    render(<TitleCandidateEntry intake={intakeWith({ questions: [legacy] })} />);

    // The legacy labels are not this brief's, so they are not shown.
    expect(screen.queryByLabelText("标题候选 title-1")).toBeNull();
    expect(screen.getByText(/标题待确认/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "准备标题候选" }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]!.body.choices).toEqual(titleCandidateChoices(BRIEF));
  });

  it("carries the workbench proof with the request", async () => {
    sessionStorage.setItem("narralens.workbench.proof", "a".repeat(43));
    const calls = stubFetch(true, titleQuestion());
    render(<TitleCandidateEntry intake={intakeWith()} />);

    fireEvent.click(screen.getByRole("button", { name: "准备标题候选" }));

    await waitFor(() => expect(calls).toHaveLength(1));
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers["X-Narralens-CSRF"]).toBe("a".repeat(43));
  });

  it("does not carry a draft of one brief version into the next", () => {
    const calls = stubFetch();
    const view = render(
      <TitleCandidateEntry intake={intakeWith({ questions: [titleQuestion()] })} />,
    );

    fireEvent.change(screen.getByLabelText("标题候选 title-1"), {
      target: { value: "旧版候选草稿" },
    });
    fireEvent.change(screen.getByLabelText("自己写标题"), {
      target: { value: "旧版手填草稿" },
    });

    // The next brief version carries the same choice ids, so a draft that is not bound
    // to the version would be read as a choice of the new one.
    view.rerender(
      <TitleCandidateEntry
        intake={intakeWith({
          version: 2,
          brief: BRIEF2,
          brief_sha256: DIGEST2,
          questions: [titleQuestion2()],
        })}
      />,
    );

    expect((screen.getByLabelText("标题候选 title-1") as HTMLInputElement).value).toBe(
      titleCandidateChoices(BRIEF2)[0]!.label,
    );
    expect((screen.getByLabelText("自己写标题") as HTMLInputElement).value).toBe("");
    expect(calls).toHaveLength(0);
  });

  it("does not write the answer of an old brief version into the new one", async () => {
    let release: (() => void) | null = null;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls: Call[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), init, body: JSON.parse(String(init.body)) as Record<string, unknown> });
      await gate;
      return { ok: true, json: async () => titleQuestion() } as unknown as Response;
    });
    const onChanged = vi.fn();
    const view = render(
      <TitleCandidateEntry intake={intakeWith()} onChanged={onChanged} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "准备标题候选" }));
    await waitFor(() => expect(calls).toHaveLength(1));

    // The brief moves while the preparation is still on the wire.
    view.rerender(
      <TitleCandidateEntry
        intake={intakeWith({
          version: 2,
          brief: BRIEF2,
          brief_sha256: DIGEST2,
          questions: [titleQuestion2()],
        })}
        onChanged={onChanged}
      />,
    );
    release!();
    await new Promise((resolve) => setTimeout(resolve, 10));

    // The reply belongs to the version that asked, so it refreshes nothing here and
    // shows nothing on the version that is on screen.
    expect(onChanged).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect((screen.getAllByRole("button", { name: /^用这一条/ })[0] as HTMLButtonElement).disabled).toBe(false);
  });

  it("keeps a confirmed brief without a title and says which way leads to one", () => {
    const calls = stubFetch();
    render(
      <TitleCandidateEntry
        intake={intakeWith({ confirmed: true, questions: [titleQuestion()] })}
      />,
    );

    expect(screen.getByText(/内容已确认，但标题还没有定下来/)).toBeTruthy();
    expect(screen.getByText(/用新版本再确认一次/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "准备标题候选" })).toBeNull();
    expect(calls).toHaveLength(0);
  });
});
