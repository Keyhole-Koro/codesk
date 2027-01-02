/** Who may show the site in a frame: the owner, in a Deck that one of their computers has named, and nobody else. */
import { beforeEach, describe, expect, it } from "@codesk/testing";
import {
  browserGet,
  browserPost,
  createDevice,
  frameSrcOf,
  ORIGIN,
  publish,
  sessionCookie,
  signedJson,
  type TestDevice,
} from "./support/helpers.ts";
import { env } from "./support/runtime.ts";

const DECK = "https://deck.example.com";
const OTHER = "https://other.example.com";
const FRAME = { "sec-fetch-dest": "iframe" };

/** The policy's word on who may frame the answer, and what the older header says of it. */
const framing = (answer: Response) => [
  /frame-ancestors ([^;]*)/.exec(answer.headers.get("content-security-policy")!)?.[1],
  answer.headers.get("x-frame-options"),
];
const NOBODY = ["'none'", "DENY"];

let owner: Awaited<ReturnType<typeof sessionCookie>>;
let laptop: TestDevice;
const named = (url: string | null, by = laptop) => signedJson(by, "POST", "/api/v1/issues/deck", { url });
beforeEach(async () => {
  await env.DB.prepare("update devices set deck = null").run();
  [owner, laptop] = [await sessionCookie("root"), await createDevice()];
  await named(DECK);
});

describe("the site in a frame", () => {
  it("stands in the owner's Decks", async () => {
    expect(framing(await browserGet("/issues", owner.cookie, FRAME))).toEqual([DECK, null]);
    await named(OTHER, await createDevice("desk"));
    expect(framing(await browserGet("/", owner.cookie, FRAME))).toEqual([`${DECK} ${OTHER}`, null]);
  });

  it("names them to nobody who does not ask from a frame", async () => {
    for (const dest of ["document", "empty"])
      expect(framing(await browserGet("/issues", owner.cookie, { "sec-fetch-dest": dest }))).toEqual(NOBODY);
    expect(framing(await browserGet("/issues", owner.cookie))).toEqual(NOBODY);
  });

  it("stands in none for somebody invited, nor once the Deck is nowhere any more", async () => {
    const { cookie } = await sessionCookie("viewer");
    expect(framing(await browserGet("/pages", cookie, { ...FRAME, referer: `${DECK}/` }))).toEqual(NOBODY);
    await named(null);
    expect(framing(await browserGet("/issues", owner.cookie, FRAME))).toEqual(NOBODY);
  });

  it("stands in none that is not behind https, where nobody would be signed in", async () => {
    await named("http://laptop.local:47300");
    expect(framing(await browserGet("/issues", owner.cookie, FRAME))).toEqual(NOBODY);
  });

  it("goes with the computer that is taken off the site", async () => {
    await browserPost(`/settings/devices/${laptop.id}/revoke`, owner.cookie, { csrf: owner.csrf });
    expect(framing(await browserGet("/issues", owner.cookie, FRAME))).toEqual(NOBODY);
  });

  it("lets somebody sign in inside the Deck that asks, and names no Deck to others", async () => {
    const from = (referer?: string) => browserGet("/auth/login", undefined, { ...FRAME, ...(referer && { referer }) });
    expect(framing(await from(`${DECK}/`))).toEqual([DECK, null]);
    for (const referer of [undefined, `${OTHER}/`, `${ORIGIN}/`, `${DECK}.example.org/`, "nowhere"])
      expect(framing(await from(referer))).toEqual(NOBODY);

    // The way there from another screen goes on saying which Deck it is, and that of anybody else says nothing.
    const sent = await browserGet("/issues", undefined, { ...FRAME, referer: `${DECK}/` });
    expect([sent.status, sent.headers.get("referrer-policy")]).toEqual([302, "origin"]);
    const other = await browserGet("/issues", undefined, { ...FRAME, referer: `${OTHER}/` });
    expect([other.status, other.headers.get("referrer-policy")]).toEqual([302, "same-origin"]);
  });
});

describe("a page in the frame of its screen", () => {
  /** What the frame of the page gets, whose screen `cookie` opens. */
  async function pageFor(cookie: string): Promise<string> {
    const { body } = await publish(laptop, { "index.html": "<h1>Tides</h1>" });
    return frameSrcOf(await browserGet(`/a/${body.id}`, cookie));
  }
  const SITE = `'self' ${ORIGIN}`;

  it("stands there inside a Deck too, for the owner", async () => {
    const src = await pageFor(owner.cookie);
    expect(framing(await browserGet(src, undefined, FRAME))[0]).toBe(`${SITE} ${DECK}`);
    expect(framing(await browserGet(src))[0]).toBe(SITE);
  });

  it("names no Deck to somebody invited", async () => {
    const src = await pageFor((await sessionCookie("viewer")).cookie);
    expect(framing(await browserGet(src, undefined, FRAME))[0]).toBe(SITE);
  });

  it("is drawn for by a frame that knows its reader by the cookie", async () => {
    const draws = "/c/!diagrams/frame.html";
    expect(framing(await browserGet(draws, owner.cookie, FRAME))[0]).toBe(`${SITE} ${DECK}`);
    expect(framing(await browserGet(draws, undefined, FRAME))[0]).toBe(SITE);
  });
});
