# 哔哩哔哩 Pro

哔哩哔哩 Pro 是面向 XY Music 的 MusicFree 格式插件。独立仓库继承 XY Music Mobile 的 AGPL-3.0-only 许可证。

## 安装

新版 XY Music 已自带并默认启用本插件。旧版宿主也可以手动安装。

在 XY Music 打开 **设置 → 插件 → 在线安装**，粘贴下面的地址。也可以下载脚本，再通过「本地导入」安装。

```text
https://raw.githubusercontent.com/kaishui-server/Bilibili-Pro/main/index.js
```

## 用户变量

在 XY Music 的「插件管理 → MusicFree → 哔哩哔哩Pro → ⋮ → 用户变量」里，可选填自己账号的完整 Cookie 或单独的 SESSDATA。两个都填写时优先使用完整 Cookie。登录后，关键词搜索、视频信息、作者投稿与合集、播放地址解析和收藏夹导入会优先使用本机登录信息。公开查询遇到会话失效或连接超时时可尝试公开模式。清空并保存后仍可使用公开查询和导入公开收藏夹。新版 XY Music 将这两项保存在设备安全存储中。

## 导入收藏夹

打开 **导入歌单 → 从网络导入**，选择「哔哩哔哩 Pro」。在「收藏夹ID」中填写收藏夹链接里 `fid=` 后的整串数字，或粘贴完整收藏夹链接。私密收藏夹需要填写有访问权限的账号登录信息。

插件会分页导入有效的视频条目，保留收藏夹名称和封面。支持公开作品的详情、播放、作者投稿与合集，具体可用性取决于 B 站对当前连接开放的接口。搜索如果被 B 站限制，可使用公开视频链接或公开收藏夹导入。

## 歌词

插件先读取 B 站对应分 P 的识曲结果，再按歌名、歌手和时长匹配网易云音乐的同步歌词。有翻译时同时返回原文和翻译。找不到明确匹配时返回空歌词，XY Music 也可尝试已启用的其他歌词源。接口参考 [Music-Api](https://github.com/MoTeam-cn/Music-Api/blob/main/docs/endpoint.md) 与 [网易云 MusicFree 插件](https://github.com/gwjwin/MusicFreePlugins/blob/main/official/netease/index.js)。

## 开发

`index.js` 是插件源码，也是可直接导入的脚本。由宿主提供 `axios`。运行以下命令可检查语法和回归测试。

```sh
node --check index.js
node --test
```
