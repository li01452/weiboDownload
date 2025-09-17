# Weibo Exporter - 微博导出器

一个用于导出微博用户所有发布内容的浏览器控制台脚本，支持自动获取长微博全文、图片链接、转发内容等完整信息。

## 🌟 主要特性

- **🎯 精准定位**：自动从当前页面URL解析用户UID
- **📝 完整内容**：支持长微博全文内容获取
- **🖼️ 多媒体支持**：自动提取图片链接和视频信息
- **🔄 转发处理**：完整保存转发微博的原文信息
- **⚡ 智能分页**：基于since_id的高效分页机制
- **📊 实时进度**：显示获取进度和预估剩余时间
- **🛡️ 防护机制**：随机延迟、重试机制防止被限流
- **💾 智能保存**：使用用户昵称的人性化文件名

## 🚀 使用方法

### 1. 准备工作
- 确保已登录微博账号
- 在浏览器中访问目标用户的微博主页，例如：`https://weibo.com/u/1234567890`

### 2. 打开开发者工具
- 按 `F12` 键打开开发者工具
- 切换到 **"控制台(Console)"** 选项卡

### 3. 执行脚本
1. 复制 [weibo_exporter.js](weibo_exporter.js) 中的全部代码
2. 粘贴到浏览器控制台中
3. 按 `Enter` 键执行脚本

### 4. 等待完成
- 脚本会自动开始获取微博数据
- 控制台会显示实时进度信息
- 完成后会自动下载JSON文件到本地

## ⚙️ 配置选项

在脚本顶部的配置区域，你可以调整以下参数：

```javascript
// ===================== 用户配置 =====================
// 1. 每次请求之间的延迟（毫秒），防止请求过快被限制。建议 1000-3000ms
const DELAY_IN_MS = 500;

// 2. 最大重试次数
const MAX_RETRIES = 3;

// 3. 是否获取全部微博（true：获取全部，false：仅获取指定页数）
const GET_ALL_POSTS = false;

// 4. 如果 GET_ALL_POSTS 为 false，设置获取的页数
const MAX_PAGES = 100;
// ====================================================
```

### 配置说明

| 参数 | 说明 | 推荐值 |
|------|------|-------|
| `DELAY_IN_MS` | 每次请求间隔时间（毫秒） | 500-3000 |
| `MAX_RETRIES` | 请求失败最大重试次数 | 3 |
| `GET_ALL_POSTS` | 是否获取全部微博 | `false`（测试时）`true`（正式导出） |
| `MAX_PAGES` | 限制获取页数（当`GET_ALL_POSTS`为`false`时生效） | 100 |

## 微博数据字段说明

### 基础字段（默认导出）

| 字段名 | 数据类型 | 说明 | 示例 |
|--------|----------|------|------|
| `id` | String | 微博唯一标识符 | "4756123456789012345" |
| `created_at` | String | 微博发布时间 | "Wed Oct 25 14:30:22 +0800 2023" |
| `text_html` | String | 微博HTML格式内容，包含链接、话题、@用户等格式化信息 | "今天天气不错 <a href='#'>@某用户</a> #话题#" |

### 可选字段（需取消注释启用）

| 字段名 | 数据类型 | 说明 | 示例 |
|--------|----------|------|------|
| `text` | String | 微博纯文本内容，不包含HTML格式 | "今天天气不错 @某用户 #话题#" |
| `images` | Array | 微博包含的图片URL数组 | ["https://wx2.sinaimg.cn/large/abc123.jpg"] |
| `reposts_count` | Number | 转发数量 | 25 |
| `comments_count` | Number | 评论数量 | 138 |
| `attitudes_count` | Number | 点赞数量 | 456 |
| `source` | String | 发布来源客户端信息 | "iPhone客户端", "微博网页版", "微博 weibo.com" |
| `region_name` | String | 发布时的地理位置信息 | "北京", "上海·浦东新区" |
| `is_retweet` | Boolean | 是否为转发微博 | true / false |
| `is_long_text` | Boolean | 是否为长微博（超过140字符） | true / false |
| `page_info` | Object | 页面附加信息，包含视频、链接卡片、投票等 | 见下方详细说明 |

### page_info 对象结构

`page_info` 字段包含微博附带的多媒体或链接信息，根据类型不同包含不同字段：

#### 视频类型
```json
{
  "type": "11",
  "object_type": "video",
  "page_title": "视频标题",
  "page_url": "视频页面链接",
  "page_pic": "视频封面图片URL",
  "video_url": "视频流地址",
  "duration": 120,
  "online_users": 1000
}
```

#### 链接卡片类型
```json
{
  "type": "其他类型ID",
  "object_type": "link",
  "page_title": "链接标题",
  "page_url": "目标链接",
  "page_pic": "链接缩略图",
  "content1": "摘要内容1",
  "content2": "摘要内容2",
  "short_url": "短链接",
  "ori_url": "原始链接"
}
```

#### 特殊处理
- **投票类型** (`object_type: "hudongvote"`): 完全过滤，不保存此类信息
- **视频类型** (`object_type: "video"`): 精简保存，只保留核心视频信息

### 转发微博字段

当微博为转发时，会额外包含 `retweeted_post` 字段：

| 字段名 | 数据类型 | 说明 |
|--------|----------|------|
| `retweeted_post.id` | String | 原微博ID |
| `retweeted_post.user` | Object | 原作者信息（ID、昵称、头像） |
| `retweeted_post.created_at` | String | 原微博发布时间 |
| `retweeted_post.text` | String | 原微博文本内容 |
| `retweeted_post.text_html` | String | 原微博HTML内容 |
| `retweeted_post.images` | Array | 原微博图片数组 |
| `retweeted_post.reposts_count` | Number | 原微博转发数 |
| `retweeted_post.comments_count` | Number | 原微博评论数 |
| `retweeted_post.attitudes_count` | Number | 原微博点赞数 |
| `retweeted_post.is_deleted` | Boolean | 原微博是否已被删除 |

### 启用完整字段的方法

要启用所有可选字段，请在脚本中找到以下代码段，并取消相应行的注释：

```javascript
// 基础微博信息
const post = {
    id: status.idstr,                           // 微博唯一ID
    created_at: status.created_at,              // 发布时间
    text_html: fullHtml,                        // 微博HTML内容
    // 取消下方注释以启用完整信息
    text: fullText,                          // 取消此行注释
    images: images,                          // 取消此行注释
    reposts_count: status.reposts_count,     // 取消此行注释
    comments_count: status.comments_count,   // 取消此行注释
    attitudes_count: status.attitudes_count, // 取消此行注释
    source: status.source,                   // 取消此行注释
    region_name: status.region_name,         // 取消此行注释
    is_retweet: !!status.retweeted_status,   // 取消此行注释
    is_long_text: status.isLongText || false, // 取消此行注释
    page_info: refinePageInfo(status.page_info, status.idstr) // 取消此行注释
};
```
