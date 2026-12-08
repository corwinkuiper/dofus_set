import type { Language } from "$lib/data/types";
import { migrateLegacy, newBuild, newId, sanitiseBuild, type Build } from "./build";

const STORE_KEY = "dofus-set:builds:v1";
const SETTINGS_KEY = "dofus-set:settings:v1";

export interface Settings {
  language: Language;
  iterations: number;
  temperature: number;
  /** Keep starting new runs until stopped, keeping the best result. */
  keepSearching: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  language: "en",
  iterations: 10_000_000,
  temperature: 10_000_000,
  keepSearching: false,
};

function read(key: string): unknown {
  try {
    const text = localStorage.getItem(key);
    return text ? JSON.parse(text) : undefined;
  } catch {
    return undefined;
  }
}

function loadBuilds(): { builds: Build[]; activeId: string } {
  const stored = read(STORE_KEY) as { builds?: unknown[]; activeId?: string } | undefined;
  if (stored && Array.isArray(stored.builds) && stored.builds.length > 0) {
    const builds = stored.builds.map((b) => sanitiseBuild(b));
    const activeId = builds.some((b) => b.id === stored.activeId) ? stored.activeId! : builds[0].id;
    return { builds, activeId };
  }
  const legacy = migrateLegacy(read("optimise"));
  const first = legacy ?? newBuild("My build");
  return { builds: [first], activeId: first.id };
}

function loadSettings(): Settings {
  const stored = read(SETTINGS_KEY) as Partial<Settings> | undefined;
  const legacy = read("optimise_settings") as
    | { numberOfIterations?: number; initialTemperature?: number; continuous?: boolean }
    | undefined;
  const legacyLang = (read("lang") as { lang?: Language } | undefined)?.lang;
  const s = { ...DEFAULT_SETTINGS };
  if (legacy && !stored) {
    s.iterations = legacy.numberOfIterations ?? s.iterations;
    s.temperature = legacy.initialTemperature ?? s.temperature;
    s.keepSearching = legacy.continuous ?? s.keepSearching;
    s.language = legacyLang === "fr" ? "fr" : "en";
  }
  if (stored) {
    if (stored.language === "en" || stored.language === "fr") s.language = stored.language;
    if (typeof stored.iterations === "number" && stored.iterations > 0) s.iterations = stored.iterations;
    if (typeof stored.temperature === "number" && stored.temperature > 0) s.temperature = stored.temperature;
    if (typeof stored.keepSearching === "boolean") s.keepSearching = stored.keepSearching;
  }
  return s;
}

class Store {
  builds = $state<Build[]>([]);
  activeId = $state("");
  settings = $state<Settings>({ ...DEFAULT_SETTINGS });

  active = $derived(this.builds.find((b) => b.id === this.activeId) ?? this.builds[0]);

  constructor() {
    if (typeof localStorage === "undefined") {
      const b = newBuild("My build");
      this.builds = [b];
      this.activeId = b.id;
      return;
    }
    const { builds, activeId } = loadBuilds();
    this.builds = builds;
    this.activeId = activeId;
    this.settings = loadSettings();

    $effect.root(() => {
      $effect(() => {
        const data = JSON.stringify({ builds: this.builds, activeId: this.activeId });
        save(STORE_KEY, data);
      });
      $effect(() => {
        save(SETTINGS_KEY, JSON.stringify(this.settings));
      });
    });
  }

  select(id: string) {
    this.activeId = id;
  }

  add(build: Build) {
    this.builds.push(build);
    this.activeId = build.id;
  }

  create() {
    this.add(newBuild(this.uniqueName("New build")));
  }

  duplicate() {
    const copy = sanitiseBuild($state.snapshot(this.active), false);
    copy.name = this.uniqueName(`${this.active.name} (copy)`);
    this.add(copy);
  }

  /** Removes the active build and returns a function that puts it back. */
  removeActive(): () => void {
    const index = this.builds.findIndex((b) => b.id === this.activeId);
    const [removed] = this.builds.splice(index, 1);
    if (this.builds.length === 0) this.builds.push(newBuild("My build"));
    this.activeId = this.builds[Math.min(index, this.builds.length - 1)].id;
    return () => {
      this.builds.splice(index, 0, removed);
      this.activeId = removed.id;
    };
  }

  /** Replaces the active build's contents, keeping its id and name. */
  resetActive(): () => void {
    const before = $state.snapshot(this.active);
    const fresh = newBuild(before.name);
    fresh.id = before.id;
    this.replace(fresh);
    return () => this.replace(before);
  }

  private replace(build: Build) {
    const index = this.builds.findIndex((b) => b.id === build.id);
    if (index >= 0) this.builds[index] = build;
  }

  uniqueName(base: string) {
    const names = new Set(this.builds.map((b) => b.name));
    if (!names.has(base)) return base;
    for (let i = 2; ; i++) if (!names.has(`${base} ${i}`)) return `${base} ${i}`;
  }
}

let saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
function save(key: string, data: string) {
  clearTimeout(saveTimers.get(key));
  saveTimers.set(
    key,
    setTimeout(() => {
      try {
        localStorage.setItem(key, data);
      } catch {
        // Storage full or blocked: the page still works, it just won't remember.
      }
    }, 250)
  );
}

export const store = new Store();
export { newId };
