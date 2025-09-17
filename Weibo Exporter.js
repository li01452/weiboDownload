/**
 * ===================================================================
 * Weibo Exporter - 浏览器控制台版本 (v3)
 * ===================================================================
 * 使用说明：
 * 1. 在浏览器中打开目标用户的微博主页 (例如: https://weibo.com/u/xxxxxxxxxx)。
 * 2. 按 F12 打开开发者工具，并切换到 "控制台(Console)" 选项卡。
 * 3. 复制以下全部代码，粘贴到控制台中，然后按回车键执行。
 * 4. 脚本会自动获取所有微博并下载为JSON文件。
 * ===================================================================
 */
(async function runExporter() {
    console.log("微博导出器 v3 已加载...");

    // ===================== 用户配置 =====================
    const DELAY_IN_MS = 500;     // 每次请求之间的基础延迟（毫秒）
    const MAX_RETRIES = 3;       // 最大重试次数
    const GET_ALL_POSTS = false; // 是否获取全部微博（true：获取全部）
    const MAX_PAGES = 100;       // 如果不获取全部，设置获取的最大页数
    // ====================================================

    // --- 辅助函数 ---

    const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

    /** 从URL中解析UID */
    function getUidFromUrl() {
        const match = window.location.href.match(/\/u\/(\d+)/);
        if (match?.[1]) return match[1];
        throw new Error('❌ 无法从当前URL解析UID。请确保在目标用户的微博主页运行此脚本。');
    }

    /** 带重试机制的 fetch */
    async function fetchWithRetry(url, options, signal, retries = MAX_RETRIES) {
        for (let attempt = 0; attempt <= retries; attempt++) {
            try {
                const response = await fetch(url, { ...options, signal });
                if (response.status === 403) throw new Error('🛑 请求被拒绝 (HTTP 403)，可能已被限流。');
                if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
                return await response.json();
            } catch (error) {
                if (signal.aborted) throw error; // 如果是用户中止，则直接抛出
                console.warn(`请求失败 (尝试 ${attempt + 1}/${retries + 1}):`, error.message);
                if (attempt === retries) throw error;
                const waitTime = Math.min(DELAY_IN_MS * Math.pow(2, attempt), 10000);
                await wait(waitTime);
            }
        }
    }

    /** 获取长微博全文 */
    async function getLongText(mblogid) {
        try {
            const longTextUrl = `https://www.weibo.com/ajax/statuses/longtext?id=${mblogid}`;
            const res = await fetchWithRetry(longTextUrl, { method: 'GET', mode: 'cors', credentials: 'include' }, new AbortController().signal, 1);
            if (res.ok === 1 && res.data?.longTextContent) {
                console.log(`✔️ 成功获取长微博 (ID: ${mblogid})`);
                await wait(500); // 额外延迟防止请求过快
                return res.data.longTextContent;
            }
        } catch (error) {
            console.error(`❌ 获取长微博失败 (ID: ${mblogid}):`, error);
        }
        return null;
    }

    /** 处理并精简微博数据 */
    async function processApiResponse(apiResponse) {
        if (apiResponse?.ok !== 1 || !apiResponse.data?.list) return { posts: [], sinceId: null };
        const posts = [];
        for (const status of apiResponse.data.list) {
            let text = status.text_raw;
            if (status.isLongText && status.mblogid) {
                text = await getLongText(status.mblogid) || text;
            }

            // 精简 page_info
            let page_info = status.page_info;
            if (page_info) {
                if (page_info.object_type === 'hudongvote' || page_info.type === '23') {
                    page_info = null; // 过滤投票
                } else if (page_info.object_type === 'video' || page_info.type === '11') {
                    page_info = { // 精简视频信息
                        type: page_info.type,
                        page_title: page_info.page_title || page_info.media_info?.name,
                        video_url: page_info.media_info?.stream_url,
                        duration: page_info.media_info?.duration,
                    };
                }
            }

            const post = {
                id: status.idstr,
                created_at: status.created_at,
                // text: text,
                text_html: status.text,
                // images: (status.pic_ids || []).map(picId => `https://wx2.sinaimg.cn/large/${picId}.jpg`),
                // reposts_count: status.reposts_count,
                // comments_count: status.comments_count,
                // attitudes_count: status.attitudes_count,
                // source: status.source,
                // is_long_text: status.isLongText || false,
                // page_info: page_info,
            };

            if (status.retweeted_status) {
                post.retweeted_post = {
                    id: status.retweeted_status.idstr,
                    user: status.retweeted_status.user ? {
                        id: status.retweeted_status.user.idstr,
                        screen_name: status.retweeted_status.user.screen_name,
                    } : null,
                    text: status.retweeted_status.text_raw,
                    is_deleted: !status.retweeted_status.user
                };
            }
            posts.push(post);
        }
        return { posts, sinceId: apiResponse.data.since_id || null };
    }

    /** 保存数据到文件 */
    function saveToFile(data, filename) {
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        console.log(`✅ 数据已成功保存到 ${filename}`);
    }


    // --- 主执行逻辑 ---

    const abortController = new AbortController();
    document.addEventListener('keydown', (e) => {
        if (e.ctrlKey && e.key === 'c') {
            abortController.abort();
            console.log('🛑 用户手动停止了任务');
        }
    });

    try {
        const TARGET_UID = getUidFromUrl();
        console.log(`🚀 开始获取用户 (UID: ${TARGET_UID}) 的微博...`);

        // 初始化状态变量
        let allPosts = [];
        let userInfo = null;
        let totalPosts = 0;
        let sinceId = '';
        let currentPage = 0;
        const startTime = Date.now();
        const apiConfig = { method: 'GET', mode: 'cors', credentials: 'include' };

        while (true) {
            if (abortController.signal.aborted) break;

            // 检查是否应停止
            const stopFetching = (!GET_ALL_POSTS && currentPage >= MAX_PAGES) || !sinceId && currentPage > 0;
            if (stopFetching) {
                console.log(
                    !GET_ALL_POSTS && currentPage >= MAX_PAGES
                        ? `✅ 已达到配置的最大页数 (${MAX_PAGES}页)。任务完成。`
                        : '✅ 已获取完所有可用微博。任务完成。'
                );
                break;
            }
            
            currentPage++;

            // 除首次请求外，增加随机延迟
            if (currentPage > 1) {
                const randomDelay = Math.max(500, DELAY_IN_MS + (Math.random() * 2000 - 1000));
                console.log(`...等待 ${randomDelay.toFixed(0)}ms 后请求第 ${currentPage} 页...`);
                await wait(randomDelay);
            }

            const apiUrl = `https://www.weibo.com/ajax/statuses/mymblog?uid=${TARGET_UID}&page=${currentPage}&feature=0${sinceId ? `&since_id=${sinceId}` : ''}`;
            const response = await fetchWithRetry(apiUrl, apiConfig, abortController.signal);
            
            // 在首次请求时初始化用户信息和总数
            if (currentPage === 1) {
                if (!response.data?.list?.[0]?.user) throw new Error('首次请求失败，无法获取用户信息。');
                const user = response.data.list[0].user;
                userInfo = { id: user.idstr, screen_name: user.screen_name, description: user.description };
                totalPosts = response.data.total || user.statuses_count || 0;
                console.log(`👤 用户: ${userInfo.screen_name}, 总微博数: ${totalPosts}`);
            }

            const pageData = await processApiResponse(response);
            if (pageData.posts.length === 0 && currentPage > 1) {
                console.log("✅ 没有更多微博，任务完成");
                break;
            }
            
            allPosts.push(...pageData.posts);
            sinceId = pageData.sinceId;

            // 显示进度
            const elapsed = (Date.now() - startTime) / 1000;
            const avgTimePerPost = allPosts.length > 0 ? elapsed / allPosts.length : 0;
            const remainingPosts = Math.max(0, totalPosts - allPosts.length);
            const estimatedRemaining = avgTimePerPost > 0 ? (remainingPosts * avgTimePerPost) / 60 : 0;
            console.log(`✔️ 第${currentPage}页: 获取 ${pageData.posts.length} 条 | 累计 ${allPosts.length}/${totalPosts} (${(allPosts.length/totalPosts*100||0).toFixed(1)}%) | 预计剩余: ${estimatedRemaining.toFixed(1)}分钟`);
        }

        // 导出最终结果
        if (allPosts.length > 0) {
            const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
            const safeName = (userInfo?.screen_name || 'Unknown').replace(/[<>:"/\\|?*]/g, '').replace(/\s+/g, '_');
            const filename = `${safeName}_微博备份_${timestamp}.json`;
            const finalData = {
                user_info: userInfo,
                total_posts_available: totalPosts,
                total_posts_extracted: allPosts.length,
                export_date: new Date().toISOString(),
                posts: allPosts,
            };
            saveToFile(finalData, filename);
            console.log(`🎉 导出完成! 共获取 ${allPosts.length} 条微博。`);
        } else {
            console.log('🤷 未能获取到任何微博数据。');
        }

    } catch (error) {
        if (error.name === 'AbortError') {
            console.log('任务已被用户中止。');
        } else {
            console.error('💥 脚本执行过程中发生严重错误:', error.message);
        }
    }
})();
