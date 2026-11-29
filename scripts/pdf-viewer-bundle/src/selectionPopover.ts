import { isHighlightColor, isMarkupKind, type HighlightColor, type MarkupKind } from "./annotations";

export interface RectLike {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface SelectionContext {
  quote: string;
  rect: RectLike;
}

export type SelectionAction =
  | "explain"
  | "summarize"
  | "translate-id"
  | "translate-en"
  | "custom";

export interface SelectionRequest {
  action: SelectionAction;
  quote: string;
  question?: string;
}

export function placePopover(
  rect: RectLike,
  popover: Size,
  viewport: Size,
  margin = 8,
  gap = 10,
): Point {
  const centeredX = (rect.left + rect.right - popover.width) / 2;
  const x = Math.min(
    viewport.width - popover.width - margin,
    Math.max(margin, centeredX),
  );
  const above = rect.top - popover.height - gap;
  const preferredY = above >= margin ? above : rect.bottom + gap;
  const y = Math.min(
    viewport.height - popover.height - margin,
    Math.max(margin, preferredY),
  );
  return { x: Math.round(x), y: Math.round(y) };
}

export function selectedQuote(text: string): string | null {
  return text.trim().length === 0 ? null : text;
}

export function readSelection(root: HTMLElement): SelectionContext | null {
  const selection = window.getSelection();
  if (selection === null || selection.rangeCount === 0) {
    return null;
  }
  const quote = selectedQuote(selection.toString());
  if (quote === null || !isTextLayerNode(selection.anchorNode, root) || !isTextLayerNode(selection.focusNode, root)) {
    return null;
  }

  const range = selection.getRangeAt(0);
  const rect = range.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    return null;
  }
  return {
    quote,
    rect: {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
    },
  };
}

export class SelectionPopover {
  private context: SelectionContext | null = null;
  private range: Range | null = null;
  private readonly input: HTMLInputElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly element: HTMLElement,
    private readonly onRequest: (request: SelectionRequest) => void,
    private readonly onSelect?: (quote: string) => void,
    private readonly onMarkup?: (
      kind: MarkupKind,
      range: Range,
      quote: string,
      color?: HighlightColor,
    ) => void,
  ) {
    const input = element.querySelector<HTMLInputElement>("[data-custom-question]");
    if (input === null) {
      throw new Error("Selection popover is missing its custom question input");
    }
    this.input = input;
  }

  start(): void {
    this.root.addEventListener("mouseup", this.handleSelection);
    this.root.addEventListener("keyup", this.handleSelection);
    this.element.addEventListener("click", this.handleClick);
    this.input.addEventListener("keydown", this.handleInputKeyDown);
    document.addEventListener("pointerdown", this.handleOutsidePointer);
    document.addEventListener("keydown", this.handleEscape);
    window.addEventListener("resize", this.hide);
  }

  destroy(): void {
    this.root.removeEventListener("mouseup", this.handleSelection);
    this.root.removeEventListener("keyup", this.handleSelection);
    this.element.removeEventListener("click", this.handleClick);
    this.input.removeEventListener("keydown", this.handleInputKeyDown);
    document.removeEventListener("pointerdown", this.handleOutsidePointer);
    document.removeEventListener("keydown", this.handleEscape);
    window.removeEventListener("resize", this.hide);
  }

  private readonly handleSelection = (): void => {
    requestAnimationFrame(() => {
      const context = readSelection(this.root);
      if (context === null) {
        this.hide();
        return;
      }
      this.context = context;
      // Snapshot the range: pressing a toolbar button can collapse the live
      // selection before the action reaches the annotation layer.
      const selection = window.getSelection();
      this.range =
        selection !== null && selection.rangeCount > 0
          ? selection.getRangeAt(0).cloneRange()
          : null;
      this.onSelect?.(context.quote);
      this.element.hidden = false;
      const bounds = this.element.getBoundingClientRect();
      const point = placePopover(
        context.rect,
        { width: bounds.width, height: bounds.height },
        { width: window.innerWidth, height: window.innerHeight },
      );
      this.element.style.left = `${point.x}px`;
      this.element.style.top = `${point.y}px`;
    });
  };

  private readonly handleClick = (event: Event): void => {
    const swatch = (event.target as Element).closest<HTMLButtonElement>("[data-highlight-color]");
    const color = swatch?.dataset.highlightColor;
    if (isHighlightColor(color)) {
      if (this.onMarkup !== undefined && this.range !== null && this.context !== null) {
        this.onMarkup("highlight", this.range, this.context.quote, color);
      }
      this.hide();
      window.getSelection()?.removeAllRanges();
      return;
    }
    const markup = (event.target as Element).closest<HTMLButtonElement>("[data-markup-action]");
    const kind = markup?.dataset.markupAction;
    if (isMarkupKind(kind)) {
      if (this.onMarkup !== undefined && this.range !== null && this.context !== null) {
        this.onMarkup(kind, this.range, this.context.quote);
      }
      this.hide();
      window.getSelection()?.removeAllRanges();
      return;
    }
    const button = (event.target as Element).closest<HTMLButtonElement>("[data-selection-action]");
    const action = button?.dataset.selectionAction as SelectionAction | undefined;
    if (action === undefined || action === "custom") {
      return;
    }
    this.submit(action);
  };

  private readonly handleInputKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Enter" || event.shiftKey) {
      return;
    }
    event.preventDefault();
    this.submit("custom");
  };

  private readonly handleOutsidePointer = (event: PointerEvent): void => {
    if (!this.element.contains(event.target as Node) && !this.root.contains(event.target as Node)) {
      this.hide();
    }
  };

  private readonly handleEscape = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
      this.hide();
      window.getSelection()?.removeAllRanges();
    }
  };

  private readonly hide = (): void => {
    this.element.hidden = true;
  };

  private submit(action: SelectionAction): void {
    if (this.context === null) {
      return;
    }
    const question = this.input.value.trim();
    if (action === "custom" && question.length === 0) {
      return;
    }
    this.onRequest({
      action,
      quote: this.context.quote,
      ...(action === "custom" ? { question } : {}),
    });
    this.input.value = "";
    this.hide();
  }
}

function isTextLayerNode(node: Node | null, root: HTMLElement): boolean {
  const element = node instanceof Element ? node : node?.parentElement;
  return element !== undefined
    && element !== null
    && root.contains(element)
    && element.closest(".textLayer") !== null;
}
