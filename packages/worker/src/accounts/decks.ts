/**
 * The site inside Agent Deck: the owner's Deck opens our screens in a frame, so that the way back from a page leads to the
 * conversation that it came from. No other site may frame them, as whoever does could have the reader press what they do
 * not see. So the owner alone may, in a Deck that one of their computers has named (`codesk issue deck`).
 */
import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../core/app.ts";
import { all, type Sql, sql } from "../core/sql.ts";

/** A Deck on this page's way, behind https: our cookie goes to no other. It stands in a header, and so is read strictly. */
const CAN_FRAME = /^https:\/\/[a-z0-9.-]+(?::\d+)?$/;

const framing = (where: Sql): Sql<{ deck: string }> =>
  sql`select distinct deck from devices where deck is not null and revoked_at is null and ${where} order by deck`;
const namedBy = async (db: D1Database, where: Sql): Promise<string[]> =>
  (await all(db, framing(where))).map(({ deck }) => deck).filter((deck) => CAN_FRAME.test(deck));

/** The Decks in which this user may have the site open: none for whoever is not the owner. */
export const decksOf = (db: D1Database, userId: string): Promise<string[]> =>
  namedBy(db, sql`exists (select 1 from users where id = ${userId} and role = 'root')`);

/** Whether a frame asks. All others are told nothing of any Deck, and the database is not asked. */
export const isFramed = (dest: string | undefined): boolean => dest === "iframe";

/**
 * Says who may frame this screen, for `pageSecurity`. Of whoever has to sign in first nobody knows who they are: the
 * screen for that stands in the Deck that asks for it, when it is one of the owner's, and the answer names no other one.
 */
export const inDeck: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  if (!isFramed(c.req.header("sec-fetch-dest"))) return;
  const { db } = c.var.work;
  const { viewer } = c.var as Partial<AppEnv["Variables"]>;
  if (viewer) return c.set("framedBy", await decksOf(db, viewer.userId));
  const asks = URL.parse(c.req.header("referer") ?? "")?.origin;
  const isSentToSignIn = c.res.status === 302 || c.req.path === "/auth/login";
  if (asks && isSentToSignIn) c.set("framedBy", await namedBy(db, sql`deck = ${asks}`));
};
