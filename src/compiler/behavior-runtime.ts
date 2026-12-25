export type ZTrigger = "click" | "pointer touch";
export type ZBehaviorStep =
  | { kind: "set state"; key: string; value: string | number | boolean | null }
  | { kind: "navigate"; page: string }
  | { kind: "wait"; milliseconds: number }
  | { kind: "call capability"; capability: string; input: unknown };

export type ZActionDefinition = { name: string; steps: ZBehaviorStep[] };
export type ZTaskDefinition = { name: string; action: string };
export type ZWorkBinding = { elementId: string; task: string };
export type ZRoleDefinition = { targetId?: string; description: string };
export type ZActChangerDefinition = { afterTask: string; page: string };
export type ZActivityDefinition = { elementId: string; trigger: ZTrigger; task: string };
export type ZBehaviorProgram = {
  works: ZWorkBinding[];
  tasks: ZTaskDefinition[];
  actions: ZActionDefinition[];
  activities: ZActivityDefinition[];
  elements?: string[];
  pages?: string[];
  roles?: ZRoleDefinition[];
  transitions?: ZActChangerDefinition[];
};

export type ZBehaviorResult =
  | { status: "success"; task: string }
  | { status: "cancelled"; task: string }
  | { status: "error"; task: string; code: string; message: string };

export type ZBehaviorAdapters = {
  navigate: (page: string, signal: AbortSignal) => Promise<void> | void;
  capabilities?: Record<string, (input: unknown, signal: AbortSignal) => Promise<unknown> | unknown>;
  onStateChange?: (state: Readonly<Record<string, unknown>>) => void;
};

export type ZRuntimeOptions = {
  maxStepsPerAction?: number;
  maxWaitMilliseconds?: number;
  maxConcurrentTasks?: number;
};

const NAME = /^[A-Za-z][A-Za-z0-9]*$/;
const TRIGGERS = new Set<ZTrigger>(["click", "pointer touch"]);

export class ZBehaviorConfigurationError extends Error {
  constructor(message: string) { super(message); this.name = "ZBehaviorConfigurationError"; }
}

/**
 * Executes validated internal behavior IR. This is not Z source syntax and
 * never evaluates JavaScript, HTML, dynamic modules, arbitrary URLs or code strings.
 * Host adapters must honor AbortSignal and independently enforce their permissions.
 */
export function createZBehaviorRuntime(
  program: ZBehaviorProgram,
  adapters: ZBehaviorAdapters,
  options: ZRuntimeOptions = {}
) {
  const maxSteps = options.maxStepsPerAction ?? 100;
  const maxWait = options.maxWaitMilliseconds ?? 30_000;
  const maxConcurrent = options.maxConcurrentTasks ?? 8;
  if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 1000) throw new ZBehaviorConfigurationError("Invalid action step limit.");
  if (!Number.isInteger(maxWait) || maxWait < 0 || maxWait > 120_000) throw new ZBehaviorConfigurationError("Invalid wait limit.");
  if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1 || maxConcurrent > 32) throw new ZBehaviorConfigurationError("Invalid concurrency limit.");
  if (!adapters || typeof adapters.navigate !== "function") throw new ZBehaviorConfigurationError("A trusted navigation adapter is required.");
  if (!program || !Array.isArray(program.actions) || !Array.isArray(program.tasks) ||
      !Array.isArray(program.works) || !Array.isArray(program.activities) ||
      (program.roles !== undefined && !Array.isArray(program.roles)) ||
      (program.transitions !== undefined && !Array.isArray(program.transitions)) ||
      (program.elements !== undefined && !Array.isArray(program.elements)) ||
      (program.pages !== undefined && !Array.isArray(program.pages))) {
    throw new ZBehaviorConfigurationError("Behavior program has an invalid structure.");
  }

  const actions = new Map<string, ZActionDefinition>();
  const tasks = new Map<string, ZTaskDefinition>();
  const works = new Map<string, string>();
  const elementIds = new Set<string>();
  const allowedPages = new Set<string>();
  const activities = new Map<string, ZActivityDefinition[]>();
  const transitions = new Map<string, string>();
  const roles: ZRoleDefinition[] = [];
  const state: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  const controllers = new Set<AbortController>();
  let active = 0;

  for (const id of program.elements ?? []) {
    if (typeof id !== "string" || !NAME.test(id) || elementIds.has(id)) throw new ZBehaviorConfigurationError("Invalid or duplicate element symbol in behavior program.");
    elementIds.add(id);
  }
  for (const page of program.pages ?? []) {
    if (typeof page !== "string" || !NAME.test(page) || page.toLowerCase() === "secrets" || allowedPages.has(page)) {
      throw new ZBehaviorConfigurationError("Invalid or duplicate page symbol in behavior program.");
    }
    allowedPages.add(page);
  }
  if ((program.works.length > 0 || program.activities.length > 0) && program.elements === undefined) {
    throw new ZBehaviorConfigurationError("Behavior bindings require the semantic element symbol list.");
  }

  const unique = (name: string, map: Map<string, unknown>, kind: string): void => {
    if (typeof name !== "string" || !NAME.test(name)) throw new ZBehaviorConfigurationError(`Invalid ${kind} name.`);
    if (map.has(name)) throw new ZBehaviorConfigurationError(`Duplicate ${kind} "${name}".`);
  };

  for (const action of program.actions) {
    if (!action || typeof action !== "object") throw new ZBehaviorConfigurationError("Malformed action declaration.");
    unique(action.name, actions, "action");
    if (!Array.isArray(action.steps) || action.steps.length > maxSteps) throw new ZBehaviorConfigurationError(`Action "${action.name}" exceeds the step limit.`);
    const steps = action.steps.map((step): ZBehaviorStep => {
      if (!step || typeof step !== "object" || typeof step.kind !== "string") throw new ZBehaviorConfigurationError("Malformed action step.");
      switch (step.kind) {
        case "set state":
          if (typeof step.key !== "string" || !NAME.test(step.key) ||
              !(step.value === null || ["string", "number", "boolean"].includes(typeof step.value)) ||
              (typeof step.value === "number" && !Number.isFinite(step.value))) {
            throw new ZBehaviorConfigurationError("Invalid set-state step.");
          }
          return Object.freeze({ kind: "set state", key: step.key, value: step.value });
        case "navigate":
          if (typeof step.page !== "string" || !NAME.test(step.page) || !allowedPages.has(step.page)) throw new ZBehaviorConfigurationError("Navigation target is not a declared page in the loaded project.");
          return Object.freeze({ kind: "navigate", page: step.page });
        case "wait":
          if (!Number.isInteger(step.milliseconds) || step.milliseconds < 0 || step.milliseconds > maxWait) {
            throw new ZBehaviorConfigurationError("Wait duration exceeds the configured safety limit.");
          }
          return Object.freeze({ kind: "wait", milliseconds: step.milliseconds });
        case "call capability":
          if (typeof step.capability !== "string" || !NAME.test(step.capability)) throw new ZBehaviorConfigurationError("Invalid capability step.");
          return Object.freeze({ kind: "call capability", capability: step.capability, input: step.input });
        default:
          throw new ZBehaviorConfigurationError("Unsupported behavior step; arbitrary code is not executable.");
      }
    });
    actions.set(action.name, Object.freeze({ name: action.name, steps: Object.freeze(steps) as unknown as ZBehaviorStep[] }));
  }

  for (const task of program.tasks) {
    if (!task || typeof task !== "object") throw new ZBehaviorConfigurationError("Malformed task declaration.");
    unique(task.name, tasks, "task");
    if (typeof task.action !== "string" || !actions.has(task.action)) throw new ZBehaviorConfigurationError(`Task "${task.name}" references an unknown action.`);
    tasks.set(task.name, Object.freeze({ name: task.name, action: task.action }));
  }
  for (const work of program.works) {
    if (!work || typeof work.elementId !== "string" || !NAME.test(work.elementId) || !elementIds.has(work.elementId) ||
        typeof work.task !== "string" || !tasks.has(work.task)) {
      throw new ZBehaviorConfigurationError("A work binding has an invalid element ID or unknown task.");
    }
    if (works.has(work.elementId)) throw new ZBehaviorConfigurationError(`Element "${work.elementId}" has more than one work binding.`);
    works.set(work.elementId, work.task);
  }
  for (const activity of program.activities) {
    if (!activity || typeof activity.elementId !== "string" || !NAME.test(activity.elementId) || !elementIds.has(activity.elementId) ||
        typeof activity.task !== "string" || !tasks.has(activity.task) || !TRIGGERS.has(activity.trigger)) {
      throw new ZBehaviorConfigurationError("An activity has an invalid element ID, trigger or task.");
    }
    if (works.get(activity.elementId) !== activity.task) throw new ZBehaviorConfigurationError("An activity can trigger only the task assigned to that element by work.");
    const list = activities.get(activity.elementId) ?? [];
    if (list.some(item => item.trigger === activity.trigger)) throw new ZBehaviorConfigurationError("Duplicate activity trigger for an element.");
    list.push(Object.freeze({ ...activity }));
    activities.set(activity.elementId, list);
  }

  for (const role of program.roles ?? []) {
    if (!role || typeof role !== "object" || typeof role.description !== "string" ||
        role.description.trim().length === 0 || role.description.length > 500 ||
        (role.targetId !== undefined && (typeof role.targetId !== "string" || !NAME.test(role.targetId) || !elementIds.has(role.targetId)))) {
      throw new ZBehaviorConfigurationError("Invalid act-as role declaration.");
    }
    const scope = role.targetId ?? "__page";
    if (roles.some(item => (item.targetId ?? "__page") === scope)) throw new ZBehaviorConfigurationError("Duplicate act-as role for the same scope.");
    roles.push(Object.freeze({ ...role, description: role.description.trim() }));
  }
  for (const transition of program.transitions ?? []) {
    if (!transition || typeof transition !== "object" || typeof transition.afterTask !== "string" ||
        !tasks.has(transition.afterTask) || typeof transition.page !== "string" ||
        !NAME.test(transition.page) || !allowedPages.has(transition.page)) {
      throw new ZBehaviorConfigurationError("Invalid act-changer transition. It must reference a known task and permitted page.");
    }
    if (transitions.has(transition.afterTask)) throw new ZBehaviorConfigurationError("A task cannot have multiple act-changer destinations.");
    transitions.set(transition.afterTask, transition.page);
  }

  const snapshot = (): Readonly<Record<string, unknown>> => Object.freeze({ ...state });
  const abortableWait = (milliseconds: number, signal: AbortSignal): Promise<void> => new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new Error("cancelled")); return; }
    const timer = setTimeout(() => { signal.removeEventListener("abort", cancel); resolve(); }, milliseconds);
    const cancel = () => { clearTimeout(timer); reject(new Error("cancelled")); };
    signal.addEventListener("abort", cancel, { once: true });
  });

  const executeTask = async (taskName: string, signal: AbortSignal): Promise<void> => {
    const task = tasks.get(taskName);
    if (!task) throw new Error("invalid task");
    const action = actions.get(task.action);
    if (!action) throw new Error("invalid action");
    for (const step of action.steps) {
      if (signal.aborted) throw new Error("cancelled");
      switch (step.kind) {
        case "set state":
          state[step.key] = step.value;
          try { adapters.onStateChange?.(snapshot()); } catch { throw new Error("state observer failed"); }
          break;
        case "navigate":
          try { await adapters.navigate(step.page, signal); } catch { throw new Error("navigation adapter failed"); }
          break;
        case "wait":
          await abortableWait(step.milliseconds, signal);
          break;
        case "call capability": {
          const capability = adapters.capabilities && Object.hasOwn(adapters.capabilities, step.capability)
            ? adapters.capabilities[step.capability]
            : undefined;
          if (typeof capability !== "function") throw new Error("required capability is not registered");
          try { await capability(step.input, signal); } catch { throw new Error("trusted capability adapter failed"); }
          break;
        }
      }
    }
  };

  const dispatch = async (elementId: string, trigger: ZTrigger): Promise<ZBehaviorResult[]> => {
    if (typeof elementId !== "string" || !NAME.test(elementId) || !TRIGGERS.has(trigger)) return [];
    const matching = (activities.get(elementId) ?? []).filter(item => item.trigger === trigger);
    const results: ZBehaviorResult[] = [];
    for (const activity of matching) {
      if (active >= maxConcurrent) {
        results.push({ status: "error", task: activity.task, code: "Z4001", message: "Concurrent task safety limit reached." });
        continue;
      }
      active += 1;
      const controller = new AbortController();
      controllers.add(controller);
      try {
        await executeTask(activity.task, controller.signal);
        if (controller.signal.aborted) throw new Error("cancelled");
        const nextPage = transitions.get(activity.task);
        if (nextPage) {
          try { await adapters.navigate(nextPage, controller.signal); } catch { throw new Error("act-changer navigation failed"); }
        }
        results.push({ status: "success", task: activity.task });
      } catch {
        results.push(controller.signal.aborted
          ? { status: "cancelled", task: activity.task }
          : { status: "error", task: activity.task, code: "Z4002", message: "Behavior execution failed. Inspect redacted developer diagnostics." });
      } finally {
        controllers.delete(controller);
        active -= 1;
      }
    }
    return results;
  };

  return Object.freeze({
    dispatch,
    cancelAll: () => { for (const controller of controllers) controller.abort(); },
    getState: snapshot,
    getRoles: () => Object.freeze([...roles]),
    activeCount: () => active
  });
}
