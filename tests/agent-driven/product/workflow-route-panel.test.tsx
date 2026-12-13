// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { WorkflowRoutePanel } from "../../../src/app/observation/WorkflowRoutePanel.js";
import type {
  WorkflowRouteClientMethods,
  WorkflowRoutePublishInput,
  WorkflowRouteSaveInput,
} from "../../../src/app/observation/WorkflowRoutePanel.js";
import type { WorkflowRouteVersion } from "../../../src/host/creative/workflow-template-store.js";

/**
 * NL-008 · the workflow route card and its version impact.
 *
 * These are bounded component cases: the client is a stand-in, so they prove what the panel
 * asks for, what it shows and what it refuses to claim. They do not prove that a Host
 * accepted a save or a publish — that is MAIN's wiring and it is not mounted here.
 *
 * No Host, no generation, no rendering and no window or focus operation is involved.
 */

afterEach(() => {
  cleanup();
});

const NODES = [
  { id: "definition", after: [], capabilities: [] },
  { id: "sample", after: ["definition"], capabilities: ["clip.prepare", "snapshot.render"] },
  { id: "delivery", after: ["sample"], capabilities: ["qc.inspect", "delivery.package"] },
] as const;

const ROUTE_A_ID = "route-11111111-1111-4111-8111-111111111111";
const ROUTE_B_ID = "route-22222222-2222-4222-8222-222222222222";

function route(overrides: Partial<WorkflowRouteVersion> = {}): WorkflowRouteVersion {
  return {
    template_id: ROUTE_A_ID,
    version: 3,
    parent_version: 2,
    definition_sha256: "a".repeat(64),
    definition: {
      title: "证据优先短片",
      narrative: "evidence_first",
      chart_accent: "amber",
      nodes: NODES,
    },
    executor: { template_id: "personal-short-film", template_version: 1, execution_digest: "b".repeat(64) },
    published: false,
    ...overrides,
  };
}

const ROUTE_A = route();
const ROUTE_B = route({
  template_id: ROUTE_B_ID,
  version: 1,
  parent_version: null,
  definition_sha256: "e".repeat(64),
  definition: {
    title: "概念先行短片",
    narrative: "concept_first",
    chart_accent: "amber",
    nodes: NODES,
  },
});

interface FakeClient {
  listWorkflowRoutes: Mock<(signal?: AbortSignal) => Promise<WorkflowRouteVersion[]>>;
  readWorkflowRoute: Mock<(templateId: string, version: number) => Promise<WorkflowRouteVersion>>;
  saveWorkflowRoute: Mock<(input: WorkflowRouteSaveInput) => Promise<WorkflowRouteVersion>>;
  publishWorkflowRoute: Mock<(input: WorkflowRoutePublishInput) => Promise<WorkflowRouteVersion>>;
}

function makeClient(overrides: Partial<Record<keyof WorkflowRouteClientMethods, unknown>> = {}): FakeClient {
  const listWorkflowRoutes = vi.fn(async (_signal?: AbortSignal): Promise<WorkflowRouteVersion[]> => [
    ROUTE_A, ROUTE_B,
  ]);
  const readWorkflowRoute = vi.fn(async (templateId: string, version: number): Promise<WorkflowRouteVersion> =>
    route({
      template_id: templateId,
      version,
      parent_version: version === 1 ? null : version - 1,
      definition_sha256: "c".repeat(64),
    }));
  const saveWorkflowRoute = vi.fn(async (input: WorkflowRouteSaveInput): Promise<WorkflowRouteVersion> =>
    route({
      template_id: input.template_id ?? ROUTE_A_ID,
      version: input.expected_version + 1,
      parent_version: input.expected_version,
      definition_sha256: "d".repeat(64),
      definition: input.definition,
    }));
  const publishWorkflowRoute = vi.fn(async (input: WorkflowRoutePublishInput): Promise<WorkflowRouteVersion> =>
    route({
      template_id: input.template_id,
      version: input.expected_version,
      parent_version: input.expected_version === 1 ? null : input.expected_version - 1,
      definition_sha256: input.definition_sha256,
      published: true,
    }));
  return {
    listWorkflowRoutes, readWorkflowRoute, saveWorkflowRoute, publishWorkflowRoute, ...overrides,
  } as unknown as FakeClient;
}

/** Every property the panel reads off the client, so an undeclared method is visible. */
function recordAccess(client: FakeClient, accessed: string[]): FakeClient {
  return new Proxy(client, {
    get(target, property, receiver) {
      if (typeof property === "string") accessed.push(property);
      return Reflect.get(target, property, receiver);
    },
  });
}

async function open(client: FakeClient): Promise<void> {
  render(<WorkflowRoutePanel client={client} />);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "展开路线卡" }));
  });
}

async function selectRoute(name: RegExp): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByRole("radio", { name }));
  });
}

async function chooseAccent(accent: "amber" | "teal"): Promise<void> {
  await act(async () => {
    fireEvent.click(document.querySelector<HTMLInputElement>(
      `input[name="nl-workflow-route-accent"][value="${accent}"]`,
    )!);
  });
}

async function click(name: string): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
}

function shownVersion(): string {
  return document.querySelector("[data-nl-route-version]")!.textContent ?? "";
}

function shownAccent(): string {
  return document.querySelector("[data-nl-route-accent]")!.getAttribute("data-nl-route-accent") ?? "";
}

describe("the workflow route card", () => {
  it("is collapsed by default and reads nothing until it is opened", () => {
    const client = makeClient();
    render(<WorkflowRoutePanel client={client} />);
    expect(screen.getByRole("button", { name: "展开路线卡" }).getAttribute("aria-expanded")).toBe("false");
    expect(client.listWorkflowRoutes).not.toHaveBeenCalled();
    expect(document.querySelector("[data-nl-route-body]")).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("lists exactly the candidate routes the Host returned, by name and narrative order", async () => {
    const client = makeClient();
    await open(client);
    expect(client.listWorkflowRoutes).toHaveBeenCalledTimes(1);
    const optionA = document.querySelector(`[data-nl-route-option="${ROUTE_A_ID}"]`)!;
    const optionB = document.querySelector(`[data-nl-route-option="${ROUTE_B_ID}"]`)!;
    expect(optionA.textContent).toContain("证据优先短片");
    expect(optionA.textContent).toContain("先看证据，再讲机制");
    expect(optionA.textContent).toContain("v3");
    expect(optionB.textContent).toContain("概念先行短片");
    expect(optionB.textContent).toContain("先讲机制，再看证据");
    // Two routes came back and exactly two are offered: nothing is added or dropped.
    expect(document.querySelectorAll("[data-nl-route-option]")).toHaveLength(2);
  });

  it("says so plainly when the creator owns no route", async () => {
    const client = makeClient({ listWorkflowRoutes: vi.fn(async () => []) });
    await open(client);
    expect(document.querySelector("[data-nl-route-empty]")).not.toBeNull();
    expect(document.querySelectorAll("[data-nl-route-option]")).toHaveLength(0);
  });

  it("shows the version and the accent of the chosen route on the same page", async () => {
    const client = makeClient();
    await open(client);
    await selectRoute(/证据优先短片/);
    expect(shownVersion()).toBe("v3");
    expect(shownAccent()).toBe("amber");
    expect(document.querySelector("[data-nl-route-sha]")!.textContent).toBe("a".repeat(64));
    expect(document.querySelector("[data-nl-route-viewing-state]")!.getAttribute("data-nl-route-viewing-state"))
      .toBe("latest");
  });

  it("states the impact of a new accent and the value before and after it", async () => {
    const client = makeClient();
    await open(client);
    await selectRoute(/证据优先短片/);
    expect(document.querySelector("[data-nl-route-impact]")).toBeNull();
    await chooseAccent("teal");
    const impact = document.querySelector("[data-nl-route-impact]")!;
    expect(impact.textContent).toContain("应用于已选图解的重点元素");
    expect(document.querySelector("[data-nl-route-accent-before]")!.getAttribute("data-nl-route-accent-before"))
      .toBe("amber");
    expect(document.querySelector("[data-nl-route-accent-after]")!.getAttribute("data-nl-route-accent-after"))
      .toBe("teal");
    expect(impact.querySelectorAll(".nl-route-swatch")).toHaveLength(2);
    // Nothing is saved by choosing a colour.
    expect(client.saveWorkflowRoute).not.toHaveBeenCalled();
    expect(client.publishWorkflowRoute).not.toHaveBeenCalled();
  });

  it("offers no revision while the accent is unchanged", async () => {
    const client = makeClient();
    await open(client);
    await selectRoute(/证据优先短片/);
    const save = screen.getByRole("button", { name: "保存修订" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    await chooseAccent("amber");
    expect(save.disabled).toBe(true);
    expect(document.querySelector("[data-nl-route-impact]")).toBeNull();
    expect(client.saveWorkflowRoute).not.toHaveBeenCalled();
  });

  it("saves a revision that changes only the accent, adds a draft version and publishes nothing", async () => {
    const client = makeClient();
    await open(client);
    await selectRoute(/证据优先短片/);
    await chooseAccent("teal");
    await click("保存修订");

    expect(client.saveWorkflowRoute).toHaveBeenCalledTimes(1);
    const input = client.saveWorkflowRoute.mock.calls[0]![0] as WorkflowRouteSaveInput;
    expect(Object.keys(input).sort()).toEqual(["definition", "expected_version", "idempotency_key", "template_id"]);
    expect(input.template_id).toBe(ROUTE_A_ID);
    expect(input.expected_version).toBe(3);
    expect(input.definition.chart_accent).toBe("teal");
    expect(input.definition.title).toBe("证据优先短片");
    expect(input.definition.narrative).toBe("evidence_first");
    // The stage graph is carried over, not rebuilt.
    expect(input.definition.nodes).toBe(NODES);
    expect(input.idempotency_key).toMatch(/^[A-Za-z0-9._:-]{1,128}$/u);

    // The panel shows the version the Host answered with, and it is still a draft.
    expect(shownVersion()).toBe("v4");
    expect(document.querySelector("[data-nl-route-sha]")!.textContent).toBe("d".repeat(64));
    expect(document.querySelector("[data-nl-route-authorization]")!.getAttribute("data-nl-route-authorization"))
      .toBe("draft");
    expect(client.publishWorkflowRoute).not.toHaveBeenCalled();
  });

  it("reads an older version back and labels it as the version being viewed", async () => {
    const client = makeClient();
    await open(client);
    await selectRoute(/证据优先短片/);
    await click("读回上一版本 v2");

    expect(client.readWorkflowRoute).toHaveBeenCalledTimes(1);
    expect(client.readWorkflowRoute).toHaveBeenCalledWith(ROUTE_A_ID, 2);
    expect(shownVersion()).toBe("v2");
    const state = document.querySelector("[data-nl-route-viewing-state]")!;
    expect(state.getAttribute("data-nl-route-viewing-state")).toBe("history");
    expect(state.textContent).toContain("历史版本");
    expect(state.textContent).toContain("最新版本为 v3");
    // A historical version is read-only: no accent choice, no save, no publish.
    expect(document.querySelector('input[name="nl-workflow-route-accent"]')).toBeNull();
    expect(document.querySelector("[data-nl-route-readonly]")).not.toBeNull();
    expect((screen.getByRole("button", { name: "保存修订" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "发布所示快照" }) as HTMLButtonElement).disabled).toBe(true);

    await click("回到最新版本 v3");
    expect(client.readWorkflowRoute).toHaveBeenLastCalledWith(ROUTE_A_ID, 3);
    expect(shownVersion()).toBe("v3");
    expect(document.querySelector("[data-nl-route-viewing-state]")!.getAttribute("data-nl-route-viewing-state"))
      .toBe("latest");
  });

  it("refuses a read-back answer that is not the version that was asked for", async () => {
    const client = makeClient({
      readWorkflowRoute: vi.fn(async (templateId: string): Promise<WorkflowRouteVersion> =>
        route({ template_id: templateId, version: 5, parent_version: 4 })),
    });
    await open(client);
    await selectRoute(/证据优先短片/);
    await click("读回上一版本 v2");

    expect(document.querySelector("[data-nl-route-read-failure]")).not.toBeNull();
    // The version on screen is unchanged: an answer that is not what was asked for is not shown.
    expect(shownVersion()).toBe("v3");
    expect(document.querySelector("[data-nl-route-viewing-state]")!.getAttribute("data-nl-route-viewing-state"))
      .toBe("latest");
  });

  it("publishes the snapshot on screen with its own digest", async () => {
    const client = makeClient();
    await open(client);
    await selectRoute(/证据优先短片/);
    expect(document.querySelector("[data-nl-route-authorization]")!.textContent).toContain("未发布");
    await click("发布所示快照");

    expect(client.publishWorkflowRoute).toHaveBeenCalledTimes(1);
    const input = client.publishWorkflowRoute.mock.calls[0]![0] as WorkflowRoutePublishInput;
    expect(Object.keys(input).sort()).toEqual([
      "definition_sha256", "expected_version", "idempotency_key", "template_id",
    ]);
    expect(input.template_id).toBe(ROUTE_A_ID);
    expect(input.expected_version).toBe(3);
    expect(input.definition_sha256).toBe("a".repeat(64));

    const relation = document.querySelector("[data-nl-route-authorization]")!;
    expect(relation.getAttribute("data-nl-route-authorization")).toBe("published");
    expect(relation.textContent).toContain("已发布");
    expect(relation.textContent).toContain("可以被本轮制作的执行授权绑定");
  });

  it("will not call a mismatched publish answer published", async () => {
    const client = makeClient({
      publishWorkflowRoute: vi.fn(async (input: WorkflowRoutePublishInput): Promise<WorkflowRouteVersion> =>
        route({ template_id: input.template_id, version: input.expected_version, definition_sha256: "f".repeat(64), published: true })),
    });
    await open(client);
    await selectRoute(/证据优先短片/);
    await click("发布所示快照");

    expect(document.querySelector("[data-nl-route-publish-failure]")).not.toBeNull();
    expect(document.querySelector("[data-nl-route-authorization]")!.getAttribute("data-nl-route-authorization"))
      .toBe("draft");
    expect(document.querySelector("[data-nl-route-sha]")!.textContent).toBe("a".repeat(64));
  });

  it("keeps the display and retries a failed save under the same request key", async () => {
    const client = makeClient();
    client.saveWorkflowRoute.mockRejectedValueOnce(new Error("REVISION_CONFLICT"));
    await open(client);
    await selectRoute(/证据优先短片/);
    await chooseAccent("teal");
    await click("保存修订");

    expect(document.querySelector("[data-nl-route-save-failure]")!.textContent).toContain("REVISION_CONFLICT");
    // What was on screen is still on screen.
    expect(shownVersion()).toBe("v3");
    expect(shownAccent()).toBe("amber");
    expect(screen.getByRole("button", { name: "重试保存修订" })).toBeTruthy();

    await click("重试保存修订");
    expect(client.saveWorkflowRoute).toHaveBeenCalledTimes(2);
    const first = client.saveWorkflowRoute.mock.calls[0]![0] as WorkflowRouteSaveInput;
    const second = client.saveWorkflowRoute.mock.calls[1]![0] as WorkflowRouteSaveInput;
    expect(second.idempotency_key).toBe(first.idempotency_key);
    expect(shownVersion()).toBe("v4");
  });

  it("gives a different intended command its own request key", async () => {
    const client = makeClient();
    client.saveWorkflowRoute.mockRejectedValueOnce(new Error("REVISION_CONFLICT"));
    await open(client);
    await selectRoute(/证据优先短片/);
    await chooseAccent("teal");
    await click("保存修订");
    await selectRoute(/概念先行短片/);
    await chooseAccent("teal");
    await click("保存修订");

    expect(client.saveWorkflowRoute).toHaveBeenCalledTimes(2);
    const first = client.saveWorkflowRoute.mock.calls[0]![0] as WorkflowRouteSaveInput;
    const second = client.saveWorkflowRoute.mock.calls[1]![0] as WorkflowRouteSaveInput;
    expect(second.template_id).toBe(ROUTE_B_ID);
    expect(second.idempotency_key).not.toBe(first.idempotency_key);
  });

  it("keeps the display and retries a failed publish under the same request key", async () => {
    const client = makeClient();
    client.publishWorkflowRoute.mockRejectedValueOnce(new Error("REVIEW_STALE"));
    await open(client);
    await selectRoute(/证据优先短片/);
    await click("发布所示快照");

    expect(document.querySelector("[data-nl-route-publish-failure]")!.textContent).toContain("REVIEW_STALE");
    expect(document.querySelector("[data-nl-route-authorization]")!.getAttribute("data-nl-route-authorization"))
      .toBe("draft");
    expect(document.querySelector("[data-nl-route-sha]")!.textContent).toBe("a".repeat(64));

    await click("重试发布");
    expect(client.publishWorkflowRoute).toHaveBeenCalledTimes(2);
    const first = client.publishWorkflowRoute.mock.calls[0]![0] as WorkflowRoutePublishInput;
    const second = client.publishWorkflowRoute.mock.calls[1]![0] as WorkflowRoutePublishInput;
    expect(second.idempotency_key).toBe(first.idempotency_key);
    expect(document.querySelector("[data-nl-route-authorization]")!.getAttribute("data-nl-route-authorization"))
      .toBe("published");
  });

  it("asks the operator for no id, version or digest", async () => {
    const client = makeClient();
    await open(client);
    await selectRoute(/证据优先短片/);
    // Every control is a radio: there is no text field, no select and no textarea.
    for (const input of Array.from(document.querySelectorAll("input"))) {
      expect(input.getAttribute("type")).toBe("radio");
    }
    expect(document.querySelectorAll("textarea, select")).toHaveLength(0);
    // The template id and the digest are read from the Host and shown, never entered.
    expect(document.querySelector("[data-nl-route-sha] input")).toBeNull();
    expect(document.querySelector("[data-nl-route-view] input[type='text']")).toBeNull();
  });

  it("offers no render, generation or authorization action and touches only the four client methods", async () => {
    const accessed: string[] = [];
    const client = recordAccess(makeClient(), accessed);
    await open(client);
    await selectRoute(/证据优先短片/);
    await chooseAccent("teal");
    await click("保存修订");
    await click("发布所示快照");

    for (const button of Array.from(document.querySelectorAll("button"))) {
      expect(button.textContent ?? "").not.toMatch(/渲染|生成|导出/u);
    }
    expect(document.querySelectorAll("video, audio, a[download]")).toHaveLength(0);
    const allowed = new Set([
      "listWorkflowRoutes", "readWorkflowRoute", "saveWorkflowRoute", "publishWorkflowRoute",
    ]);
    expect(accessed.filter((name) => !allowed.has(name))).toEqual([]);
    expect(accessed).toContain("listWorkflowRoutes");
  });
});
