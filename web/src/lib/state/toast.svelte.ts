export interface Toast {
  id: number;
  message: string;
  undo?: () => void;
  tone: "info" | "error";
}

class Toasts {
  list = $state<Toast[]>([]);
  private nextId = 0;

  show(message: string, options: { undo?: () => void; tone?: Toast["tone"]; duration?: number } = {}) {
    const toast: Toast = { id: this.nextId++, message, undo: options.undo, tone: options.tone ?? "info" };
    // One at a time: a new action's undo replaces the old one.
    this.list = [toast];
    setTimeout(() => this.dismiss(toast.id), options.duration ?? (options.undo ? 8000 : 4000));
  }

  dismiss(id: number) {
    this.list = this.list.filter((t) => t.id !== id);
  }
}

export const toasts = new Toasts();
