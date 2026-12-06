/**
 * The keyboard stays in the shell's own controls while a person types into them (MT-08, AJ-49).
 *
 * A page's frame may call `focus()` at any moment, with no user activation, and browsers let it
 * take the keyboard from the shell's document even past a modal dialog or `inert` (the advisory's
 * observation in Chromium). Two measures hold it while a trusted dialog is open:
 * - the page's frames take no layout (`display: none` under `[data-mostra-holding]`): a document
 *   nothing renders has no element that can take focus (a frame only made invisible still takes it
 *   in Chromium);
 * - should focus leave the shell's document for a frame anyway, it is put back on the control the
 *   person was in, at once.
 *
 * A popover that leaves the page in view (the viewer's name) hides no frame, and a person may
 * click into the page while it is open: the popover closes when the keyboard leaves it for a frame,
 * so nothing typed after goes where the person didn't look.
 */

/** Whatever the shell's document can focus in a dialog, in tab order. */
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** How many holds hide the frames now: dialogs can open over each other. */
let hiding = 0;

/**
 * Holds the keyboard in `container` until the returned function is called: with `hideFrames`, the
 * page's frames are hidden meanwhile too; with `onLeave`, the keyboard leaving for a frame calls it.
 */
export function holdFocus(
  container: HTMLElement,
  options: {
    readonly hideFrames: boolean;
    /** Called, in place of putting focus back, when the keyboard left for a frame. */
    readonly onLeave?: () => void;
  },
): () => void {
  const root = document.documentElement;
  // Frames made inert for this hold, so its release gives back only what it took.
  const inerted: HTMLIFrameElement[] = [];
  if (options.hideFrames) {
    hiding += 1;
    root.setAttribute("data-mostra-holding", "");
    // Inert as well as laid out by no one: WebKit lets an unrendered frame take the keyboard.
    for (const frame of document.querySelectorAll("iframe")) {
      if (frame.inert) continue;
      frame.inert = true;
      inerted.push(frame);
    }
  }
  let last: HTMLElement | null =
    document.activeElement instanceof HTMLElement && container.contains(document.activeElement)
      ? document.activeElement
      : null;
  const back = (): void => {
    const target =
      last !== null && container.isConnected && container.contains(last)
        ? last
        : container.querySelector<HTMLElement>(FOCUSABLE);
    target?.focus({ preventScroll: true });
  };
  const onFocusIn = (event: FocusEvent): void => {
    if (event.target instanceof HTMLElement && container.contains(event.target)) {
      last = event.target;
    }
  };
  // Focus moving into a frame leaves the frame element active; a person switching to another
  // window leaves the shell's own element active, and is left alone. The check runs as a microtask
  // of the focus change itself, before the browser delivers the next key: a key typed while a
  // task of the page's held the focus would otherwise land in the page, or nowhere (WebKit).
  const check = (): void => {
    queueMicrotask(() => {
      if (!(document.activeElement instanceof HTMLIFrameElement)) return;
      if (options.onLeave) options.onLeave();
      else back();
    });
  };
  document.addEventListener("focusin", onFocusIn, true);
  document.addEventListener("focusout", check, true);
  window.addEventListener("blur", check);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    document.removeEventListener("focusin", onFocusIn, true);
    document.removeEventListener("focusout", check, true);
    window.removeEventListener("blur", check);
    if (options.hideFrames) {
      hiding = Math.max(0, hiding - 1);
      if (hiding === 0) root.removeAttribute("data-mostra-holding");
      for (const frame of inerted) frame.inert = false;
    }
  };
}
