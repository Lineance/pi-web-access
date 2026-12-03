import type { Capability } from "../providers/types.js";
import type { FailureKind } from "./errors.js";

/**
 * Provider health across calls within one process.
 *
 * Deliberately invisible to the model: nothing here is ever rendered into tool
 * output. It exists so a provider that is known to be out of allowance does not
 * cost a round trip on every single search.
 *
 * In-memory only. There is no persistence and no manual reset command: a process
 * restart is the reset.
 */
export interface ChainHealth {
  isCooled(capability: Capability, provider: string): boolean;
  recordSuccess(capability: Capability, provider: string): void;
  recordFailure(capability: Capability, provider: string, kind: FailureKind): void;
}

/**
 * Cooling windows by failure kind.
 *
 * `quota`/`auth` mean the account is out of allowance or the key is wrong: a
 * retry inside minutes is a wasted round trip, so they cool longest. `timeout`,
 * `transport` and `parse` are usually transient, so a minute is enough. The rest
 * never cool: `empty` and `unsupported` are properties of the query or URL, not
 * the provider (contract), and `config` is deterministic — cooling it would only
 * silence a misconfiguration that deserves to be loud.
 */
const COOLING_WINDOWS_MS: Readonly<Record<FailureKind, number>> = {
  quota: 5 * 60_000,
  auth: 5 * 60_000,
  timeout: 60_000,
  transport: 60_000,
  parse: 60_000,
  empty: 0,
  unsupported: 0,
  config: 0,
  exhausted: 0,
};

export interface ChainHealthOptions {
  /** Injectable so tests never wait on a real clock. */
  readonly now?: () => number;
}

/**
 * The in-memory ChainHealth: failures cool a provider for a kind-specific
 * window, success clears the cooldown immediately, and a cooled provider is
 * demoted by `arrangeChain` until it either recovers or the window lapses.
 * Capability and provider are isolated; nothing persists across restarts.
 */
export function createChainHealth(options: ChainHealthOptions = {}): ChainHealth {
  const now = options.now ?? Date.now;
  const cooledUntil = new Map<Capability, Map<string, number>>();

  const untilOf = (capability: Capability, provider: string): number =>
    cooledUntil.get(capability)?.get(provider) ?? 0;

  return {
    isCooled(capability, provider) {
      return now() < untilOf(capability, provider);
    },
    recordSuccess(capability, provider) {
      cooledUntil.get(capability)?.delete(provider);
    },
    recordFailure(capability, provider, kind) {
      const windowMs = COOLING_WINDOWS_MS[kind];
      if (windowMs <= 0) return;
      let byProvider = cooledUntil.get(capability);
      if (byProvider === undefined) {
        byProvider = new Map();
        cooledUntil.set(capability, byProvider);
      }
      byProvider.set(provider, now() + windowMs);
    },
  };
}

/** Every provider looks healthy, forever. Kept for tests that want it explicit. */
export const NOOP_HEALTH: ChainHealth = {
  isCooled: () => false,
  recordSuccess: () => {
    /* no state to clear */
  },
  recordFailure: () => {
    /* no state to record */
  },
};
