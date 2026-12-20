"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

const source = readFileSync(require.resolve("./index.js"), "utf8");

function loadPlugin(get) {
  const module = { exports: {} };
  runInNewContext(source, {
    module,
    require(name) {
      assert.equal(name, "axios");
      return { get };
    },
  });
  return module.exports;
}

function response(data) {
  return { data: { code: 0, data } };
}

test("收藏夹支持完整链接和分页，保留可播放视频", async () => {
  const pages = [];
  const plugin = loadPlugin(async (url, { params }) => {
    assert.equal(new URL(url).pathname, "/x/v3/fav/resource/list");
    assert.equal(params.media_id, "1052622027");
    pages.push(params.pn);
    return response({
      info: { title: "公开收藏夹", cover: "//i0.hdslb.com/cover.jpg" },
      has_more: params.pn === 1,
      medias: [
        { id: 11, type: 2, bvid: "BV1CZ4y1T7gC", title: "视频一", upper: { name: "作者" } },
        params.pn === 1
          ? { id: 12, type: 2, attr: 1, title: "失效视频" }
          : { id: 13, type: 2, title: "视频二" },
      ],
    });
  });

  const result = await plugin.importMusicSheet(
    "https://space.bilibili.com/686127/favlist?fid=1052622027",
  );
  assert.deepEqual(pages, [1, 2]);
  assert.equal(result.title, "公开收藏夹");
  assert.equal(result.artwork, "https://i0.hdslb.com/cover.jpg");
  assert.deepEqual(Array.from(result.musicList, (song) => song.title), ["视频一", "视频二"]);
  assert.equal(result.musicList[0].artist, "作者");
});

test("搜索受限时报错，访问公开视频链接仍然可用", async () => {
  const plugin = loadPlugin(async (url, { headers, params }) => {
    assert.equal(headers.cookie, undefined);
    switch (new URL(url).pathname) {
      case "/x/web-interface/search/type":
        throw Object.assign(new Error("Precondition Failed"), { response: { status: 412 } });
      case "/x/web-interface/view":
        assert.equal(params.bvid, "BV1CZ4y1T7gC");
        return response({ bvid: params.bvid, aid: 11, title: "公开视频" });
      default:
        assert.fail("意外请求 " + url);
    }
  });
  await assert.rejects(plugin.search("音乐", 1, "music"), /未向当前连接开放搜索/);
  const item = await plugin.importMusicItem("https://www.bilibili.com/video/BV1CZ4y1T7gC");
  assert.equal(item.title, "公开视频");
  const result = await plugin.search("BV1CZ4y1T7gC", 1, "music");
  assert.equal(result.isEnd, true);
  assert.equal(result.data[0].title, "公开视频");
});

test("作者投稿直接走公开列表接口", async () => {
  const plugin = loadPlugin(async (url, { params }) => {
    assert.equal(new URL(url).pathname, "/x/v2/medialist/resource/list");
    assert.equal(params.biz_id, "686127");
    return response({
      total_count: 1,
      has_more: false,
      media_list: [{ id: 11, type: 2, title: "公开视频" }],
    });
  });
  const result = await plugin.getArtistWorks({ mid: 686127 }, 1, "music");
  assert.equal(result.isEnd, true);
  assert.equal(result.data[0].title, "公开视频");
});
