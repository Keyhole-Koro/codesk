import { on } from "../dom.browser.ts";

/**
 * The site inside the owner's Agent Deck (accounts/decks.ts), which has a line above us with the way back. The Deck asks
 * once our window has loaded, and hears then which screen stands here, and again with each other one. That answer tells it
 * too that we are there: what a browser does not show in a frame says nothing.
 *
 * Nobody but such a Deck gets to frame us, so who asks from around us is one.
 */
const ASKS = "codesk:in-deck";
let deck: string | undefined;

/**
 * How many steps the history of the browser has made inside this frame. With one press the Deck leads back over all of
 * them, and cannot count them itself. A browser that does not tell leaves it at going back one by one.
 */
const { navigation: walked } = window as { navigation?: EventTarget & { currentEntry: { index: number } | null } };
const steps = (): number | null => walked?.currentEntry?.index ?? null;

function tell(): void {
  if (!deck) return;
  const at = { type: "codesk:at", path: location.pathname + location.search, title: document.title, steps: steps() };
  parent.postMessage(at, deck);
}

if (parent !== window) {
  addEventListener("message", ({ source, origin, data }) => {
    if (source !== parent || (data as { type?: unknown } | null)?.type !== ASKS) return;
    deck = origin;
    tell();
  });
  document.addEventListener("turned", tell);
  for (const moved of ["popstate", "hashchange"]) addEventListener(moved, tell);
  walked?.addEventListener("currententrychange", tell);

  // A conversation, or the way to begin one, is in the Deck around us, and not in a second one.
  on("click", "a[href]", (link: HTMLAnchorElement, event) => {
    if (link.origin !== deck || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    parent.postMessage({ type: "codesk:open", hash: link.hash }, deck);
  });
}
