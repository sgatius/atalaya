// Tests de la vista previa (node --test dist/preview.test.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { textFormat, textSourceUrls, textViewerUrl, downloadBlockedMessage, embedViewUrl, extOf, getPreviewUrl, previewKind, previewMethod, webOfServerPath } from "./preview.js";

const O = "https://contoso-my.sharepoint.com";
const G = "{AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE}";

test("tipo por extensión y mime", () => {
  assert.equal(extOf("a.b.PNG"), "png");
  assert.equal(extOf("sinext"), "");
  assert.equal(previewKind("foto.JPG"), "image");
  assert.equal(previewKind("notas.md"), "text");
  assert.equal(previewKind("datos.csv"), "text");
  assert.equal(previewKind("x.pdf"), "pdf");
  assert.equal(previewKind("x.xlsx"), "office");
  assert.equal(previewKind("x.mp4"), "video");
  assert.equal(previewKind("x.zip"), "none");
  assert.equal(previewKind("blob", "image/png"), "image");
  assert.equal(previewKind("blob", "application/json"), "text");
  assert.equal(previewKind("blob", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"), "office");
});

test("método por tipo", () => {
  assert.equal(previewMethod("image"), "thumbnail");
  assert.equal(previewMethod("text"), "text");
  assert.equal(previewMethod("pdf"), "embed");
  assert.equal(previewMethod("office"), "embed");
  assert.equal(previewMethod("video"), "card");
  assert.equal(previewMethod("none"), "card");
});

test("URLs de visor embebido y miniatura", () => {
  assert.equal(webOfServerPath("/personal/u_contoso_com/Documents/a.pdf"), "/personal/u_contoso_com");
  assert.equal(webOfServerPath("/Shared Documents/a.pdf"), "");
  assert.equal(embedViewUrl(O, "/personal/u/Documents/a b.docx", G), `${O}/personal/u/_layouts/15/Doc.aspx?sourcedoc=%7Baaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee%7D&action=embedview`);
  assert.equal(embedViewUrl(O, "/personal/u/Documents/a.docx", "no-guid"), undefined);
  assert.equal(embedViewUrl("https://evil.com", "/personal/u/Documents/a.docx", G), undefined);
  assert.equal(getPreviewUrl(O + "/personal/u/", `${O}/personal/u/Documents/a b.png`), `${O}/personal/u/_layouts/15/getpreview.ashx?path=${encodeURIComponent(`${O}/personal/u/Documents/a b.png`)}&resolution=3`);
});

test("mensaje de descarga bloqueada", () => {
  assert.match(downloadBlockedMessage("https://x/my?id=1"), /bloqueada por la política.*https:\/\/x\/my\?id=1/);
  assert.doesNotMatch(downloadBlockedMessage(), /undefined/);
});

test("md/txt: tipo text, método text y formato", () => {
  for (const n of ["a.md", "A.MARKDOWN", "b.txt"]) {
    assert.equal(previewKind(n), "text");
    assert.equal(previewMethod(previewKind(n)), "text");
  }
  assert.equal(previewKind("a.md", "application/octet-stream"), "text");
  assert.equal(textFormat("a.md"), "markdown");
  assert.equal(textFormat("a.Markdown"), "markdown");
  assert.equal(textFormat("b.txt"), "plain");
});

test("vías de lectura de texto y visor de fallback", () => {
  const g = "11111111-2222-3333-4444-555555555555";
  const u = textSourceUrls("https://t.sharepoint.com/sites/x/", "/sites/x/Docs/l'a.md", g);
  assert.equal(u.length, 5);
  assert.match(u[0], /GetFileByServerRelativePath\(decodedurl='\/sites\/x\/Docs\/l''a.md'\)\/\$value$/);
  assert.equal(u[1], `https://t.sharepoint.com/sites/x/_api/web/GetFileById('${g}')/$value`);
  assert.match(u[3], /download\.aspx\?UniqueId=/);
  assert.equal(textSourceUrls("https://t.sharepoint.com", "/a.txt").length, 3);
  assert.match(textViewerUrl("https://t.sharepoint.com", "/sites/x/Docs/a.md", g)!, /Doc\.aspx\?sourcedoc=%7B/);
  assert.equal(textViewerUrl("https://t.sharepoint.com", "/a.md", undefined, "https://t.sharepoint.com/a.md"), "https://t.sharepoint.com/a.md");
});
