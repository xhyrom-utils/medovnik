export interface AppDeps {
  now: () => number;
  fetch: typeof fetch;
}

const defaultFetch: typeof fetch = (input, init) => globalThis.fetch(input, init);

export function resolveDeps(deps: Partial<AppDeps> = {}): AppDeps {
  return {
    now: deps.now ?? (() => Date.now()),
    fetch: deps.fetch ?? defaultFetch,
  };
}
