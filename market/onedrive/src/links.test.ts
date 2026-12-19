import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSharePointLink, pickLibrary, relToRoot } from "./links.js";

const REQ = "https://contoso.sharepoint.com/:f:/r/sites/Proyectos-Demo/Shared%20Documents/EQUIPO%20Dise%C3%B1o?d=w00000000000000000000000000000000&csf=1&web=1&e=AbCdEf";

test("enlace del request (/:f:/r/ sitio de Teams)", () => {
  const p = parseSharePointLink(REQ);
  assert.equal(p.host, "contoso.sharepoint.com");
  assert.equal(p.siteUrl, "https://contoso.sharepoint.com/sites/Proyectos-Demo");
  assert.equal(p.serverRelativePath, "/sites/Proyectos-Demo/Shared Documents/EQUIPO Diseño");
  assert.equal(p.kind, "folder");
  assert.equal(p.needsRedirect, false);
  assert.equal(p.format, "share-path");
  const lib = pickLibrary(p.serverRelativePath!, [
    { root: "/sites/Proyectos-Demo/SiteAssets", name: "Activos" },
    { root: "/sites/Proyectos-Demo/Shared Documents", name: "Documentos" },
  ]);
  assert.equal(lib?.name, "Documentos");
  assert.equal(lib?.rel, "/EQUIPO Diseño");
});

test("fichero Excel /:x:/r/", () => {
  const p = parseSharePointLink("https://contoso.sharepoint.com/:x:/r/teams/Equipo/Documentos%20compartidos/a/b.xlsx?d=x&e=1");
  assert.equal(p.kind, "file");
  assert.equal(p.siteUrl, "https://contoso.sharepoint.com/teams/Equipo");
  assert.equal(p.serverRelativePath, "/teams/Equipo/Documentos compartidos/a/b.xlsx");
});

test("enlace con token /:f:/s/ requiere redirección", () => {
  const p = parseSharePointLink("https://contoso.sharepoint.com/:f:/s/Proyecto/EmXyZ123abc?e=AbC");
  assert.equal(p.needsRedirect, true);
  assert.equal(p.format, "share-token");
  assert.equal(p.siteUrl, "https://contoso.sharepoint.com/sites/Proyecto");
  assert.equal(p.serverRelativePath, undefined);
});

test("enlace personal /:w:/g/personal/", () => {
  const p = parseSharePointLink("https://contoso-my.sharepoint.com/:w:/g/personal/ana_contoso_com/EabcTOKEN?e=1");
  assert.equal(p.host, "contoso-my.sharepoint.com");
  assert.equal(p.siteUrl, "https://contoso-my.sharepoint.com/personal/ana_contoso_com");
  assert.equal(p.needsRedirect, true);
  assert.equal(p.kind, "file");
});

test("URL directa de carpeta", () => {
  const p = parseSharePointLink("https://contoso.sharepoint.com/sites/X/Shared%20Documents/Carpeta%20A");
  assert.equal(p.format, "direct");
  assert.equal(p.serverRelativePath, "/sites/X/Shared Documents/Carpeta A");
});

test("vista de biblioteca AllItems.aspx?id=", () => {
  const p = parseSharePointLink("https://contoso.sharepoint.com/sites/X/Shared%20Documents/Forms/AllItems.aspx?id=%2Fsites%2FX%2FShared%20Documents%2FEQUIPO%20Dise%C3%B1o&viewid=1");
  assert.equal(p.format, "library-view");
  assert.equal(p.serverRelativePath, "/sites/X/Shared Documents/EQUIPO Diseño");
  assert.equal(p.siteUrl, "https://contoso.sharepoint.com/sites/X");
});

test("Doc.aspx?sourcedoc=", () => {
  const p = parseSharePointLink("https://contoso.sharepoint.com/sites/X/_layouts/15/Doc.aspx?sourcedoc=%7B1A2B3C4D-1111-2222-3333-444455556666%7D&file=a.docx");
  assert.equal(p.format, "doc");
  assert.equal(p.sourceDoc, "1a2b3c4d-1111-2222-3333-444455556666");
  assert.equal(p.siteUrl, "https://contoso.sharepoint.com/sites/X");
});

test("rechaza hosts que no son de SharePoint", () => {
  assert.throws(() => parseSharePointLink("https://evil.example.com/:f:/r/sites/X"));
  assert.throws(() => parseSharePointLink("http://contoso.sharepoint.com/sites/X"));
  assert.throws(() => parseSharePointLink("no es url"));
});

test("relToRoot", () => {
  assert.equal(relToRoot("/sites/X/Docs", "/sites/X/Docs"), "/");
  assert.equal(relToRoot("/sites/X/docs/a", "/sites/X/Docs"), "/a");
  assert.equal(relToRoot("/sites/X/Docs2/a", "/sites/X/Docs"), null);
});

import { isTeamsLink, parseTeamsLink } from "./links.js";
const TEAM = "https://teams.cloud.microsoft/l/team/19%3A0123456789abcdef0123456789abcdef%40thread.skype/conversations?groupId=12345678-aaaa-bbbb-cccc-1234567890ab&tenantId=99999999-aaaa-bbbb-cccc-999999999999";

test("enlace de equipo de Teams (teams.cloud.microsoft)", () => {
  assert.equal(isTeamsLink(TEAM), true);
  const t = parseTeamsLink(TEAM);
  assert.equal(t.kind, "team");
  assert.equal(t.groupId, "12345678-aaaa-bbbb-cccc-1234567890ab");
  assert.equal(t.threadId, "19:0123456789abcdef0123456789abcdef@thread.skype");
  assert.equal(t.channelName, undefined);
  assert.equal(JSON.stringify(t).includes("99999999"), false); // tenantId ignorado
});

test("enlace de equipo en teams.microsoft.com", () => {
  const t = parseTeamsLink(TEAM.replace("teams.cloud.microsoft", "teams.microsoft.com"));
  assert.equal(t.kind, "team");
  assert.equal(t.groupId, "12345678-aaaa-bbbb-cccc-1234567890ab");
});

test("enlace de canal con nombre en la ruta", () => {
  const t = parseTeamsLink("https://teams.microsoft.com/l/channel/19%3Aabc123%40thread.tacv2/EQUIPO%20Dise%C3%B1o?groupId=12345678-AAAA-BBBB-CCCC-1234567890AB&tenantId=x");
  assert.equal(t.kind, "channel");
  assert.equal(t.groupId, "12345678-aaaa-bbbb-cccc-1234567890ab");
  assert.equal(t.threadId, "19:abc123@thread.tacv2");
  assert.equal(t.channelName, "EQUIPO Diseño");
});

test("enlace de canal con channelName en la query", () => {
  const t = parseTeamsLink("https://teams.microsoft.com/l/channel/19%3Aabc%40thread.tacv2/?groupId=12345678-aaaa-bbbb-cccc-1234567890ab&channelName=General");
  assert.equal(t.kind, "channel");
  assert.equal(t.channelName, "General");
});

test("enlaces de Teams no válidos", () => {
  assert.equal(isTeamsLink("https://contoso.sharepoint.com/sites/X"), false);
  assert.throws(() => parseTeamsLink("https://teams.microsoft.com/l/team/19%3Aa%40thread.skype/conversations?tenantId=x"));
  assert.throws(() => parseTeamsLink("https://evil.com/l/team/x?groupId=12345678-aaaa-bbbb-cccc-1234567890ab"));
  assert.throws(() => parseTeamsLink("https://teams.microsoft.com/l/meetup-join/x?groupId=12345678-aaaa-bbbb-cccc-1234567890ab"));
});
