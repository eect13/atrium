import assert from "node:assert/strict";
import { test } from "node:test";
import { clearHarvestCache, fetchWatchHeadlines, harvestRelatedStories, type StoryPull } from "./news-harvest.ts";
import { isRelatedStory, issuerSearchQuery, newsDeskId, type RelatedStory } from "./news.ts";

function story(title: string, src = "Reuters"): RelatedStory {
  return {
    title,
    link: `https://example.com/${encodeURIComponent(title)}`,
    desc: "",
    date: new Date().toISOString(),
    src,
    lane: "fact",
  };
}

test("a full harvest is reused for ten minutes and a miss is not", async () => {
  clearHarvestCache();
  const t0 = 1_700_000_000_000;
  let calls = 0;
  const pull: StoryPull = async () => {
    calls += 1;
    return { stories: [story("BDO Unibank profit rises")], missed: [] };
  };
  const first = await harvestRelatedStories(
    { label: "BDO", symbol: "BDO", name: "BDO Unibank", kind: "stock" },
    { pull, now: t0 },
  );
  const once = calls;
  assert.ok(once >= 1);
  assert.ok(first.facts.length + first.rumors.length + first.earlier.length > 0);
  await harvestRelatedStories(
    { label: "BDO", symbol: "BDO", name: "BDO Unibank", kind: "stock" },
    { pull, now: t0 + 9 * 60_000 },
  );
  assert.equal(calls, once);

  const jpm: StoryPull = async () => {
    calls += 1;
    return { stories: [story("JPMorgan profit rises")], missed: [] };
  };
  await harvestRelatedStories(
    { label: "JPM", symbol: "JPM", name: "JPMorgan", kind: "stock" },
    { pull: jpm, now: t0 },
  );
  assert.ok(calls > once);

  clearHarvestCache();
  let missedCalls = 0;
  const miss: StoryPull = async () => {
    missedCalls += 1;
    return { stories: [], missed: ["Reuters"] };
  };
  const cost = { label: "COST", symbol: "COST", name: "Costco", kind: "stock" };
  const empty = await harvestRelatedStories(cost, { pull: miss, now: t0 });
  const afterMiss = missedCalls;
  assert.deepEqual(empty.missed, ["Reuters"]);
  const again = await harvestRelatedStories(cost, { pull: miss, now: t0 + 1_000 });
  assert.ok(missedCalls > afterMiss);
  assert.equal(again.missed.includes("Reuters"), true);

  clearHarvestCache();
  let partialCalls = 0;
  const partial: StoryPull = async () => {
    partialCalls += 1;
    return { stories: [story("Costco sales rise", "CNBC")], missed: ["Reuters"] };
  };
  await harvestRelatedStories(cost, { pull: partial, now: t0 });
  const afterPartial = partialCalls;
  await harvestRelatedStories(cost, { pull: partial, now: t0 + 1_000 });
  assert.ok(partialCalls > afterPartial);

  clearHarvestCache();
  let aged = 0;
  const aging: StoryPull = async () => {
    aged += 1;
    return { stories: [story("BDO Unibank profit rises")], missed: [] };
  };
  const bdo = { label: "BDO", symbol: "BDO", name: "BDO Unibank", kind: "stock" };
  await harvestRelatedStories(bdo, { pull: aging, now: t0 });
  const afterFresh = aged;
  await harvestRelatedStories(bdo, { pull: aging, now: t0 + 10 * 60_000 });
  assert.ok(aged > afterFresh);

  clearHarvestCache();
  let capped = 0;
  const capPull: StoryPull = async () => {
    capped += 1;
    return { stories: [story("Costco sales rise")], missed: [] };
  };
  for (let i = 0; i < 65; i++) {
    await harvestRelatedStories(
      { label: `N${i}`, symbol: `N${i}`, name: "Costco", kind: "stock" },
      { pull: capPull, now: t0 },
    );
  }
  const afterCap = capped;
  await harvestRelatedStories({ label: "N0", symbol: "N0", name: "Costco", kind: "stock" }, { pull: capPull, now: t0 });
  assert.ok(capped > afterCap);
  const newest = capped;
  await harvestRelatedStories({ label: "N64", symbol: "N64", name: "Costco", kind: "stock" }, { pull: capPull, now: t0 });
  assert.equal(capped, newest);
  clearHarvestCache();
});

test("empty dated harvest retries an undated related pull", async () => {
  clearHarvestCache();
  const t0 = 1_700_000_000_000;
  const urls: string[] = [];
  let calls = 0;
  const pull: StoryPull = async (batch) => {
    calls += 1;
    urls.push(...batch);
    const undated = batch.some((u) => !/after%3A|after:/.test(u) && !decodeURIComponent(u).includes("after:"));
    if (undated) {
      return { stories: [story("BDO Unibank profit rises", "BusinessWorld")], missed: [] };
    }
    return { stories: [], missed: [] };
  };
  const desk = await harvestRelatedStories(
    { label: "BDO", symbol: "BDO", name: "BDO Unibank", kind: "stock" },
    { pull, now: t0 },
  );
  assert.ok(calls >= 2);
  assert.ok(urls.some((u) => !decodeURIComponent(u).includes("after:")));
  assert.ok(desk.facts.length + desk.rumors.length + desk.earlier.length > 0);
  clearHarvestCache();
});

test("fetchWatchHeadlines pulls undated latest news per ticker, keeps older desk stories, and reports missed", async () => {
  const pullOk: StoryPull = async (urls) => {
    assert.equal(urls.length, 1);
    assert.ok(!decodeURIComponent(urls[0] ?? "").includes("after:"));
    return {
      stories: [
        {
          ...story("BDO Unibank profit jumps"),
          date: "2024-03-01T00:00:00Z",
        },
      ],
      missed: [],
    };
  };
  const ok = await fetchWatchHeadlines(
    [{ label: "BDO", symbol: "BDO.PS", name: "BDO Unibank", kind: "stock" }],
    { pull: pullOk },
  );
  assert.equal(ok.stories.length, 1);
  assert.equal(ok.stories[0]?.ticker, "BDO");
  assert.deepEqual(ok.missed, []);

  const pullMiss: StoryPull = async () => ({ stories: [], missed: ["Google News"] });
  const fail = await fetchWatchHeadlines(
    [{ label: "BDO", symbol: "BDO.PS", name: "BDO Unibank", kind: "stock" }],
    { pull: pullMiss },
  );
  assert.equal(fail.stories.length, 0);
  assert.deepEqual(fail.missed, ["Google News"]);
});

test("ROCK (Rockwell Land) strictly rejects rock music, NBA Rockets, and non-PH collisions while keeping stock news", async () => {
  const rock = { label: "ROCK", symbol: "ROCK", name: "Rockwell Land Corporation", kind: "stock" };
  assert.equal(newsDeskId(rock), "PH");
  const q = issuerSearchQuery(rock);
  assert.ok(q.q.includes("Rockwell Land"));
  assert.ok(!/\bOR ROCK\b/.test(q.q), "never searches bare English word ROCK");

  assert.equal(isRelatedStory({ title: "Rockwell Land net income climbs 18% on residential sales", src: "BusinessWorld" }, rock), true);
  assert.equal(isRelatedStory({ title: "Houston Rockets rock Lakers in NBA overtime thriller", src: "ESPN" }, rock), false);
  assert.equal(isRelatedStory({ title: "Classic rock festival announces 2026 band lineup", src: "Rolling Stone" }, rock), false);
  assert.equal(isRelatedStory({ title: "Rockwell Automation posts quarterly industrial outlook", src: "Reuters" }, rock), false);
  assert.equal(isRelatedStory({ title: "Norman Rockwell painting fetches record at auction", src: "AP" }, rock), false);

  // fetchWatchHeadlines must never leak off-topic noise when a query returns junk.
  const junkPull: StoryPull = async () => ({
    stories: [
      story("Houston Rockets beat Celtics in NBA thriller", "BusinessWorld"),
      story("Classic rock music album tops charts", "BusinessWorld"),
      story("Rockwell Land expands Cebu project", "BusinessWorld"),
    ],
    missed: [],
  });
  const res = await fetchWatchHeadlines([rock], { pull: junkPull });
  assert.equal(res.stories.length, 1);
  assert.match(res.stories[0]!.title, /Rockwell Land/);
});
