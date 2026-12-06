// Shared Invoker Commands copy controller (`command="--copy" commandfor="<id>"`).
// Uses native `command` events where supported and registers a single click
// fallback otherwise, writes via Async Clipboard API with a synchronous
// execCommand fallback for non-HTTPS previews, and announces status via the
// sibling `role="status"` live region (with VoiceOver repeat-announcement fix).

const INIT_FLAG = '__shinkiCopyInitialized';
const timers = new WeakMap<HTMLElement, number>();
let lastMessage = '';

function legacyCopy(text: string): boolean {
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = Object.assign(document.createElement('textarea'), { value: text });
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
  document.body.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } finally {
    field.remove();
    previousFocus?.focus({ preventScroll: true });
  }
}

function report(button: HTMLElement, ok: boolean): void {
  const tip = button.nextElementSibling as HTMLElement | null;
  const existing = timers.get(button);
  if (existing !== undefined) window.clearTimeout(existing);
  button.removeAttribute('data-copied');
  button.removeAttribute('data-failed');

  let message = ok
    ? (button.dataset.copiedText ?? 'Copied')
    : (button.dataset.failedText ?? 'Copy failed');
  if (message === lastMessage) message += '\u00A0';
  lastMessage = message;

  if (tip) tip.textContent = '';
  void button.offsetWidth;
  button.setAttribute(ok ? 'data-copied' : 'data-failed', '');
  if (tip) {
    requestAnimationFrame(() => {
      tip.textContent = message;
    });
  }
  timers.set(
    button,
    window.setTimeout(() => {
      button.removeAttribute('data-copied');
      button.removeAttribute('data-failed');
      if (tip) tip.textContent = '';
    }, 2000),
  );
}

async function copyTarget(button: HTMLElement, target: HTMLElement): Promise<void> {
  const raw =
    target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
      ? target.value
      : (target.dataset.copyValue ?? target.innerText ?? target.textContent ?? '').trim();
  if (!raw) return;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(raw);
    } else if (!legacyCopy(raw)) {
      throw new Error('Copy failed');
    }
    report(button, true);
  } catch {
    if (legacyCopy(raw)) {
      report(button, true);
    } else {
      report(button, false);
    }
  }
}

export function initCopyButtons(): void {
  const win = window as unknown as Record<string, unknown>;
  if (win[INIT_FLAG]) return;
  win[INIT_FLAG] = true;

  if ('CommandEvent' in window) {
    document.addEventListener(
      'command',
      (event: Event) => {
        const cmdEvent = event as Event & { command?: string; source?: HTMLElement | null };
        if (!cmdEvent.command?.startsWith('--copy')) return;
        if (cmdEvent.source && cmdEvent.target instanceof HTMLElement) {
          void copyTarget(cmdEvent.source, cmdEvent.target);
        }
      },
      true,
    );
  } else {
    document.addEventListener('click', (event: MouseEvent) => {
      if (event.defaultPrevented) return;
      const el = event.target as HTMLElement | null;
      const button = el?.closest<HTMLButtonElement>('button[command^="--copy"]');
      if (!button) return;
      const targetId = button.getAttribute('commandfor');
      const target = targetId ? document.getElementById(targetId) : null;
      if (target) void copyTarget(button, target);
    });
  }
}
