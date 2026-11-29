import type { LibraryTab } from "./settings";

interface View {
  id: LibraryTab;
  tab: HTMLButtonElement;
  panel: HTMLElement;
}

// Library, Pages and Outline share one compact segmented control.
export class LibraryNav {
  private readonly tabs: HTMLElement;
  private readonly views: View[];
  private active: LibraryTab;

  constructor(
    root: HTMLElement,
    initial: LibraryTab,
    private readonly onChange: (tab: LibraryTab) => void,
  ) {
    this.tabs = root.querySelector<HTMLElement>("#library-tabs")!;
    this.views = ([
      ["library", "library-tab", "library-view"],
      ["pages", "pages-tab", "pages-view"],
      ["outline", "outline-tab", "outline-view"],
    ] as const).map(([id, tabId, panelId]) => ({
      id,
      tab: root.querySelector<HTMLButtonElement>(`#${tabId}`)!,
      panel: root.querySelector<HTMLElement>(`#${panelId}`)!,
    }));
    for (const view of this.views) {
      view.tab.addEventListener("click", () => this.select(view.id));
    }
    this.tabs.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
        return;
      }
      event.preventDefault();
      const index = this.views.findIndex((view) => view.tab === event.target);
      const next = event.key === "Home"
        ? 0
        : event.key === "End"
          ? this.views.length - 1
          : (index + (event.key === "ArrowRight" ? 1 : -1) + this.views.length) % this.views.length;
      const target = this.views[next];
      if (target !== undefined) {
        this.select(target.id);
        target.tab.focus();
      }
    });
    this.active = initial;
    this.apply(initial);
  }

  get selected(): LibraryTab {
    return this.active;
  }

  select(tab: LibraryTab): void {
    if (tab === this.active) {
      return;
    }
    this.active = tab;
    this.apply(tab);
    this.onChange(tab);
  }

  private apply(tab: LibraryTab): void {
    for (const view of this.views) {
      const active = view.id === tab;
      view.panel.hidden = !active;
      view.tab.setAttribute("aria-selected", String(active));
      view.tab.tabIndex = active ? 0 : -1;
    }
  }
}
