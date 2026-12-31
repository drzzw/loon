
/**
 * AppRaven 自动提取 + 自动同步
 */
(function () {

  // =====================================
  // 基础配置
  // =====================================

  const KEY = "AppRaven_Redeem_Results";
  const SYNC_KEY = "AppRaven_Synced_AppIDs";

  const API = "https://appraven.net/appraven/graphql";

  // =====================================
  // 读取插件参数
  // =====================================

  const args = $argument || {};

  const syncRange = String(
    args.syncRange || "新增同步"
  );

  const appFilter = String(
    args.appFilter || "仅同步有兑换链接的"
  );

  const COLLECTION_ID = String(
    args.collectionId || ""
  ).trim();

  const ALL_SYNC = syncRange === "全部同步";

  const INCLUDE_NO_LINK =
    appFilter === "全部同步";

  // =====================================
  // 检查 Collection ID
  // =====================================

  if (!COLLECTION_ID) {

    $notification.post(
      "AppRaven 配置错误",
      "Collection ID 不能为空",
      "请在 Loon 插件参数中填写目标 Collection ID"
    );

    $done({});
    return;

  }

  // =====================================
  // 获取响应内容
  // =====================================

  const body = $response && $response.body;

  if (!body) {

    $done({});
    return;

  }

  // =====================================
  // 允许提取的域名
  // =====================================

  const allowedHosts = [
    "apps.apple.com",
    "apphunt.app",
    "promies.net",
    "premiumappdrops.com"
  ];

  // =====================================
  // 清理 URL
  // =====================================

  function cleanUrl(url) {

    return String(url || "")
      .trim()
      .replace(/&amp;/gi, "&")
      .replace(/^[<(\[{"'`]+/, "")
      .replace(/[>)\]}"'`]+$/, "")
      .replace(/[，。；;！!？?]+$/g, "")
      .replace(/[.,]+$/g, "");

  }

  // =====================================
  // 判断 URL 是否有效
  // =====================================

  function isAllowedUrl(url) {

    try {

      const parsed = new URL(url);

      const host = parsed.hostname.toLowerCase();

      const allowed = allowedHosts.some(function (domain) {

        return host === domain ||
          host.endsWith("." + domain);

      });

      if (!allowed) return false;

      if (host === "apps.apple.com") {

        return /^\/redeem(?:\/|$)/i.test(
          parsed.pathname
        );

      }

      if (host === "apphunt.app") {

        return /^\/app\//i.test(
          parsed.pathname
        );

      }

      if (host === "promies.net") {

        return /^\/promotion\//i.test(
          parsed.pathname
        );

      }

      if (host === "premiumappdrops.com") {

        return /^\/drops\//i.test(
          parsed.pathname
        );

      }

      return false;

    } catch (e) {

      return false;

    }

  }

  // =====================================
  // 提取所有兑换链接
  // =====================================

  function extractLinks(comment) {

    const matches =
      String(comment || "").match(
        /https?:\/\/[^\s<>"'`]+/gi
      ) || [];

    const links = [];

    matches.forEach(function (match) {

      const url = cleanUrl(match);

      if (!url) return;

      if (!isAllowedUrl(url)) return;

      if (links.indexOf(url) === -1) {

        links.push(url);

      }

    });

    return links;

  }

  // =====================================
  // 读取持久化数据
  // =====================================

  function readStore(key, defaultValue) {

    try {

      const value = $persistentStore.read(key);

      if (value) {

        return JSON.parse(value);

      }

    } catch (e) {

      console.log(
        "[AppRaven] 读取存储失败：" + key
      );

    }

    return defaultValue;

  }

  // =====================================
  // 保存持久化数据
  // =====================================

  function writeStore(key, value) {

    try {

      $persistentStore.write(
        JSON.stringify(value),
        key
      );

    } catch (e) {

      console.log(
        "[AppRaven] 保存数据失败：" + key
      );

    }

  }

  // =====================================
  // 解析 JSON
  // =====================================

  let json;

  try {

    json = JSON.parse(body);

  } catch (e) {

    console.log(
      "[AppRaven] JSON 解析失败"
    );

    $done({});
    return;

  }

  // =====================================
  // 获取 Collection 数据
  // =====================================

  const items =
    json &&
    json.data &&
    json.data.collection &&
    json.data.collection.items &&
    json.data.collection.items.content;

  if (!Array.isArray(items)) {

    $done({});
    return;

  }

  // =====================================
  // 读取历史提取数据
  // =====================================

  let results = readStore(KEY, []);

  if (!Array.isArray(results)) {

    results = [];

  }

  // =====================================
  // 读取同步记录
  // =====================================

  let synced = readStore(SYNC_KEY, {});

  if (
    !synced ||
    typeof synced !== "object" ||
    Array.isArray(synced)
  ) {

    synced = {};

  }

  // =====================================
  // 本次应用数据
  // =====================================

  const appMap = {};

  let newLinks = 0;
  let newApps = 0;
  let repeatApps = 0;
  let linkApps = 0;

  // =====================================
  // 遍历应用
  // =====================================

  items.forEach(function (item) {

    if (!item || !item.app) return;

    const appId = String(
      item.app.id || ""
    );

    const title = String(
      item.app.title || "未命名应用"
    ).trim();

    if (!appId) return;

    const comment = String(
      item.comment || ""
    );

    const links = extractLinks(comment);

    // 同一个 App ID 只处理一次
    if (!appMap[appId]) {

      appMap[appId] = {

        appId: appId,

        title: title,

        links: [],

        wasSynced: synced[appId] === true

      };

      if (appMap[appId].wasSynced) {

        repeatApps++;

      } else {

        newApps++;

      }

    }

    const app = appMap[appId];

    app.title = title;

    // 合并兑换链接
    links.forEach(function (link) {

      if (app.links.indexOf(link) === -1) {

        app.links.push(link);

      }

    });

  });

  const appIds = Object.keys(appMap);

  // =====================================
  // 更新累计兑换链接
  // =====================================

  appIds.forEach(function (appId) {

    const app = appMap[appId];

    let existing = results.find(function (record) {

      return String(record.appId) === appId;

    });

    if (app.links.length > 0) {

      if (!existing) {

        existing = {

          appId: appId,

          title: app.title,

          links: []

        };

        results.push(existing);

      }

      existing.title = app.title;

      if (!Array.isArray(existing.links)) {

        existing.links = [];

      }

      app.links.forEach(function (link) {

        if (existing.links.indexOf(link) === -1) {

          existing.links.push(link);

          newLinks++;

        }

      });

    }

    // 保留历史链接
    app.allLinks =
      existing && Array.isArray(existing.links)
        ? existing.links.slice()
        : [];

    if (app.allLinks.length > 0) {

      linkApps++;

    }

  });

  // =====================================
  // 保存历史提取结果
  // =====================================

  writeStore(KEY, results);

  // =====================================
  // 生成同步队列
  // =====================================

  const pending = [];

  appIds.forEach(function (appId) {

    const app = appMap[appId];

    // 新增同步：跳过已经成功同步的应用
    if (!ALL_SYNC && app.wasSynced) {

      return;

    }

    // 仅同步有兑换链接的应用
    if (
      !INCLUDE_NO_LINK &&
      (!app.allLinks || app.allLinks.length === 0)
    ) {

      return;

    }

    pending.push({

      appId: app.appId,

      title: app.title,

      comment: app.allLinks
        ? app.allLinks.join("\n")
        : ""

    });

  });

  // =====================================
  // 复用原请求认证信息
  // =====================================

  const headers = {};

  const originalHeaders =
    ($request && $request.headers) || {};

  Object.keys(originalHeaders).forEach(function (key) {

    const lower = key.toLowerCase();

    if (
      lower !== "host" &&
      lower !== "content-length" &&
      lower !== "connection" &&
      lower !== "accept-encoding"
    ) {

      headers[key] = originalHeaders[key];

    }

  });

  headers["Content-Type"] = "application/json";

  // =====================================
  // GraphQL Mutation
  // =====================================

  const mutation = `
    mutation AddAppToCollection(
      $appId: ID!,
      $collectionId: ID!,
      $item: CollectionItemInput!
    ) {
      addAppToCollection(
        appId: $appId,
        collectionId: $collectionId,
        item: $item
      ) {
        id
        comment
        app {
          id
          title
        }
        collection {
          id
          title
        }
      }
    }
  `;

  let success = 0;
  let failed = 0;
  let index = 0;

  // =====================================
  // 顺序同步
  // =====================================

  function syncNext() {

    if (index >= pending.length) {

      finish();

      return;

    }

    const app = pending[index++];

    const payload = {

      operationName: "AddAppToCollection",

      query: mutation,

      variables: {

        appId: app.appId,

        collectionId: COLLECTION_ID,

        item: {

          type: "AUTHOR",

          comment: app.comment

        }

      }

    };

    console.log(
      "[AppRaven] 正在同步：" + app.title
    );

    $httpClient.post({

      url: API,

      headers: headers,

      body: JSON.stringify(payload)

    }, function (error, response, data) {

      let result = {};

      try {

        result = JSON.parse(data || "{}");

      } catch (e) {

        result = {};

      }

      const added =
        result &&
        result.data &&
        result.data.addAppToCollection;

      const hasGraphQLError =
        Array.isArray(result.errors) &&
        result.errors.length > 0;

      if (
        !error &&
        response &&
        response.status >= 200 &&
        response.status < 300 &&
        added &&
        !hasGraphQLError
      ) {

        // 成功才记录
        synced[app.appId] = true;

        success++;

        console.log(
          "[AppRaven] 同步成功：" + app.title
        );

      } else {

        failed++;

        let errorMessage = "";

        if (error) {

          errorMessage = String(error);

        } else if (hasGraphQLError) {

          errorMessage = JSON.stringify(
            result.errors
          );

        } else if (response) {

          errorMessage =
            "HTTP " + response.status;

        } else {

          errorMessage = "未知错误";

        }

        console.log(
          "[AppRaven] 同步失败：" +
          app.title + "：" + errorMessage
        );

      }

      writeStore(SYNC_KEY, synced);

      // 继续同步下一个应用
      syncNext();

    });

  }

  // =====================================
  // 完成处理
  // =====================================

  function finish() {

    writeStore(KEY, results);

    writeStore(SYNC_KEY, synced);

    // 累计兑换链接
    const output = results.map(function (item) {

      return item.title + "\n" +
        (item.links || []).join("\n");

    }).join("\n\n");

    const modeText =
      (ALL_SYNC ? "全部同步" : "新增同步") +
      " / " +
      (INCLUDE_NO_LINK
        ? "全部应用"
        : "仅有兑换链接");

    const detail =
      "同步设置：" + modeText +
      "\nCollection ID：" + COLLECTION_ID +
      "\n本次应用：" + appIds.length + " 个" +
      "\n有兑换链接：" + linkApps + " 个" +
      "\n新增链接：" + newLinks + " 条" +
      "\n提交任务：" + pending.length + " 个" +
      "\n同步成功：" + success + " 个" +
      "\n同步失败：" + failed + " 个" +
      "\n未提交：" +
      (pending.length - success - failed) + " 个" +
      "\n\n点击通知复制累计兑换链接";

    if (appIds.length > 0) {

      $notification.post(

        "AppRaven 兑换链接",

        "新增应用 " + newApps +
        " · 已同步应用 " + repeatApps,

        detail,

        {
          clipboard: output
        }

      );

    }

    console.log(
      "[AppRaven] 本次处理完成：" +
      "模式 " + modeText +
      "，应用 " + appIds.length +
      "，有链接 " + linkApps +
      "，新增链接 " + newLinks +
      "，提交 " + pending.length +
      "，成功 " + success +
      "，失败 " + failed
    );

    $done({});

  }

  // =====================================
  // 启动同步
  // =====================================

  if (pending.length > 0) {

    syncNext();

  } else {

    finish();

  }

})();
