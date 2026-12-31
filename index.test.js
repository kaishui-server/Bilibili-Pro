"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

const source = readFileSync(require.resolve("./index.js"), "utf8");

function loadPlugin(get, variables = {}) {
  const module = { exports: {} };
  runInNewContext(source, {
    module,
    env: { getUserVariables: () => variables },
    setTimeout(callback) { callback(); },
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

test("三次关键词搜索均受限后仍可搜索公开视频链接", async () => {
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
  await assert.rejects(plugin.search("音乐", 1, "music"), /搜索暂时失败/);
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

test("HTTP 200 中的 -412 最多重试两次", async () => {
  let calls = 0;
  const plugin = loadPlugin(async () => {
    calls++;
    return { data: { code: -412, message: "request was banned" } };
  });
  await assert.rejects(plugin.search("音乐", 1, "artist"), /搜索暂时失败/);
  assert.equal(calls, 3);
});

test("前两次搜索失败后返回第三次的结果", async () => {
  let calls = 0;
  const plugin = loadPlugin(async (url, { params }) => {
    assert.equal(new URL(url).pathname, "/x/web-interface/search/type");
    assert.equal(params.keyword, "音乐");
    if (++calls < 3) {
      return { data: { code: -412, message: "request was banned" } };
    }
    return response({ result: [{ bvid: "BV1CZ4y1T7gC", title: "测试结果" }] });
  });
  const result = await plugin.search("音乐", 1, "music");
  assert.equal(calls, 3);
  assert.equal(result.data[0].title, "测试结果");
});

test("UP 主搜索收到无效响应后重试，忽略列表中的空项", async () => {
  let calls = 0;
  const plugin = loadPlugin(async (url, { params }) => {
    assert.equal(new URL(url).pathname, "/x/web-interface/search/type");
    assert.equal(params.search_type, "bili_user");
    calls++;
    if (calls === 1) return response(null);
    if (calls === 2) return response({ result: { unexpected: true } });
    return response({ result: [null, { mid: 42, uname: "测试作者" }] });
  });
  const result = await plugin.search("作者", 1, "artist");
  assert.equal(calls, 3);
  assert.deepEqual(Array.from(result.data, author => author.name), ["测试作者"]);
});

test("服务端要求等待时停止自动重试", async () => {
  let calls = 0;
  const plugin = loadPlugin(async () => {
    calls++;
    throw Object.assign(new Error("Too Many Requests"), {
      response: { status: 429, headers: { "retry-after": "60" } },
    });
  });
  await assert.rejects(plugin.search("音乐", 1, "music"), /搜索暂时失败/);
  assert.equal(calls, 1);
});

test("搜索、作品、音视频解析与收藏夹请求携带 Cookie，媒体直链请求头不包含 Cookie", async () => {
  const cookie = "SESSDATA=test-session; DedeUserID=42";
  const plugin = loadPlugin(async (url, { headers, maxRedirects, params, timeout }) => {
    const { origin, pathname } = new URL(url);
    assert.equal(origin, "https://api.bilibili.com");
    assert.equal(headers.cookie, cookie);
    assert.equal(maxRedirects, 0);

    switch (pathname) {
      case "/x/web-interface/search/type":
        assert.equal(timeout, 3000);
        return response({
          result: params.search_type === "bili_user"
            ? [{ mid: 42, uname: "测试作者" }]
            : [{ aid: 11, title: "测试视频" }],
        });
      case "/x/web-interface/view":
        assert.equal(timeout, 3000);
        return response({ cid: 8, aid: 11, title: "测试视频" });
      case "/x/player/playurl":
        assert.equal(timeout, 3000);
        assert.equal(params.cid, 8);
        return params.fnval === 16
          ? response({ dash: { audio: [{ baseUrl: "https://example.com/audio" }] } })
          : response({ durl: [{ url: "https://example.com/video" }] });
      case "/x/v2/medialist/resource/list":
        return response({
          total_count: 1,
          has_more: false,
          media_list: [{ id: 11, type: 2, title: "测试投稿" }],
        });
      case "/x/v3/fav/resource/list":
        return response({
          info: { title: "我的收藏" },
          has_more: false,
          medias: [{ id: 11, type: 2, title: "收藏视频" }],
        });
      default:
        assert.fail("意外请求 " + pathname);
    }
  }, { cookie, sessdata: "ignored" });

  assert.equal((await plugin.search("测试", 1, "music")).data[0].title, "测试视频");
  assert.equal((await plugin.search("测试", 1, "artist")).data[0].name, "测试作者");
  assert.equal((await plugin.getArtistWorks({ mid: 42 }, 1, "music")).data[0].title, "测试投稿");
  assert.equal((await plugin.importMusicSheet("1052622027")).title, "我的收藏");

  const audio = await plugin.getMediaSource({ aid: 11 });
  const video = await plugin.getMvSource({ aid: 11 });
  assert.equal(audio.url, "https://example.com/audio");
  assert.equal(video.url, "https://example.com/video");
  for (const headers of [audio.headers, video.headers]) {
    assert.equal(Object.keys(headers).some(key => key.toLowerCase() === "cookie"), false);
  }
});

test("账号请求超时后仅尝试一次匿名模式，分页后续请求沿用匿名模式", async () => {
  const cookies = [];
  const plugin = loadPlugin(async (_url, { headers, params }) => {
    cookies.push(headers.cookie);
    if (headers.cookie) throw Object.assign(new Error("超时"), { code: "ECONNABORTED" });
    if (!params.oid) {
      return response({
        total_count: 2,
        has_more: true,
        media_list: [{ id: 11, type: 2, title: "第一条" }],
      });
    }
    return response({
      total_count: 2,
      has_more: false,
      media_list: [{ id: 12, type: 2, title: "第二条" }],
    });
  }, { sessdata: "test-session" });
  const result = await plugin.getArtistWorks({ mid: 42 }, 1, "music");
  assert.equal(result.data.length, 2);
  assert.deepEqual(cookies, ["SESSDATA=test-session", undefined, undefined]);
});

test("服务端要求等待时，搜索不切换到匿名请求", async () => {
  let calls = 0;
  const plugin = loadPlugin(async (_url, { headers }) => {
    calls++;
    assert.equal(headers.cookie, "SESSDATA=test-session");
    throw Object.assign(new Error("Too Many Requests"), {
      response: { status: 429, headers: { "retry-after": "60" } },
    });
  }, { sessdata: "test-session" });
  await assert.rejects(plugin.search("音乐", 1, "music"), /搜索暂时失败/);
  assert.equal(calls, 1);
});

test("只填 SESSDATA 时，导入收藏夹会生成对应 Cookie", async () => {
  const plugin = loadPlugin(async (url, { headers }) => {
    assert.equal(new URL(url).pathname, "/x/v3/fav/resource/list");
    assert.equal(headers.cookie, "SESSDATA=test%2Csession");
    return response({
      info: { title: "我的收藏" },
      has_more: false,
      medias: [{ id: 11, type: 2, title: "收藏视频" }],
    });
  }, { sessdata: "SESSDATA=test%2Csession" });
  assert.equal((await plugin.importMusicSheet("1052622027")).title, "我的收藏");
});

test("识曲后匹配网易云歌词，优先同时有原文与翻译的版本", async () => {
  const calls = [];
  const plugin = loadPlugin(async (url, { params, headers }) => {
    const { origin, pathname } = new URL(url);
    calls.push(pathname);
    if (pathname === "/x/web-interface/view/detail/tag") {
      assert.equal(params.cid, 8);
      return response([{ tag_type: "bgm", music_id: "MA42" }]);
    }
    if (pathname === "/x/copyright-music-publicity/bgm/detail") {
      return response({ music_title: "测试曲", origin_artist: "测试作者" });
    }
    assert.equal(origin, "https://music.163.com");
    assert.equal(headers.cookie, undefined);
    if (pathname === "/api/search/get/web") {
      assert.equal(params.s, "测试曲 测试作者");
      return { data: { result: { songs: [
        { id: 1, name: "测试曲", artists: [{ name: "其他作者" }], duration: 180000 },
        { id: 2, name: "测试曲", artists: [{ name: "测试作者" }], duration: 240000 },
        { id: 3, name: "测试曲", artists: [{ name: "测试作者" }], duration: 180000 },
        { id: 4, name: "测试曲", artists: [{ name: "测试作者" }], duration: 181000 },
      ] } } };
    }
    assert.equal(pathname, "/api/song/lyric");
    assert.equal(params.tv, -1);
    assert.ok(["3", "4"].includes(params.id));
    return { data: {
      lrc: { lyric: "[00:01.00]Test original" },
      tlyric: { lyric: params.id === "4" ? "[00:01.00]测试译文" : "" },
    } };
  }, { cookie: "SESSDATA=sample" });
  const result = await plugin.getLyrics({ aid: 11, cid: 8, duration: 180 });
  assert.equal(result.rawLrc, "[00:01.00]Test original");
  assert.equal(result.translation, "[00:01.00]测试译文");
  assert.deepEqual(calls, [
    "/x/web-interface/view/detail/tag", "/x/copyright-music-publicity/bgm/detail",
    "/api/search/get/web", "/api/song/lyric", "/api/song/lyric",
  ]);
});

test("宿主有识曲缓存时直接查网易云，普通文本不作为同步歌词", async () => {
  const plugin = loadPlugin(async (url) => {
    const { origin, pathname } = new URL(url);
    assert.equal(origin, "https://music.163.com");
    if (pathname === "/api/search/get/web") {
      return { data: { result: { songs: [
        { id: 7, name: "曲名", artists: [{ name: "歌手" }], duration: 180000 },
      ] } } };
    }
    assert.equal(pathname, "/api/song/lyric");
    return { data: { lrc: { lyric: "无时间轴" } } };
  });
  const result = await plugin.getLyrics({ duration: 180, bilibiliRecognizedSong: { title: "曲名", artist: "歌手" } });
  assert.equal(result.lyric, "");
});
