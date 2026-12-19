import { test } from "node:test";
import assert from "node:assert/strict";
import { filterSites, mergeSites, siteQuery } from "./sites.js";

const s = (name: string, webUrl: string) => ({ siteId: webUrl, name, webUrl });
const F = [s("Proyecto Sitio Demo", "https://t.sharepoint.com/sites/demo"), s("Equipo QA", "https://t.sharepoint.com/teams/QA")];
const R = [s("Sitio Demo", "https://t.sharepoint.com/sites/demo/"), s("Ventas", "https://t.sharepoint.com/sites/Ventas")];

test("siteQuery: sin término lista todos los sitios", () => {
  assert.equal(siteQuery(""), "contentclass:STS_Site");
  assert.equal(siteQuery("  demo "), "contentclass:STS_Site demo");
  assert.equal(siteQuery("o'neil"), "contentclass:STS_Site o neil");
});

test("mergeSites: seguidos primero, marcados y sin duplicados", () => {
  const m = mergeSites(F, R, "", true);
  assert.deepEqual(m.map((x) => [x.name, x.followed]), [["Proyecto Sitio Demo", true], ["Equipo QA", true], ["Ventas", false]]);
});

test("mergeSites: páginas siguientes solo marcan seguidos", () => {
  const m = mergeSites(F, R, "", false);
  assert.deepEqual(m.map((x) => [x.name, x.followed]), [["Sitio Demo", true], ["Ventas", false]]);
});

test("mergeSites/filterSites: el texto filtra los seguidos", () => {
  assert.deepEqual(filterSites(F, "qa").map((x) => x.name), ["Equipo QA"]);
  assert.deepEqual(mergeSites(F, [], "teams", true).map((x) => x.name), ["Equipo QA"]);
});

import { channelSiteQueries, groupSiteQueries, isChannelSite, rowGroupId, teamQueries } from "./sites.js";
test("consultas de equipos sin sortlist y con texto saneado", () => {
  const qs = teamQueries(" demo 'x' ");
  assert.equal(qs[0].kql, "contentclass:STS_Site WebTemplate:GROUP demo x");
  assert.equal(qs[qs.length - 1].localFilter, true);
  assert.ok(qs.every((x) => !/sortlist/i.test(x.kql)));
});
test("consultas de sitio de grupo y de canales privados", () => {
  const g = "12345678-aaaa-bbbb-cccc-1234567890ab";
  assert.ok(groupSiteQueries(g + "' OR x").every((q) => q.includes(g) && !q.includes("'")));
  assert.ok(channelSiteQueries(g)[0].includes("TEAMCHANNEL"));
  assert.equal(isChannelSite("TEAMCHANNEL"), true);
  assert.equal(isChannelSite("GROUP"), false);
});
test("rowGroupId", () => {
  assert.equal(rowGroupId({ GroupId: "12345678-AAAA-BBBB-CCCC-1234567890AB" }), "12345678-aaaa-bbbb-cccc-1234567890ab");
  assert.equal(rowGroupId({ GroupId: "00000000-0000-0000-0000-000000000000" }), "");
  assert.equal(rowGroupId({ SiteGroupId: "{12345678-aaaa-bbbb-cccc-1234567890ab}" }), "12345678-aaaa-bbbb-cccc-1234567890ab");
  assert.equal(rowGroupId({}), "");
});
