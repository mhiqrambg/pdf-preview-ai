type ViewId = "assistant" | "notes" | "extracts" | "info";

interface Tab {
  id: ViewId;
  tab: HTMLButtonElement;
  panel: HTMLElement;
}

// One tab bar drives every right-panel view. Notes stay unavailable until the
// document has an identity; Extracts and Info are always safe to show.
export class SidebarPanels {
  private readonly tabs: HTMLElement;
  private readonly views: Tab[];
  private active: ViewId = "assistant";

  constructor(private readonly root: HTMLElement) {
    this.tabs = root.querySelector<HTMLElement>("#sidebar-tabs")!;
    this.views = [
      ["assistant", "assistant-tab", "assistant-panel"],
      ["notes", "notes-tab", "notes-panel"],
      ["extracts", "extracts-tab", "extracts-panel"],
      ["info", "info-tab", "info-panel"],
    ].map(([id, tabId, panelId]) => ({
      id: id as ViewId,
      tab: root.querySelector<HTMLButtonElement>(`#${tabId}`)!,
      panel: root.querySelector<HTMLElement>(`#${panelId}`)!,
    }));
    for (const view of this.views) {
      view.tab.addEventListener("click", () => this.select(view.id));
    }
    this.tabs.addEventListener("keydown", (event) => {
      if (this.tabs.hidden || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
        return;
      }
      event.preventDefault();
      const enabled = this.views.filter((view) => !view.tab.hidden);
      const index = enabled.findIndex((view) => view.tab === event.target);
      const next = event.key === "Home"
        ? 0
        : event.key === "End"
          ? enabled.length - 1
          : (index + (event.key === "ArrowRight" ? 1 : -1) + enabled.length) % enabled.length;
      const target = enabled[next];
      if (target !== undefined) {
        this.select(target.id);
        target.tab.focus();
      }
    });
  }

  setNotesAvailable(available: boolean): void {
    const notes = this.views.find((view) => view.id === "notes")!;
    notes.tab.hidden = !available;
    this.tabs.hidden = !available;
    if (!available) {
      this.select("assistant");
    }
  }

  showAssistant(): void {
    this.select("assistant");
  }

  showNotes(): void {
    const notes = this.views.find((view) => view.id === "notes")!;
    if (!notes.tab.hidden) {
      this.select("notes");
    }
  }

  get notesFocusTarget(): HTMLElement | undefined {
    const notes = this.views.find((view) => view.id === "notes")!;
    if (this.active === "notes" && !notes.panel.hidden) {
      return notes.tab;
    }
    return undefined;
  }

  private select(id: ViewId): void {
    const target = this.views.find((view) => view.id === id);
    if (target === undefined || target.tab.hidden) {
      return;
    }
    const outgoing = this.views.find((view) => view.id === this.active);
    const moveFocus = outgoing !== undefined && outgoing.panel.contains(document.activeElement);
    this.active = id;
    for (const view of this.views) {
      const active = view.id === id;
      view.panel.hidden = !active;
      view.tab.setAttribute("aria-selected", String(active));
      view.tab.tabIndex = active ? 0 : -1;
    }
    for (const element of this.root.querySelectorAll<HTMLElement>("[data-assistant-control]")) {
      element.hidden = id !== "assistant";
    }
    for (const element of this.root.querySelectorAll<HTMLElement>("[data-notes-control]")) {
      element.hidden = id !== "notes";
    }
    if (moveFocus) {
      target.tab.focus();
    }
  }
}
