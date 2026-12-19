// Tests unitarios del mapeo API clásica de SharePoint → forma Graph (node --test dist/classic.test.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { altName, asGuid, classicToGraph, decodeDriveId, encodeDriveId, joinServer, linkKind, pathLit, relFromUrl, searchToGraph, viewerUrl } from "./classic.js";
import { summarize } from "./graph.js";

const O = "https://contoso-my.sharepoint.com";

test("fichero clásico → driveItem", () => {
  const i = classicToGraph({ Name: "a b.docx", ServerRelativeUrl: "/personal/u/Documents/a b.docx", Length: "12", TimeLastModified: "2026-01-01T00:00:00Z", UniqueId: "{AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE}" }, "file", O);
  assert.equal(i.id, "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
  assert.equal(i.size, 12);
  const doc = `${O}/personal/u/_layouts/15/Doc.aspx?sourcedoc=%7Baaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee%7D&action=default`;
  assert.equal(i.webUrl, doc);
  assert.equal(i.directUrl, `${O}/personal/u/Documents/a%20b.docx`);
  assert.equal(i.parentReference.path, "/personal/u/Documents");
  assert.deepEqual(summarize(i), { name: "a b.docx", type: "file", size: 12, children: undefined, mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", modified: "2026-01-01T00:00:00Z", webUrl: doc, directUrl: `${O}/personal/u/Documents/a%20b.docx` });
});

test("visor web: ejemplo real de OneDrive personal", () => {
  const G = "https://contoso-my.sharepoint.com";
  const i = classicToGraph({ Name: "epicas 2.png", ServerRelativeUrl: "/personal/ana_contoso_com/Documents/epicas 2.png" }, "file", G, "/personal/ana_contoso_com/Documents");
  assert.equal(i.webUrl, `${G}/my?id=%2Fpersonal%2Fana%5Fcontoso%5Fcom%2FDocuments%2Fepicas%202%2Epng&parent=%2Fpersonal%2Fana%5Fcontoso%5Fcom%2FDocuments`);
  assert.equal(i.directUrl, `${G}/personal/ana_contoso_com/Documents/epicas%202.png`);
  // sin raíz explícita se deduce igual
  assert.equal(viewerUrl(G, "/personal/ana_contoso_com/Documents/epicas 2.png", "file"), i.webUrl);
  assert.equal(viewerUrl(G, "/personal/ana_contoso_com/Documents/A", "folder"), `${G}/my?id=%2Fpersonal%2Fana%5Fcontoso%5Fcom%2FDocuments%2FA`);
  assert.equal(viewerUrl(G, "/personal/ana_contoso_com/Documents", "folder"), `${G}/my`);
});

test("visor web: biblioteca de sitio y búsqueda", () => {
  assert.equal(viewerUrl(O, "/sites/s/Docs/X/a.png", "file"), `${O}/sites/s/Docs/Forms/AllItems.aspx?id=%2Fsites%2Fs%2FDocs%2FX%2Fa%2Epng&parent=%2Fsites%2Fs%2FDocs%2FX`);
  assert.equal(viewerUrl(O, "/sites/s/Docs/X", "folder"), `${O}/sites/s/Docs/Forms/AllItems.aspx?id=%2Fsites%2Fs%2FDocs%2FX`);
  const g = searchToGraph({ Filename: "a.png", IsContainer: "false", Path: `${O}/sites/s/Docs/a.png` });
  assert.equal(g.webUrl, `${O}/sites/s/Docs/Forms/AllItems.aspx?id=%2Fsites%2Fs%2FDocs%2Fa%2Epng&parent=%2Fsites%2Fs%2FDocs`);
  assert.equal(g.directUrl, `${O}/sites/s/Docs/a.png`);
});

test("carpeta clásica → driveItem", () => {
  const s = summarize(classicToGraph({ Name: "X", ServerRelativeUrl: "/sites/s/Docs/X", ItemCount: 3 }, "folder", O));
  assert.equal(s.type, "folder");
  assert.equal(s.children, 3);
});

test("driveId b! ida y vuelta", () => {
  const s = "11111111-2222-3333-4444-555555555555", w = "66666666-7777-8888-9999-aaaaaaaaaaaa", l = "bbbbbbbb-cccc-dddd-eeee-ffffffffffff";
  const id = encodeDriveId(s, w, l)!;
  assert.ok(id.startsWith("b!"));
  assert.deepEqual(decodeDriveId(id), { siteId: s, webId: w, listId: l });
  assert.equal(decodeDriveId("01ABC"), null);
});

test("utilidades", () => {
  assert.equal(asGuid("01ABCDEF"), null);
  assert.equal(pathLit("/sites/x/O'Neil #1.txt"), "/sites/x/O''Neil%20%231.txt");
  assert.equal(joinServer("/p/Documents/", "/"), "/p/Documents");
  assert.equal(joinServer("/p/Documents", "/a/b"), "/p/Documents/a/b");
  assert.equal(relFromUrl(`${O}/p/Documents/a/b%20c.txt`, O, "/p/Documents"), "/a/b c.txt");
  assert.equal(relFromUrl("https://otro.sharepoint.com/p/Documents/a", O, "/p/Documents"), null);
  assert.equal(linkKind("edit", "organization"), 3);
  assert.equal(linkKind("view", "anonymous"), 4);
  assert.equal(altName("a.txt", 2), "a 2.txt");
  assert.equal(searchToGraph({ Filename: "x.pdf", Size: "5", IsContainer: "false", Path: `${O}/x.pdf` }).file.mimeType, "application/pdf");
  assert.ok(searchToGraph({ Title: "F", IsContainer: "true" }).folder);
});
