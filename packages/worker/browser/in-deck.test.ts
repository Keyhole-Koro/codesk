/** The site inside the owner's Agent Deck: in a frame of another host of the same domain, which has the way back. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from "@codesk/testing";
import type { BrowserContext, FrameLocator, Page } from "playwright";
import { expect as playwrightExpect } from "playwright/test";
import { createInvite } from "../src/accounts/invites.ts";
import { signedJson } from "../test/support/helpers.ts";
import { env, siteAt } from "../test/support/runtime.ts";
import { answerLikeCdn } from "./cdn.ts";
import { agent, issue, type Person, person, published } from "./seed.ts";
import { BEFORE, inChromium, NOW, openTwoHosts, type TwoHosts } from "./two-hosts.ts";

const expect = playwrightExpect.configure({ timeout: 20_000 });
const SITE = `https://${NOW}`;
const DECK = `https://${BEFORE}`;

/** As much of a Deck as it takes: it opens an address in a frame, asks who is there, and keeps what it hears. */
const A_DECK = `<!doctype html><script>
  const heard = [];
  addEventListener("message", ({ origin, data }) => origin === "${SITE}" && heard.push(data));
  function show(address) {
    const frame = document.createElement("iframe");
    Object.assign(frame, { src: address, width: 390, height: 700, referrerPolicy: "origin", allow: "publickey-credentials-get" });
    frame.onload = () => frame.contentWindow.postMessage({ type: "codesk:in-deck" }, "${SITE}");
    document.body.replaceChildren(frame);
  }
</script><body></body>`;

interface Heard {
  type: string;
  path?: string;
  title?: string;
  steps?: number;
  hash?: string;
}

let hosts: TwoHosts;
let window: BrowserContext;
let mika: Person;
let tides: string;
let crane: string;

beforeAll(async () => {
  if (inChromium.skip) return;
  hosts = await openTwoHosts(({ url }) =>
    url.startsWith(DECK) ? new Response(A_DECK, { headers: { "content-type": "text/html" } }) : undefined,
  );
  siteAt(NOW, "", "https");
  mika = await person("Mika", "root");
  tides = await published("Tides", "# Tides\n\nHigh water is at noon.", { project: "Harbor" });
  crane = await issue("Mend the crane", { body: "```mermaid\nflowchart LR\n  cart --> mail\n```" });
  await signedJson(await agent(), "POST", "/api/v1/issues/deck", { url: DECK });
});
afterAll(() => hosts?.close());
beforeEach(() => {
  if (!inChromium.skip) siteAt(NOW, "", "https");
});
afterEach(() => window?.close());

async function deck(
  path: string,
  who?: Person,
): Promise<{ page: Page; inside: FrameLocator; last: () => Promise<Heard> }> {
  window = await hosts.browser.newContext({ ignoreHTTPSErrors: true, reducedMotion: "reduce" });
  await window.route(({ origin, protocol }) => ![SITE, DECK].includes(origin) && protocol !== "blob:", answerLikeCdn);
  if (who) {
    const [name, value] = who.cookie.split("=") as [string, string];
    await window.addCookies([
      { name, value, domain: NOW, path: "/", httpOnly: true, secure: true, sameSite: "Strict" },
    ]);
  }
  const page = await window.newPage();
  await page.goto(`${DECK}/`);
  await page.evaluate(`show(${JSON.stringify(SITE + path)})`);
  return {
    page,
    inside: page.frameLocator("iframe"),
    last: () => page.evaluate("heard.at(-1)") as Promise<Heard>,
  };
}

describe("the site inside a Deck", inChromium, () => {
  it("shows a page with what is in it, and says which screen that is", async () => {
    const { inside, last } = await deck(tides, mika);
    await expect(inside.frameLocator("iframe").first().getByText("High water is at noon.")).toBeVisible();
    await expect.poll(last).toMatchObject({ type: "codesk:at", path: tides, steps: 0 });
    expect((await last()).title).toContain("Tides");
  });

  it("draws the diagrams of an issue", async () => {
    const { inside } = await deck(`/issues/${crane}`, mika);
    await expect(
      inside.locator(".diagram img, .diagram svg, img[src^='blob:'], img[src^='data:image/svg']").first(),
    ).toBeVisible();
  });

  it("counts the steps that are made in it, forth and back", async () => {
    const { page, inside, last } = await deck("/issues", mika);
    await inside.getByRole("link", { name: "Mend the crane" }).first().click();
    await expect.poll(last).toMatchObject({ path: expect.stringContaining(crane), steps: 1 });
    await page.evaluate("history.back()");
    await expect.poll(last).toMatchObject({ path: "/issues", steps: 0 });
  });

  it("leads into the Deck that is around it, and opens no second one", async () => {
    const { page, inside, last } = await deck(`/issues/${crane}`, mika);
    await inside.getByRole("link", { name: "Start in Agent Deck" }).first().click();
    await expect.poll(last).toEqual({ type: "codesk:open", hash: `#s=new&issue=${crane}` });
    expect(window.pages()).toHaveLength(1);
    expect(page.url()).toBe(`${DECK}/`);
  });

  it("is where its owner signs in too, with the passkey, and then goes on to what they wanted", async () => {
    const { page, inside, last } = await deck("/auth/login");
    const devtools = await window.newCDPSession(page);
    await devtools.send("WebAuthn.enable");
    await devtools.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    await page.goto(`${SITE}/invite/${await createInvite(env.DB, "root", null)}`);
    await page.getByRole("textbox", { name: "Your name" }).fill("Robin");
    await page.getByRole("button", { name: "Create a passkey", exact: true }).click();
    await expect(page).toHaveURL(`${SITE}/`);
    await window.clearCookies();

    await page.goto(`${DECK}/`);
    await page.evaluate(`show(${JSON.stringify(SITE + tides)})`);
    await expect.poll(last).toMatchObject({ type: "codesk:at", path: expect.stringMatching(/^\/auth\/login/) });
    await inside.getByRole("button", { name: "Sign in with a passkey" }).click();
    await expect(inside.frameLocator("iframe").first().getByText("High water is at noon.")).toBeVisible();
    await expect.poll(last).toMatchObject({ type: "codesk:at", path: tides });
  });
});
