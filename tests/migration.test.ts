import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";
/** The tables as they were before workspaces, reduced to the parts the upgrade touches. */
const now = fs.readFileSync("db/schema.sql", "utf8"), cut = now.indexOf("-- Workspaces."), end = now.indexOf("-- Row level security with no policies");
const before = now.slice(0, cut).replace(",'viewer','user')", ",'viewer')").replace("  normalized text not null,\n  aliases", "  normalized text not null unique,\n  aliases").replace(/\r\n/g, "\n") + "create unique index suppliers_domain_key on suppliers(domain) where domain is not null;";
it("upgrades an existing database without losing or exposing anything, and can run again", async () => {
  expect(cut).toBeGreaterThan(0); expect(end).toBeGreaterThan(cut); const db = new PGlite();
  await db.exec(before); await db.exec("insert into users(email,name,password_hash,role) values('a@x.com','A','h','admin'); insert into suppliers(name,domain) values('Old','old.com'); insert into wanted_brands(name,normalized) values('Bosch','bosch');");
  await expect(db.exec("insert into users(email,name,password_hash,role) values('u@x.com','U','h','user')")).rejects.toThrow();
  await db.exec(now); await db.exec(now);
  expect((await db.query("select role,active,approval from users")).rows).toEqual([{ role: "admin", active: true, approval: "APPROVED" }]);
  expect((await db.query("select s.name,s.workspace sw,w.workspace ww from suppliers s,wanted_brands w")).rows).toEqual([{ name: "Old", sw: null, ww: null }]);
  const u = (await db.query<{ id: string }>("insert into users(email,name,password_hash,role) values('u@x.com','U','h','user') returning id")).rows[0].id;
  await db.query("insert into suppliers(name,domain,workspace) values('Old','old.com',$1)", [u]); await db.query("insert into wanted_brands(name,normalized,workspace) values('Bosch','bosch',$1)", [u]);
  await expect(db.query("insert into suppliers(name,domain) values('Old','old.com')")).rejects.toThrow(/unique/); await expect(db.query("insert into wanted_brands(name,normalized) values('Bosch','bosch')")).rejects.toThrow(/unique/);
  await db.close();
});
