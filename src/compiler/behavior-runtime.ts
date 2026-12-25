export type ZTrigger = "click" | "pointer touch";
export type ZBehaviorStep =
  | { kind: "set state"; key: string; value: string | number | boolean | null }
  | { kind: "navigate"; page: string }
  | { kind: "wait"; milliseconds: number }
  | { kind: "call capability"; capability: string; input: unknown };

export type ZActionDefinition = { name: string; steps: ZBehaviorStep[] };
export type ZTaskDefinition = { name: string; action: string };
export type ZWorkBinding = { elementId: string; task: string };
export type ZActivityDefinition = { elementId: string; trigger: ZTrigger; task: string };
export type ZBehaviorProgram = {
  works: ZWorkBinding[];
  tasks: ZTaskDefinition[];
  actions: ZActionDefinition[];
  activities: ZActivityDefinition[];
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
const PAGE = /^[A-Za-z][A-Za-z0-9]*$/;

export class ZBehaviorConfigurationError extends Error {
  constructor(message: string) { super(message); this.name = "ZBehaviorConfigurationError"; }
}

/**
 * Executes only validated internal behavior IR. It never evaluates JavaScript,
 * HTML, dynamic module names, arbitrary URLs, or source-provided code strings.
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

  const actions = new Map<string, ZActionDefinition>();
  const tasks = new Map<string, ZTaskDefinition>();
  const works = new Map<string, string>();
  const activities = new Map<string, ZActivityDefinition[]>();
  const state: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  const controllers = new Set<AbortController>();
  let active = 0;

  const unique = (name: string, map: Map<string, unknown>, kind: string): void => {
    if (!NAME.test(name)) throw new ZBehaviorConfigurationError(`Invalid ${kind} name.`);
    if (map.has(name)) throw new ZBehaviorConfigurationError(`Duplicate ${kind} "${name}".`);
  };

  for (const action of program.actions) {
    unique(action.name, actions, "action");
    if (!Array.isArray(action.steps) || action.steps.length > maxSteps) throw new ZBehaviorConfigurationError(`Action "${action.name}" exceeds the step limit.`);
    actions.set(action.name, action);
  }
  for (const task of program.tasks) {
    unique(task.name, tasks, "task");
    if (!actions.has(task.action)) throw new ZBehaviorConfigurationError(`Task "${task.name}" references unknown action "${task.action}".`);
    tasks.set(task.name, task);
  }
  for (const work of program.works) {
    if (!NAME.test(work.elementId) || !tasks.has(work.task)) throw new ZBehaviorConfigurationError("A work binding has an invalid element ID or unknown task.");
    if (works.has(work.elementId)) throw new ZBehaviorConfigurationError(`Element "${work.elementId}" has more than one work binding.`);
    works.set(work.elementId, work.task);
  }
  for (const activity of program.activities) {
    if (!NAME.test(activity.elementId) || !tasks.has(activity.task)) throw new ZBehaviorConfigurationError("An activity has an invalid element ID or unknown task.");
    if (works.get(activity.elementId) !== activity.task) throw new ZBehaviorConfigurationError("An activity can trigger only the task assigned to that element by work.");
    const list = activities.get(activity.elementId) ?? [];
    if (list.some(item => item.trigger === activity.trigger)) throw new ZBehaviorConfigurationError("Duplicate activity trigger for an element.");
    list.push(activity);
    activities.set(activity.elementId, list);
  }

  const snapshot = (): Readonly<Record<string, unknown>> => Object.freeze({ ...state });
  const abortableWait = (milliseconds: number, signal: AbortSignal): Promise<void> => new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new Error("Execution cancelled.")); return; }
    const timer = setTimeout(() => { signal.removeEventListener("abort", cancel); resolve(); }, milliseconds);
    const cancel = () => { clearTimeout(timer); reject(new Error("Execution cancelled.")); };
    signal.addEventListener("abort", cancel, { once: true });
  });

  const executeTask = async (taskName: string, signal: AbortSignal): Promise<void> => {
    const task = tasks.get(taskName);
    if (!task) throw new Error("Unknown task.");
    const action = actions.get(task.action);
    if (!action) throw new Error("Unknown action.");
    for (const step of action.steps) {
      if (signal.aborted) throw new Error("Execution cancelled.");
      switch (step.kind) {
        case "set state": {
          if (!NAME.test(step.key)) throw new Error("Invalid state key.");
          state[step.key] = step.value;
          adapters.onStateChange?.(snapshot());
          break;
        }
        case "navigate": {
          if (!PAGE.test(step.page)) throw new Error("Invalid page identifier.");
          await adapters.navigate(step.page, signal);
          break;
        }
        case "wait": {
          if (!Number.isInteger(step.milliseconds) || step.milliseconds < 0 || step.milliseconds > maxWait) {
            throw new Error("Wait duration exceeds the configured safety limit.");
          }
          await abortableWait(step.milliseconds, signal);
          break;
        }
        case "call capability": {
          if (!NAME.test(step.capability)) throw new Error("Invalid capability identifier.");
          const capability = adapters.capabilities?.[step.capability];
          if (!capability) throw new Error(`Required capability "${step.capability}" is not registered by the trusted host.`);
          await capability(step.input, signal);
          break;
        }
        default: {
          const exhaustive: never = step;
          throw new Error(`Unsupported behavior step: ${String(exhaustive)}`);
        }
      }
    }
  };

  const dispatch = async (elementId: string, trigger: ZTrigger): Promise<ZBehaviorResult[]> => {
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
        results.push({ status: "success", task: activity.task });
      } catch (error) {
        const cancelled = controller.signal.aborted;
        results.push(cancelled
          ? { status: "cancelled", task: activity.task }
          : { status: "error", task: activity.task, code: "Z4002", message: error instanceof Error ? error.message : "Behavior execution failed." });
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
    activeCount: () => active
  });
}
