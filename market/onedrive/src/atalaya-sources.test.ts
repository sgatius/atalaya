import { test } from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { AtalayaSources, safeName, MANIFEST, type Remote } from "./atalaya-sources.js";

// Doble de OneDrive: árbol en memoria { "/ruta": {type, size, eTag, data} }
function fake(tree: Record<string, { type: "file" | "folder"; eTag?: string; data?: string; size?: number }>): Remote & { tree: typeof tree; downloads: number } {
  const r: any = {
    tree,
    downloads: 0,
    async info(p: string) {
      const n = tree[p];
      if (!n) throw Object.assign(new Error("itemNotFound (404)"), { status: 404 });
      return { name: path.posix.basename(p) || "root", type: n.type, size: n.size ?? n.data?.length, eTag: n.eTag, webUrl: `https://t.sharepoint.com${p}` };
    },
    async list(p: string) {
      const pre = p === "/" ? "/" : p + "/";
      return Object.keys(tree)
        .filter((k) => k.startsWith(pre) && k !== p && !k.slice(pre.length).includes("/"))
        .map((k) => ({ name: k.slice(pre.length), type: tree[k].type, size: tree[k].size ?? tree[k].data?.length, eTag: tree[k].eTag, webUrl: `https://t.sharepoint.com${k}` }));
    },
    async download(p: string) {
      r.downloads++;
      return { bytes: Buffer.from(tree[p].data || ""), name: path.posix.basename(p), mime: "application/octet-stream" };
    },
  };
  return r;
}
const tmpRoot = () => fs.mkdtemp(path.join(os.tmpdir(), "od-src-"));

test("safeName: evita nombres ocultos, separadores y reservados", () => {
  assert.equal(safeName(".env"), "_env");
  assert.equal(safeName("~$doc.docx"), "_doc.docx");
  assert.equal(safeName("a/b:c?.txt"), "a_b_c_.txt");
  assert.equal(safeName(".."), "_");
});

test("add: copia carpeta recursiva, salta >límite y registra origen en manifiesto oculto", async () => {
  const root = await tmpRoot();
  const od = fake({
    "/Docs": { type: "folder" },
    "/Docs/a.md": { type: "file", eTag: "1", data: "hola" },
    "/Docs/sub": { type: "folder" },
    "/Docs/sub/b.pdf": { type: "file", eTag: "1", data: "%PDF" },
    "/Docs/big.bin": { type: "file", eTag: "1", data: "x".repeat(20) },
  });
  const ns = new AtalayaSources(root, od, 10);
  const rep = await ns.add("/Docs", { driveId: "d1" });
  assert.deepEqual(rep.added.sort(), ["sources/onedrive/Docs/a.md", "sources/onedrive/Docs/sub/b.pdf"]);
  assert.equal(rep.skipped.length, 1);
  assert.equal(await fs.readFile(path.join(root, "sources/onedrive/Docs/sub/b.pdf"), "utf8"), "%PDF");
  const m = JSON.parse(await fs.readFile(path.join(root, "sources/onedrive", MANIFEST), "utf8"));
  assert.equal(m.files["Docs/a.md"].origin.driveId, "d1");
  assert.equal(m.files["Docs/a.md"].origin.path, "/Docs/a.md");
  assert.equal(m.files["Docs/a.md"].version, "1");
  assert.ok(m.files["Docs/a.md"].webUrl);
  // sin temporales sueltos fuera de .tmp
  const tmp = await fs.readdir(path.join(root, "sources/.tmp"));
  assert.equal(tmp.length, 0);
});

test("update: solo descarga lo cambiado y avisa de lo borrado sin borrar en Atalaya", async () => {
  const root = await tmpRoot();
  const od = fake({
    "/Docs": { type: "folder" },
    "/Docs/a.md": { type: "file", eTag: "1", data: "v1" },
    "/Docs/c.md": { type: "file", eTag: "1", data: "c" },
  });
  const ns = new AtalayaSources(root, od);
  await ns.add("/Docs");
  assert.equal(od.downloads, 2);
  od.tree["/Docs/a.md"] = { type: "file", eTag: "2", data: "v2" };
  delete od.tree["/Docs/c.md"];
  od.tree["/Docs/n.md"] = { type: "file", eTag: "1", data: "nuevo" };
  const [rep] = await ns.update();
  assert.deepEqual(rep.updated, ["sources/onedrive/Docs/a.md"]);
  assert.deepEqual(rep.added, ["sources/onedrive/Docs/n.md"]);
  assert.deepEqual(rep.deletedRemote, ["sources/onedrive/Docs/c.md"]);
  assert.equal(od.downloads, 4);
  assert.equal(await fs.readFile(path.join(root, "sources/onedrive/Docs/a.md"), "utf8"), "v2");
  assert.equal(await fs.readFile(path.join(root, "sources/onedrive/Docs/c.md"), "utf8"), "c");
  const [rep2] = await ns.update("sources/onedrive/Docs/a.md");
  assert.equal(rep2.unchanged, 2);
  assert.equal(od.downloads, 4);
});

test("add: un fichero suelto; mismo nombre de otro origen no pisa; repetir = actualizar", async () => {
  const root = await tmpRoot();
  const od = fake({ "/x/r.docx": { type: "file", eTag: "1", data: "A" }, "/y/r.docx": { type: "file", eTag: "1", data: "B" } });
  const ns = new AtalayaSources(root, od);
  await ns.add("/x/r.docx");
  const r2 = await ns.add("/y/r.docx");
  assert.deepEqual(r2.added, ["sources/onedrive/r (2).docx"]);
  const r3 = await ns.add("/x/r.docx");
  assert.equal(r3.unchanged, 1);
  assert.equal((await ns.linked()).length, 2);
  delete od.tree["/x/r.docx"];
  const reps = await ns.update("r.docx");
  assert.deepEqual(reps[0].deletedRemote, ["sources/onedrive/r.docx"]);
  await assert.rejects(ns.update("otro"));
});
