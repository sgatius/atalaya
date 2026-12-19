import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { cleanLocation, favoriteKey, Favorites, groupFavorites, locationKey, migrateFavorites, moveFavorite, pushRecent, sortFavorites, type Favorite, type Recent } from "./favorites.js";

const fav = (id: string, uses = 0, lastUsedAt?: string): Favorite => ({ id, label: id, path: "/", createdAt: "", uses, lastUsedAt });

test("cleanLocation descarta enlaces no https y campos extra", () => {
  const l = cleanLocation({ label: " A ", link: "javascript:x", path: "/x", cookie: "z" } as any);
  assert.equal(l.label, "A");
  assert.equal(l.link, undefined);
  assert.equal((l as any).cookie, undefined);
});

test("pushRecent: al principio, sin duplicados y con máximo", () => {
  let r: Recent[] = [];
  for (let i = 0; i < 20; i++) r = pushRecent(r, { label: `c${i}`, driveId: "d", path: `/c${i}` }, `t${i}`);
  assert.equal(r.length, 15);
  assert.equal(r[0].label, "c19");
  const id = r[5].id;
  r = pushRecent(r, { label: "", driveId: "d", path: "/c14" }, "z");
  assert.equal(r[0].path, "/c14");
  assert.equal(r[0].id, id);
  assert.equal(r[0].label, "c14");
  assert.equal(r.filter((x) => x.path === "/c14").length, 1);
});

test("locationKey distingue item, ruta y enlace", () => {
  assert.notEqual(locationKey({ driveId: "d", path: "/a" }), locationKey({ driveId: "d", path: "/b" }));
  assert.equal(locationKey({ driveId: "d", itemId: "i", path: "/a" }), locationKey({ driveId: "d", itemId: "i", path: "/b" }));
});

test("sortFavorites por usos y moveFavorite", () => {
  const l = [fav("a", 1, "2026-01-01"), fav("b", 5), fav("c", 1, "2026-02-01")];
  assert.deepEqual(sortFavorites(l, "uses").map((f) => f.id), ["b", "c", "a"]);
  assert.deepEqual(sortFavorites(l).map((f) => f.id), ["a", "b", "c"]);
  assert.deepEqual(moveFavorite(l, "b", -1).map((f) => f.id), ["b", "a", "c"]);
  assert.deepEqual(moveFavorite(l, "c", 1).map((f) => f.id), ["a", "b", "c"]);
});

test("Favorites persiste usos, orden y recientes sin datos de sesión", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "od-fav-"));
  const f = new Favorites(dir);
  const a = await f.add({ label: "A", path: "/a" });
  const b = await f.add({ label: "B", path: "/b" });
  await f.use(b.id);
  await f.move(b.id, -1);
  assert.deepEqual((await f.list()).map((x) => x.label), ["B", "A"]);
  assert.equal((await f.list("uses"))[0].uses, 1);
  await f.rename(a.id, "A2");
  await f.setColor(a.id, "violet");
  assert.equal((await f.list()).find((x) => x.id === a.id)?.color, "violet");
  await assert.rejects(f.setColor(a.id, "#fff;background:url(x)"), /Color no válido/);
  await f.setColor(a.id, "auto");
  assert.equal((await f.list()).find((x) => x.id === a.id)?.color, undefined);
  await f.addRecent({ label: "R", path: "/r", token: "secreto" });
  const raw = await readFile(path.join(dir, "onedrive-recents.json"), "utf8");
  assert.ok(!raw.includes("secreto"));
  assert.equal((await f.recents()).length, 1);
  await f.removeRecent();
  assert.equal((await f.recents()).length, 0);
});

test("favoriteKey: identidad por tipo y elemento", () => {
  assert.equal(favoriteKey({ kind: "site", siteUrl: "https://t.sharepoint.com/sites/A/" }), favoriteKey({ siteUrl: "https://T.sharepoint.com/sites/a" }));
  assert.notEqual(favoriteKey({ kind: "file", driveId: "d", path: "/a.docx" }), favoriteKey({ kind: "folder", driveId: "d", path: "/a.docx" }));
  assert.notEqual(favoriteKey({ kind: "file", driveId: "d", itemId: "i", path: "/a.pdf" }), favoriteKey({ kind: "file", driveId: "d", itemId: "i", path: "/b.pdf" }));
  assert.equal(favoriteKey({ kind: "team", teamId: "G1" }), favoriteKey({ kind: "team", teamId: "g1", siteUrl: "x" }));
});

test("migrateFavorites: sin tipo → carpeta/sitio, deduplica y suma usos", () => {
  const m = migrateFavorites([
    { id: "1", label: "A", driveId: "d", path: "/x", uses: 2 },
    { id: "2", label: "S", siteUrl: "https://t.sharepoint.com/sites/s", path: "/" },
    { id: "3", label: "A bis", driveId: "d", path: "/x/", uses: 3, lastUsedAt: "z" },
    { id: "4", label: "L", link: "https://t.sharepoint.com/:f:/x", path: "/" },
  ]);
  assert.deepEqual(m.map((f) => [f.id, f.kind]), [["1", "folder"], ["2", "site"], ["4", "link"]]);
  assert.equal(m[0].uses, 5);
  assert.equal(m[0].lastUsedAt, "z");
});

test("groupFavorites agrupa carpetas, archivos y lugares", () => {
  const g = groupFavorites(migrateFavorites([
    { id: "a", label: "a", path: "/a" },
    { id: "b", label: "b.xlsx", kind: "file", driveId: "d", path: "/b.xlsx" },
    { id: "c", label: "c", kind: "channel", driveId: "d", path: "/c" },
    { id: "d", label: "d", kind: "library", driveId: "e", path: "/" },
    { id: "e", label: "e", kind: "team", teamId: "t" },
  ]));
  assert.deepEqual(g.folders.map((f) => f.id), ["a"]);
  assert.deepEqual(g.files.map((f) => f.id), ["b"]);
  assert.deepEqual(g.places.map((f) => f.id), ["c", "d", "e"]);
});

test("toggle y add deduplican por identidad; cleanLocation guarda tipo y extensión", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "od-fav-"));
  const f = new Favorites(dir);
  const it = { label: "Informe.PDF", kind: "file", driveId: "d", path: "/Informe.PDF", webUrl: "https://t.sharepoint.com/x", cookie: "no" };
  assert.equal((await f.toggle(it)).favorite, true);
  await f.add(it);
  const l = await f.listWithKeys();
  assert.equal(l.length, 1);
  assert.equal(l[0].ext, "pdf");
  assert.equal(l[0].key, favoriteKey(it as any));
  assert.equal((await f.toggle(it)).favorite, false);
  assert.equal((await f.list()).length, 0);
  assert.ok(!(await readFile(path.join(dir, "onedrive-favorites.json"), "utf8")).includes("no\""));
});
