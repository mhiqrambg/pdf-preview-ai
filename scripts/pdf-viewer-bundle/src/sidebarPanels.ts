export class SidebarPanels {
  private readonly tabs: HTMLElement;
  private readonly assistantTab: HTMLButtonElement;
  private readonly notesTab: HTMLButtonElement;
  private readonly assistantPanel: HTMLElement;
  private readonly notesPanel: HTMLElement;

  constructor(private readonly root: HTMLElement) {
    this.tabs = root.querySelector<HTMLElement>("#sidebar-tabs")!;
    this.assistantTab = root.querySelector<HTMLButtonElement>("#assistant-tab")!;
    this.notesTab = root.querySelector<HTMLButtonElement>("#notes-tab")!;
    this.assistantPanel = root.querySelector<HTMLElement>("#assistant-panel")!;
    this.notesPanel = root.querySelector<HTMLElement>("#notes-panel")!;
    this.assistantTab.addEventListener("click", () => this.select(false));
    this.notesTab.addEventListener("click", () => this.select(true));
    this.tabs.addEventListener("keydown", (event) => {
      if (this.tabs.hidden || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
        return;
      }
      event.preventDefault();
      const notes = event.key === "End" ||
        (event.key !== "Home" && event.target === this.assistantTab);
      this.select(notes);
      (notes ? this.notesTab : this.assistantTab).focus();
    });
  }

  setNotesAvailable(available: boolean): void {
    this.tabs.hidden = !available;
    if (!available) {
      this.showAssistant();
    }
  }

  showAssistant(): void {
    this.select(false);
  }

  get notesFocusTarget(): HTMLElement | undefined {
    return this.notesPanel.hidden ? undefined : this.notesTab;
  }

  private select(notes: boolean): void {
    if (notes && this.tabs.hidden) {
      return;
    }
    const outgoing = notes ? this.assistantPanel : this.notesPanel;
    const moveFocus = outgoing.contains(document.activeElement);
    this.assistantPanel.hidden = notes;
    this.notesPanel.hidden = !notes;
    this.assistantTab.setAttribute("aria-selected", String(!notes));
    this.notesTab.setAttribute("aria-selected", String(notes));
    this.assistantTab.tabIndex = notes ? -1 : 0;
    this.notesTab.tabIndex = notes ? 0 : -1;
    for (const element of this.root.querySelectorAll<HTMLElement>("[data-assistant-control]")) {
      element.hidden = notes;
    }
    for (const element of this.root.querySelectorAll<HTMLElement>("[data-notes-control]")) {
      element.hidden = !notes;
    }
    if (moveFocus && !this.tabs.hidden) {
      (notes ? this.notesTab : this.assistantTab).focus();
    }
  }
}
