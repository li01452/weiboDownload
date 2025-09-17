/**
 * ===================================================================
 * Weibo Exporter - 浏览器控制台版本 (v3)
 * ===================================================================
 * 使用说明：
 * 1. 在浏览器中打开目标用户的微博主页 (例如: https://weibo.com/u/xxxxxxxxxx)。
 * 2. 按 F12 打开开发者工具，并切换到 "控制台(Console)" 选项卡。
 * 3. 复制全部代码，粘贴到控制台中，然后按回车键执行。
 * 4. 脚本会自动获取所有微博并下载为JSON文件。
 *
 * v3 更新日志:
 *  - 自动从当前URL获取 TARGET_UID，若获取失败则直接报错中止。
 *  - 每次请求之间的延迟增加 ±1秒 的随机性。
 *  - 增加对长微博全文内容的获取支持。
 *  - 对 '投票' 类型的微博，不再保存 page_info。
 *  - 对 '视频' 类型的微博，精简 page_info，只保留关键视频信息。
 *  - 移除所有控制面板及相关功能（暂停/继续、强制保存）。
 *  - 自动获取总数，无需手动设置页数
 *  - 支持 since_id 分页机制，提高获取效率
 *  - 增加进度显示和预估剩余时间 (仅通过控制台输出)
 *  - 优化错误处理和重试机制
 *  - [优化] 明确当 GET_ALL_POSTS = false 时达到 MAX_PAGES 的日志输出。
 *  - [修复/优化] 成功获取长微博全文后，增加0.5秒延迟，防止请求过快。
 * ===================================================================
 */
// ===================== 用户配置 =====================
// 1. 每次请求之间的延迟（毫秒），防止请求过快被限制。建议 1000-3000ms
const DELAY_IN_MS = 1000;
// 2. 最大重试次数
const MAX_RETRIES = 3;
// 3. 是否获取全部微博（true：获取全部，false：仅获取指定页数）
const GET_ALL_POSTS = false;
// 4. 如果 GET_ALL_POSTS 为 false，设置获取的页数
const MAX_PAGES = 100;
// ====================================================

// 尝试从URL获取UID
function getUidFromUrl() {
    const match = window.location.href.match(/\/u\/(\d+)/);
    if (match && match[1]) {
        console.log(`✅ 从URL成功解析到UID: ${match[1]}`);
        return match[1];
    }
    // 如果无法从URL解析UID，直接抛出错误并中止
    throw new Error('❌ 无法从当前URL解析到目标用户的UID。请确保在目标用户的微博主页（例如：https://weibo.com/u/xxxxxxxxxx）运行此脚本。');
}

const TARGET_UID = getUidFromUrl();

// 全局状态管理
let globalState = {
    allPosts: [],
    userInfo: null,
    totalPosts: 0,
    currentPage: 1, // 当前已获取的页数
    sinceId: '',
    isRunning: false,
    startTime: null
};

/**
 * @description 显示进度信息
 */
function showProgress() {
    const { allPosts, totalPosts, currentPage, startTime } = globalState;
    const current = allPosts.length;
    const percentage = totalPosts > 0 ? ((current / totalPosts) * 100).toFixed(1) : 0;
    const elapsed = startTime ? (Date.now() - startTime) / 1000 : 0;
    const avgTimePerPost = current > 0 ? elapsed / current : 0;
    const remainingPosts = Math.max(0, totalPosts - current);
    const estimatedRemaining = avgTimePerPost > 0 ? (remainingPosts * avgTimePerPost) / 60 : 0;
    console.log(`📊 进度报告 - 已获取${currentPage}页 | ${current}/${totalPosts} (${percentage}%) | 预计剩余: ${estimatedRemaining.toFixed(1)}分钟`);
}

/**
 * @description 从API响应中提取微博信息，并处理长微博全文及精简page_info
 * @param {object} apiResponse - 微博API的响应数据
 * @returns {Promise<{posts: Array, sinceId: string|null}>}
 */
async function extractKeyInfo(apiResponse) {
    if (!apiResponse || apiResponse.ok !== 1 || !apiResponse.data || !apiResponse.data.list) {
        console.warn("API响应格式无效或没有数据，跳过此页。");
        return { posts: [], sinceId: null };
    }

    const posts = [];
    for (const status of apiResponse.data.list) {
        // 提取图片链接
        const images = (status.pic_ids || []).map(picId => `https://wx2.sinaimg.cn/large/${picId}.jpg`);
        
        let fullText = status.text_raw;
        let fullHtml = status.text;

        // 处理长微博
        if (status.isLongText && status.mblogid) {
            console.log(`🔍 发现长微博 (ID: ${status.mblogid})，尝试获取全文...`);
            try {
                const longTextUrl = `https://www.weibo.com/ajax/statuses/longtext?id=${status.mblogid}`;
                const longTextResponse = await fetchWithRetry(longTextUrl, {
                    headers: {
                        'accept': 'application/json, text/plain, */*',
                        'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
                        'client-version': 'v2.47.112',
                        'x-requested-with': 'XMLHttpRequest'
                    },
                    method: 'GET',
                    mode: 'cors',
                    credentials: 'include'
                });
                if (longTextResponse.ok === 1 && longTextResponse.data && longTextResponse.data.longTextContent) {
                    fullText = longTextResponse.data.longTextContent;
                    fullHtml = longTextResponse.data.longTextContent; // 长文本接口返回的是纯文本，所以HTML也用它
                    console.log(`✔️ 成功获取长微博全文 (ID: ${status.mblogid})`);
                    await wait(500); // 成功获取长微博全文后暂停0.5秒
                } else {
                    console.warn(`❌ 获取长微博全文失败或无数据 (ID: ${status.mblogid})，将使用原始文本。`);
                }
            } catch (longTextError) {
                console.error(`❌ 请求长微博全文接口失败 (ID: ${status.mblogid}):`, longTextError);
            }
        }

        // 精简 page_info
        let refinedPageInfo = null;
        if (status.page_info) {
            const pageInfo = status.page_info;
            if (pageInfo.object_type === 'hudongvote' || pageInfo.type === '23') { // 投票类型
                console.log(`🗑️ 过滤掉投票类型 page_info (ID: ${status.idstr})`);
                refinedPageInfo = null; // 完全移除投票信息
            } else if (pageInfo.object_type === 'video' || pageInfo.type === '11') { // 视频类型
                console.log(`✂️ 精简视频类型 page_info (ID: ${status.idstr})`);
                refinedPageInfo = {
                    type: pageInfo.type,
                    object_type: pageInfo.object_type,
                    page_title: pageInfo.page_title || (pageInfo.media_info && pageInfo.media_info.name),
                    page_url: pageInfo.page_url || (pageInfo.media_info && pageInfo.media_info.h5_url),
                    page_pic: pageInfo.page_pic || (pageInfo.media_info && pageInfo.media_info.big_pic_info && pageInfo.media_info.big_pic_info.pic_big && pageInfo.media_info.big_pic_info.pic_big.url),
                    video_url: pageInfo.media_info && pageInfo.media_info.stream_url, // 直接视频流URL
                    duration: pageInfo.media_info && pageInfo.media_info.duration,
                    online_users: pageInfo.media_info && pageInfo.media_info.online_users // 观看次数
                };
            } else {
                // 对于其他类型（如微博正文链接），保留主要摘要信息
                refinedPageInfo = {
                    type: pageInfo.type,
                    object_type: pageInfo.object_type,
                    page_title: pageInfo.page_title,
                    page_url: pageInfo.page_url,
                    page_pic: pageInfo.page_pic,
                    content1: pageInfo.content1,
                    content2: pageInfo.content2,
                    short_url: pageInfo.short_url,
                    ori_url: pageInfo.ori_url
                };
            }
        }

        // 基础微博信息
        const post = {
            id: status.idstr,
            created_at: status.created_at,
            //text: fullText, // 使用全文
            text_html: fullHtml, // 使用全文
            images: images,
            reposts_count: status.reposts_count,
            comments_count: status.comments_count,
            attitudes_count: status.attitudes_count,
            source: status.source,
            region_name: status.region_name,
            is_retweet: !!status.retweeted_status,
            is_long_text: status.isLongText || false, // 标记是否为长微博
            retweeted_post: null,
            page_info: refinedPageInfo // 使用精简后的 page_info
        };

        // 如果是转发微博，提取原文信息
        if (status.retweeted_status) {
            if (status.retweeted_status.user) {
                const originalImages = (status.retweeted_status.pic_ids || []).map(picId => `https://wx2.sinaimg.cn/large/${picId}.jpg`);
                post.retweeted_post = {
                    id: status.retweeted_status.idstr,
                    user: {
                        id: status.retweeted_status.user.idstr,
                        screen_name: status.retweeted_status.user.screen_name,
                        profile_image_url: status.retweeted_status.user.profile_image_url
                    },
                    created_at: status.retweeted_status.created_at,
                    text: status.retweeted_status.text_raw,
                    text_html: status.retweeted_status.text,
                    images: originalImages,
                    reposts_count: status.retweeted_status.reposts_count,
                    comments_count: status.retweeted_status.comments_count,
                    attitudes_count: status.retweeted_status.attitudes_count,
                    is_deleted: false
                };
            } else {
                // 原微博已被删除
                post.retweeted_post = {
                    id: status.retweeted_status.idstr || 'deleted',
                    user: null,
                    text: status.retweeted_status.text_raw || '此微博已被删除',
                    text_html: status.retweeted_status.text || '此微博已被删除',
                    images: [],
                    is_deleted: true
                };
            }
        }
        posts.push(post);
    }
    const sinceId = apiResponse.data.since_id || null;
    return { posts, sinceId };
}

/**
 * @description 构建API请求URL
 */
function buildApiUrl(uid, page, sinceId = '') {
    let url = `https://www.weibo.com/ajax/statuses/mymblog?uid=${uid}&page=${page}&feature=0`;
    if (sinceId) {
        url += `&since_id=${sinceId}`;
    }
    return url;
}

/**
 * @description 发送API请求（带重试机制）
 */
async function fetchWithRetry(url, options, retries = MAX_RETRIES) {
    for (let i = 0; i <= retries; i++) {
        try {
            const response = await fetch(url, options);
            if (!response.ok) {
                // 对于特定的HTTP状态码（如403，可能表示访问受限），立即中断重试
                if (response.status === 403) {
                    console.error(`🛑 请求被拒绝 (HTTP 403) - 可能已被限流或需要验证。请稍后再试。`);
                    throw new Error(`HTTP ${response.status}: ${response.statusText} - 请求被拒绝`);
                }
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }
            const data = await response.json();
            return data;
        } catch (error) {
            console.warn(`请求失败 (尝试 ${i + 1}/${retries + 1}):`, error.message);
            if (i === retries) throw error;
            // 指数退避：等待时间递增
            const waitTime = Math.min(DELAY_IN_MS * Math.pow(2, i), 10000);
            console.log(`等待 ${waitTime}ms 后重试...`);
            await new Promise(resolve => setTimeout(resolve, waitTime));
        }
    }
}

/**
 * @description 获取一个随机延迟，基于 DELAY_IN_MS 浮动 ±1000ms
 * @param {number} baseDelay - 基础延迟时间（毫秒）
 * @returns {number} 随机延迟时间（毫秒）
 */
function getRandomizedDelay(baseDelay) {
    const minOffset = -1000; // -1 second
    const maxOffset = 1000;  // +1 second
    const randomOffset = Math.floor(Math.random() * (maxOffset - minOffset + 1)) + minOffset;
    return Math.max(1000, baseDelay + randomOffset); // 确保延迟至少为1秒
}

/**
 * @description 保存数据到本地文件
 */
function saveToFile(data, filename) {
    const jsonString = JSON.stringify(data, null, 2);
    const blob = new Blob([jsonString], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    console.log(`✅ 数据已成功保存到 ${filename}`);
}

/**
 * @description 等待指定时间
 */
async function wait(ms) {
    await new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * @description 主执行函数
 */
async function main() {
    console.log(`🚀 开始获取用户 (UID: ${TARGET_UID}) 的微博...`);
    // 初始化全局状态
    globalState.isRunning = true;
    globalState.startTime = Date.now();
    try {
        // 第一次请求，获取总数和用户信息
        console.log('⏳ 获取用户信息和总微博数...');
        const firstUrl = buildApiUrl(TARGET_UID, 1);
        const firstResponse = await fetchWithRetry(firstUrl, {
            headers: {
                'accept': 'application/json, text/plain, */*',
                'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
                'client-version': 'v2.47.112',
                'x-requested-with': 'XMLHttpRequest'
            },
            method: 'GET',
            mode: 'cors',
            credentials: 'include'
        });
        // 获取用户信息和总数
        if (firstResponse.data && firstResponse.data.list && firstResponse.data.list.length > 0) {
            const user = firstResponse.data.list[0].user;
            globalState.userInfo = {
                id: user.idstr,
                screen_name: user.screen_name,
                profile_image_url: user.profile_image_url,
                followers_count: user.followers_count,
                friends_count: user.friends_count,
                statuses_count: user.statuses_count,
                description: user.description,
                verified: user.verified,
                verified_type: user.verified_type
            };
            globalState.totalPosts = firstResponse.data.total || user.statuses_count || 0;
            console.log(`👤 用户: ${user.screen_name}, 总微博数: ${globalState.totalPosts}`);
        } else {
            console.warn('⚠️ 无法获取到用户总微博数或用户信息。可能需要登录或UID不正确。');
            globalState.totalPosts = 0; // 设为0，防止无限循环
        }

        // 处理第一页数据
        const firstPageData = await extractKeyInfo(firstResponse);
        globalState.allPosts.push(...firstPageData.posts);
        globalState.sinceId = firstPageData.sinceId;
        globalState.currentPage = 1; // 标记已获取第一页
        console.log(`✔️ 第1页: 获取 ${firstPageData.posts.length} 条微博`);
        showProgress();

        // 继续获取后续页面
        while (globalState.isRunning) {
            // 检查是否应该继续
            const shouldContinue = GET_ALL_POSTS ?
                (globalState.allPosts.length < globalState.totalPosts && globalState.sinceId) :
                (globalState.currentPage < MAX_PAGES && globalState.sinceId);
            
            if (!shouldContinue) {
                if (!GET_ALL_POSTS && globalState.currentPage >= MAX_PAGES) {
                    console.log(`✅ 已达到配置的最大页数 (${MAX_PAGES}页)。任务完成。`);
                } else if (!globalState.sinceId) {
                     console.log('✅ 已获取完所有可用微博 (无更多数据)。任务完成。');
                } else {
                    console.log('✅ 已获取完所有数据或达到指定页数。');
                }
                break;
            }

            // 等待延迟 (随机化)
            const currentDelay = getRandomizedDelay(DELAY_IN_MS);
            console.log(`等待 ${currentDelay}ms 后请求下一页...`);
            await wait(currentDelay);
            if (!globalState.isRunning) break; // 再次检查，防止等待时被停止

            globalState.currentPage++; // 准备获取下一页，页数计数器增加
            const apiUrl = buildApiUrl(TARGET_UID, globalState.currentPage, globalState.sinceId);
            try {
                const response = await fetchWithRetry(apiUrl, {
                    headers: {
                        'accept': 'application/json, text/plain, */*',
                        'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
                        'client-version': 'v2.47.112',
                        'x-requested-with': 'XMLHttpRequest'
                    },
                    method: 'GET',
                    mode: 'cors',
                    credentials: 'include'
                });
                const pageData = await extractKeyInfo(response);
                if (pageData.posts.length === 0) {
                    console.log("✅ 没有更多微博，任务完成");
                    break;
                }
                globalState.allPosts.push(...pageData.posts);
                globalState.sinceId = pageData.sinceId;
                console.log(`✔️ 第${globalState.currentPage}页: 获取 ${pageData.posts.length} 条微博`);
                showProgress();
            } catch (error) {
                console.error(`第${globalState.currentPage}页请求失败:`, error);
                // 遇到不可恢复的错误（如403）则停止，否则继续尝试
                if (error.message.includes('请求被拒绝')) {
                    globalState.isRunning = false;
                    break;
                }
                console.log('⚠️ 继续尝试下一页...');
            }
        }
    } catch (error) {
        console.error('💥 获取过程中发生严重错误:', error);
    } finally {
        globalState.isRunning = false;
    }
    // 保存最终结果
    if (globalState.allPosts.length > 0) {
        const finalData = {
            user_info: globalState.userInfo,
            total_posts_extracted: globalState.allPosts.length,
            total_posts_available: globalState.totalPosts,
            export_date: new Date().toISOString(),
            is_complete: GET_ALL_POSTS ? (globalState.allPosts.length >= globalState.totalPosts || !globalState.sinceId) : (globalState.currentPage >= MAX_PAGES || !globalState.sinceId),
            export_config: {
                target_uid: TARGET_UID,
                get_all_posts: GET_ALL_POSTS,
                max_pages: MAX_PAGES
            },
            posts: globalState.allPosts
        };
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
        const filename = `weibo_export_${TARGET_UID}_${timestamp}_complete.json`;
        saveToFile(finalData, filename);
        console.log(`🎉 导出完成! 共获取 ${globalState.allPosts.length} 条微博`);
        console.log(`📁 文件已保存: ${filename}`);
    } else {
        console.log('❌ 未能获取到任何微博数据');
    }
}
// 启动脚本
console.log('微博导出器 v3 最终精简版 已加载，按 Ctrl+C 可随时停止。');
// 添加键盘快捷键支持 (仅保留 Ctrl+C 停止功能)
document.addEventListener('keydown', function(e) {
    if (e.ctrlKey && e.key === 'c') {
        globalState.isRunning = false;
        console.log('🛑 用户手动停止了任务');
    }
});
main().catch(error => {
    console.error('💥 程序执行失败:', error);
    globalState.isRunning = false;
});