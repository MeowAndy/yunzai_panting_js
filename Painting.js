import fs from 'fs';
import https from 'https';
import http from 'http';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const fallbackSegment = {
  image: (url) => ({ type: 'image', url }),
  text: (text) => ({ type: 'text', text }),
  at: (qq) => ({ type: 'at', qq })
};

let segment = global.segment || fallbackSegment;

if (!global.segment) {
  (async () => {
    try {
      global.segment = (await import('icqq')).segment;
      segment = global.segment;
    } catch {
      try {
        global.segment = (await import('oicq')).segment;
        segment = global.segment;
      } catch {
        global.segment = fallbackSegment;
        segment = fallbackSegment;
      }
    }
  })();
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function dateKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 20000) {
  if (typeof fetch !== 'function') {
    throw new Error('当前 Node 运行环境不支持 fetch，请升级 Node 或安装 fetch polyfill。');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, { ...options, signal: options.signal || controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchWithProxy(url, options = {}, config = {}) {
  const { useProxy = false, proxyUrl = '', timeout = 240000 } = config;
  let agent = null;
  if (useProxy) {
    const proxyAgent = await import('https-proxy-agent').catch(() => null);
    const ProxyAgentCtor = proxyAgent?.HttpsProxyAgent || proxyAgent?.default;
    if (ProxyAgentCtor) {
      agent = new ProxyAgentCtor(proxyUrl);
    }
  }

  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const isHttps = urlObj.protocol === 'https:';
    const httpModule = isHttps ? https : http;

    const requestOptions = {
      hostname: urlObj.hostname,
      port: urlObj.port || (isHttps ? 443 : 80),
      path: urlObj.pathname + urlObj.search,
      method: options.method || 'GET',
      headers: options.headers || {},
      agent,
      timeout
    };

    const req = httpModule.request(requestOptions, (res) => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        const buffer = Buffer.concat(chunks);
        const data = buffer.toString();
        resolve({
          ok: res.statusCode >= 200 && res.statusCode < 300,
          status: res.statusCode,
          statusText: res.statusMessage,
          headers: new Map(Object.entries(res.headers)),
          text: () => Promise.resolve(data),
          json: () => {
            try { return Promise.resolve(JSON.parse(data)); }
            catch (e) { return Promise.reject(e); }
          },
          arrayBuffer: () => Promise.resolve(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength))
        });
      });
    });

    req.on('error', (err) => { reject(err); });
    req.on('timeout', () => { reject(new Error('请求超时')); });
    if (options.body) req.write(options.body);
    req.end();
  });
}

async function urlToBase64(url, config = {}) {
  const res = await fetchWithProxy(url, undefined, config);
  const buffer = await res.arrayBuffer();
  return Buffer.from(buffer).toString('base64');
}

function getSafeImageUrl(url, useImageProxy = false) {
  if (!url) return '';
  if (url.startsWith('data:')) return url;
  if (useImageProxy) return `https://wsrv.nl/?url=${encodeURIComponent(url)}&output=jpg`;
  return url;
}

function getAvatarUrl(qq) {
  return `https://q1.qlogo.cn/g?b=qq&nk=${qq}&s=640`;
}

function extractImagesFromResponse(data) {
  const msg = data?.choices?.[0]?.message;
  const imageUrls = [];

  if (Array.isArray(msg?.content)) {
    for (const item of msg.content) {
      if (item?.type === 'image_url' && item?.image_url?.url) imageUrls.push(item.image_url.url);
    }
  }

  if (imageUrls.length === 0 && typeof msg?.content === 'string') {
    const mdImageRegex = /!\[.*?\]\((.*?)\)/g;
    let match;
    while ((match = mdImageRegex.exec(msg.content)) !== null) {
      let url = match[1];
      if (url.startsWith('data:image')) url = url.replace(/^data:image\/\w+;base64,/, 'base64://');
      imageUrls.push(url);
    }
  }

  if (imageUrls.length === 0) {
    if (data?.choices?.[0]?.message?.images?.[0]) {
      const image = data.choices[0].message.images[0];
      imageUrls.push(image.image_url?.url || image.url);
    } else if (data?.data?.[0]?.url) {
      imageUrls.push(data.data[0].url);
    }
  }

  return imageUrls.filter(Boolean);
}

async function makeForwardMsg(e, msg = [], dec = '') {
  const sender = e.sender || {};
  const userInfo = {
    nickname: sender.card || sender.nickname || '',
    user_id: sender.user_id || e.user_id
  };
  const forwardMsg = msg.map(v => ({ ...userInfo, message: v }));

  try {
    const res = e.isGroup ? await e.group.makeForwardMsg(forwardMsg) : await e.friend.makeForwardMsg(forwardMsg);
    if (dec && res && typeof res.data === 'object' && res.data?.meta?.detail) {
      const detail = JSON.parse(res.data.meta.detail);
      detail.news = [{ text: dec }];
      res.data.meta.detail = JSON.stringify(detail);
    }
    return res;
  } catch {
    return false;
  }
}

// ========== 角色名配置 ==========
const BOT_NAME = '菲比';

// ========== 核心配置 ==========
const API_URL = 'https://api地址/chat/completions';
const API_KEY = '';
const MODEL_NAME = 'gpt-5.5';

// ========== gpt-image-2 快速生图配置 ==========
const IMAGE_API_URL = 'api地址/images/generations';
const IMAGE_MODEL_NAME = 'gpt-image-2';

// ========== 余额查询专用配置 ==========
const BALANCE_BASE_URL = 'https://your-balance-api-url';
const RENDER_CONFIG = {
  url: 'http://127.0.0.1:7005/puppeteer',
  token: 'your-render-token'
};

// ========== 超时与多图配置 ==========
const API_TIMEOUT = 240000;
const BNN_MAX_COUNT = 5;

// ========== 目录与文件 ==========
const DATA_DIR = path.resolve(__dirname, '../data');
const PRESET_FILE = path.join(DATA_DIR, 'ht.json');
const USER_COUNT_FILE = path.join(DATA_DIR, 'user_counts.json');
const DAILY_STATS_FILE = path.join(DATA_DIR, 'daily_stats.json');
const SAVE_CONFIG_FILE = path.join(DATA_DIR, 'save_config.json');
const SAVE_IMG_DIR = path.join(DATA_DIR, 'generated_images');

const GITHUB_PRESET_URL = 'https://raw.githubusercontent.com/MeowAndy/yunzai_panting_js/main/presets/ht.json';
const REMOTE_JSON_URL = 'https://ht.pippi.top/pippi.json';
const INITIAL_USER_COUNT = 10;
const PROXY_URL = 'http://192.168.100.2:7890';
const USE_PROXY = false;
const CONVERT_IMAGE_TO_BASE64 = true;
const USE_IMAGE_PROXY = false;

const PRESET_SOURCES = [
  { name: 'GitHub', url: GITHUB_PRESET_URL },
  { name: '云端(pippi)', url: REMOTE_JSON_URL }
];

const PUPPETEER_PATH = path.resolve(__dirname, '../../lib/puppeteer/puppeteer.js');

class PaintingStores {
  constructor({ dataDir, userCountFile, dailyStatsFile, saveConfigFile, initialUserCount }) {
    this.dataDir = dataDir;
    this.userCountFile = userCountFile;
    this.dailyStatsFile = dailyStatsFile;
    this.saveConfigFile = saveConfigFile;
    this.initialUserCount = initialUserCount;
    this.saveImgEnabled = false;

    ensureDir(this.dataDir);
    this.loadSaveImgConfig();
  }

  getUsageId(e) {
    return e.isGroup ? String(e.group_id) : null;
  }

  getUserId(e) {
    return `user_${e.user_id}`;
  }

  readJson(filePath, getDefault) {
    ensureDir(this.dataDir);
    if (!fs.existsSync(filePath)) {
      const def = getDefault();
      fs.writeFileSync(filePath, JSON.stringify(def, null, 2));
      return def;
    }

    try {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
      const def = getDefault();
      fs.writeFileSync(filePath, JSON.stringify(def, null, 2));
      return def;
    }
  }

  writeJson(filePath, data) {
    ensureDir(this.dataDir);
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
  }

  getUsageCountConfig() {
    const data = this.readJson(this.userCountFile, () => ({ users: {} }));
    if (!data.users) data.users = {};
    return data;
  }

  saveUsageCountConfig(cfg) {
    this.writeJson(this.userCountFile, cfg);
  }

  async getUsageCount(id) {
    if (!id) return 0;
    const cfg = this.getUsageCountConfig();
    if (cfg.users[id] === undefined) {
      cfg.users[id] = this.initialUserCount;
      this.saveUsageCountConfig(cfg);
    }
    return cfg.users[id] || 0;
  }

  async setUsageCount(id, count) {
    if (!id) return;
    const cfg = this.getUsageCountConfig();
    cfg.users[id] = count;
    this.saveUsageCountConfig(cfg);
  }

  async decreaseUsageCount(id, count = 1) {
    if (!id) return;
    const currentCount = await this.getUsageCount(id);
    await this.setUsageCount(id, Math.max(0, currentCount - count));
  }

  getDefaultDailyStats() {
    const now = new Date();
    return {
      date: now.toDateString(),
      totalGenerated: 0,
      historyTotal: 0,
      lastReset: now.toISOString(),
      daily: {}
    };
  }

  dateStringToKey(dateString) {
    const parsed = new Date(dateString);
    if (Number.isNaN(parsed.getTime())) return dateKey();
    return dateKey(parsed);
  }

  normalizeDailyStats(data) {
    const now = new Date();
    const todayText = now.toDateString();
    const todayKey = dateKey(now);

    if (!data || typeof data !== 'object') data = this.getDefaultDailyStats();
    if (!data.date) data.date = todayText;
    if (data.totalGenerated === undefined) data.totalGenerated = 0;
    if (data.historyTotal === undefined) data.historyTotal = 0;

    const hadDaily = data.daily && typeof data.daily === 'object';
    if (!hadDaily) data.daily = {};

    const storedKey = this.dateStringToKey(data.date);
    if (data.totalGenerated > 0 && (!hadDaily || !data.daily[storedKey])) {
      data.daily[storedKey] = Math.max(data.daily[storedKey] || 0, data.totalGenerated);
    }

    if (data.date !== todayText) {
      if (data.totalGenerated > 0) {
        data.daily[storedKey] = Math.max(data.daily[storedKey] || 0, data.totalGenerated);
        data.historyTotal = (data.historyTotal || 0) + data.totalGenerated;
      }
      data.date = todayText;
      data.totalGenerated = 0;
      data.lastReset = now.toISOString();
      if (!data.daily[todayKey]) data.daily[todayKey] = 0;
    }

    return data;
  }

  getDailyStatsConfig() {
    const data = this.readJson(this.dailyStatsFile, () => this.getDefaultDailyStats());
    const normalized = this.normalizeDailyStats(data);
    this.saveDailyStatsConfig(normalized);
    return normalized;
  }

  saveDailyStatsConfig(cfg) {
    this.writeJson(this.dailyStatsFile, cfg);
  }

  async getTodayGeneratedCount() {
    return this.getDailyStatsConfig().totalGenerated || 0;
  }

  async increaseTodayGeneratedCount(count = 1) {
    const cfg = this.getDailyStatsConfig();
    const key = dateKey();
    cfg.totalGenerated = (cfg.totalGenerated || 0) + count;
    cfg.daily = cfg.daily || {};
    cfg.daily[key] = (cfg.daily[key] || 0) + count;
    this.saveDailyStatsConfig(cfg);
    return cfg.totalGenerated;
  }

  async getHistoryTotalCount() {
    return this.getDailyStatsConfig().historyTotal || 0;
  }

  loadDailyStatsConfig() {
    return this.getDailyStatsConfig();
  }

  loadSaveImgConfig() {
    try {
      if (fs.existsSync(this.saveConfigFile)) {
        const data = JSON.parse(fs.readFileSync(this.saveConfigFile, 'utf8'));
        this.saveImgEnabled = !!data.enabled;
      }
    } catch (err) {
      console.error(`[Painting] 读取存图配置失败: ${err.message}`);
      this.saveImgEnabled = false;
    }
    return this.saveImgEnabled;
  }

  saveSaveImgConfig() {
    this.writeJson(this.saveConfigFile, { enabled: this.saveImgEnabled });
  }

  setSaveImgEnabled(enabled) {
    this.saveImgEnabled = !!enabled;
    this.saveSaveImgConfig();
  }

  isSaveImgEnabled() {
    return this.saveImgEnabled;
  }
}

class PresetManager {
  constructor({ presetFile, builtinPresetPath, presetSources = [], timeoutMs = 20000, logger = console }) {
    this.presetFile = presetFile;
    this.builtinPresetPath = builtinPresetPath;
    this.presetSources = presetSources;
    this.timeoutMs = timeoutMs;
    this.logger = logger;
    this.presetGroup = [];
    this.presetReg = /^#?__NO_MATCH_PRESET__$/;
  }

  escapeRegExp(text) {
    return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  loadFromFile() {
    try {
      if (!fs.existsSync(this.presetFile)) return false;
      const rawData = fs.readFileSync(this.presetFile, 'utf-8');
      const data = JSON.parse(rawData);
      if (!Array.isArray(data)) throw new Error('预设文件格式不是数组');
      this.presetGroup = data;
      this.updateReg();
      return true;
    } catch (err) {
      this.logger.error(`[Painting] 读取预设文件失败: ${err.message}`);
      return false;
    }
  }

  updateReg() {
    if (this.presetGroup && this.presetGroup.length > 0) {
      const presetKeywords = [...new Set(
        this.presetGroup
          .flatMap((p) => Array.isArray(p.keywords) ? p.keywords : [])
          .filter(Boolean)
      )]
        .map((k) => this.escapeRegExp(k))
        .join('|');
      this.presetReg = presetKeywords
        ? new RegExp(`^#?(${presetKeywords})(?:@(\\d+)|(\\d+))?$`)
        : /^#?__NO_MATCH_PRESET__$/;
    } else {
      this.presetReg = /^#?__NO_MATCH_PRESET__$/;
    }
    return this.presetReg;
  }

  findPreset(command) {
    return this.presetGroup.find(preset => Array.isArray(preset.keywords) && preset.keywords.includes(command));
  }

  listHelpLines() {
    return this.presetGroup.map((preset, index) => `${index + 1}. #${(preset.keywords || []).join(' / ')}`);
  }

  async refresh() {
    for (const source of this.presetSources) {
      try {
        this.logger.log(`[Painting] 正在从 ${source.name} 拉取焚决预设...`);
        const res = await fetchWithTimeout(source.url, {}, this.timeoutMs);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!Array.isArray(data) || data.length === 0) throw new Error('数据格式错误或为空');
        ensureDir(path.dirname(this.presetFile));
        fs.writeFileSync(this.presetFile, JSON.stringify(data, null, 2), 'utf-8');
        this.loadFromFile();
        this.logger.log(`[Painting] ✅ 从 ${source.name} 更新成功，已加载 ${this.presetGroup.length} 条焚决预设。`);
        return true;
      } catch (err) {
        this.logger.warn(`[Painting] ⚠️ 从 ${source.name} 拉取失败: ${err.message}，尝试下一个源...`);
      }
    }

    if (this.builtinPresetPath && fs.existsSync(this.builtinPresetPath)) {
      try {
        const data = JSON.parse(fs.readFileSync(this.builtinPresetPath, 'utf-8'));
        if (Array.isArray(data) && data.length > 0) {
          fs.writeFileSync(this.presetFile, JSON.stringify(data, null, 2), 'utf-8');
          this.loadFromFile();
          this.logger.log(`[Painting] ✅ 远程源均不可用，已从内置预设加载 ${this.presetGroup.length} 条焚决。`);
          return true;
        }
      } catch (err) {
        this.logger.error(`[Painting] ❎ 读取内置预设也失败: ${err.message}`);
      }
    }

    this.logger.error('[Painting] ❎ 所有焚决预设源均不可用！');
    return false;
  }

  async init() {
    if (!fs.existsSync(this.presetFile)) {
      this.logger.log('[Painting] 检测到预设文件 ht.json 缺失，正在自动从云端下载...');
      return this.refresh();
    }
    return this.loadFromFile();
  }
}

class BalanceRenderer {
  constructor({
    dataDir,
    renderConfig,
    balanceBaseUrl,
    apiKey,
    botName,
    segment,
    networkConfig = {},
    puppeteerPath = '',
    logger = console
  }) {
    this.dataDir = dataDir;
    this.renderConfig = renderConfig;
    this.balanceBaseUrl = balanceBaseUrl;
    this.apiKey = apiKey;
    this.botName = botName;
    this.segment = segment;
    this.networkConfig = networkConfig;
    this.puppeteerPath = puppeteerPath;
    this.logger = logger;
  }

  getCommonCSS() {
    return `
    :root {
      --primary: #00f2fe; --secondary: #4facfe; --danger: #ff4b2b; --success: #00b09b;
      --bg-main: #0f172a; --panel-bg: rgba(30, 41, 59, 0.6); --text-main: #f8fafc;
      --text-muted: #94a3b8; --border: rgba(255, 255, 255, 0.1);
    }
    body { background: linear-gradient(135deg, #0f2027 0%, #203a43 50%, #2c5364 100%); color: var(--text-main); font-family: 'PingFang SC', sans-serif; padding: 30px; width: 700px; margin: 0; box-sizing: border-box; }
    .glass-card { background: var(--panel-bg); border: 1px solid var(--border); border-top: 1px solid rgba(255,255,255,0.2); border-radius: 16px; box-shadow: 0 10px 30px rgba(0,0,0,0.5); backdrop-filter: blur(12px); padding: 25px; margin-bottom: 25px; }
    .header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
    .title { font-size: 26px; font-weight: bold; background: linear-gradient(to right, var(--primary), var(--secondary)); -webkit-background-clip: text; color: transparent; margin: 0; }
    .status-badge { display: flex; align-items: center; background: rgba(0,176,155,0.2); border: 1px solid var(--success); color: var(--success); padding: 5px 15px; border-radius: 20px; font-size: 14px; font-weight: bold; }
    .status-dot { width: 8px; height: 8px; background: var(--success); border-radius: 50%; margin-right: 8px; box-shadow: 0 0 8px var(--success); }
    .stats-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; }
    .stat-item { text-align: center; padding: 15px 0; position: relative; }
    .stat-item:not(:last-child)::after { content: ''; position: absolute; right: 0; top: 20%; height: 60%; width: 1px; background: var(--border); }
    .stat-val { font-size: 28px; font-weight: bold; font-family: 'Trebuchet MS', sans-serif; color: #fff; text-shadow: 0 0 10px rgba(255,255,255,0.3); }
    .stat-lbl { font-size: 13px; color: var(--text-muted); margin-top: 8px; text-transform: uppercase; letter-spacing: 1px; }
    .progress-wrap { margin-top: 25px; }
    .progress-header { display: flex; justify-content: space-between; font-size: 13px; color: var(--text-muted); margin-bottom: 8px; }
    .progress-bar-bg { width: 100%; height: 8px; background: rgba(0,0,0,0.4); border-radius: 4px; overflow: hidden; box-shadow: inset 0 1px 3px rgba(0,0,0,0.5); }
    .progress-bar-fill { height: 100%; border-radius: 4px; transition: width 0.5s ease; box-shadow: 0 0 10px rgba(0,242,254,0.5); }
    .section-title { font-size: 18px; font-weight: bold; margin-bottom: 15px; display: flex; align-items: center; color: #fff; }
    .section-title::before { content: ''; width: 4px; height: 18px; background: var(--primary); margin-right: 10px; border-radius: 2px; }
    .log-list { display: flex; flex-direction: column; gap: 12px; }
    .log-item { display: flex; align-items: center; padding: 15px; background: rgba(0,0,0,0.25); border-radius: 12px; border: 1px solid transparent; transition: all 0.3s; }
    .log-item:nth-child(1) { border-color: rgba(0,242,254,0.3); background: rgba(0,242,254,0.05); }
    .log-icon { width: 40px; height: 40px; border-radius: 10px; margin-right: 15px; box-shadow: 0 4px 10px rgba(79,172,254,0.3); flex-shrink: 0; overflow: hidden; background: #000; }
    .log-icon img { width: 100%; height: 100%; object-fit: cover; }
    .log-info { flex: 1; }
    .log-model { font-size: 16px; font-weight: bold; color: var(--text-main); margin-bottom: 4px; }
    .log-meta { font-size: 12px; color: var(--text-muted); display: flex; gap: 15px; }
    .log-quota { text-align: right; }
    .quota-val { font-size: 18px; font-weight: bold; color: var(--primary); font-family: 'Trebuchet MS', sans-serif; }
    .quota-lbl { font-size: 11px; color: var(--text-muted); margin-top: 4px; }
    `;
  }

  buildHtml(limit, used, remaining, logs, botUin) {
    const percent = limit > 0 ? Math.min((used / limit) * 100, 100).toFixed(1) : 0;
    const progressColor = percent > 80 ? 'linear-gradient(90deg, #f093fb 0%, #f5576c 100%)' : 'linear-gradient(90deg, #4facfe 0%, #00f2fe 100%)';

    let html = `<!DOCTYPE html><html lang="zh"><head><meta charset="UTF-8"><style>${this.getCommonCSS()}</style></head><body>
    <div class="glass-card">
      <div class="header"><h1 class="title">API 运行状态监测看板</h1><div class="status-badge"><div class="status-dot"></div>服务在线</div></div>
      <div class="stats-grid">
        <div class="stat-item"><div class="stat-val">$${limit.toFixed(2)}</div><div class="stat-lbl">总限额 (Hard Limit)</div></div>
        <div class="stat-item"><div class="stat-val" style="color: #ff758c;">$${used.toFixed(2)}</div><div class="stat-lbl">已消耗 (Total Usage)</div></div>
        <div class="stat-item"><div class="stat-val" style="color: #00b09b;">$${remaining.toFixed(2)}</div><div class="stat-lbl">剩余可用 (Remaining)</div></div>
      </div>
      <div class="progress-wrap">
        <div class="progress-header"><span>额度消耗比例</span><span style="color: #fff; font-weight: bold;">${percent}%</span></div>
        <div class="progress-bar-bg"><div class="progress-bar-fill" style="width: ${percent}%; background: ${progressColor};"></div></div>
      </div>
    </div>
    <div class="glass-card" style="padding: 20px 25px;"><div class="section-title">最新调用日志 (Top 5)</div><div class="log-list">`;

    if (logs.length === 0) {
      html += `<div style="text-align: center; color: var(--text-muted); padding: 20px;">暂无调用记录</div>`;
    } else {
      logs.forEach((item) => {
        const time = new Date(item.created_at * 1000).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
        const actualCost = (item.quota / 500000).toFixed(6);

        html += `
        <div class="log-item">
          <div class="log-icon"><img src="https://q1.qlogo.cn/g?b=qq&nk=${botUin}&s=100" onerror="this.src='https://q1.qlogo.cn/g?b=qq&nk=10001&s=100'" /></div>
          <div class="log-info">
            <div class="log-model">${item.model_name} <span style="font-size: 12px; background: rgba(255,255,255,0.1); padding: 2px 6px; border-radius: 4px; margin-left: 8px; font-weight: normal; color: #cbd5e1;">${item.token_name}</span></div>
            <div class="log-meta"><span>⏱️ ${time}</span><span>⚡ 耗时 ${item.use_time}s</span><span>📝 提示词 ${item.prompt_tokens} | 补全 ${item.completion_tokens}</span></div>
          </div>
          <div class="log-quota"><div class="quota-val">$${actualCost}</div><div class="quota-lbl">实际花费</div></div>
        </div>`;
      });
    }
    html += `</div></div></body></html>`;
    return html;
  }

  buildTextMsg(limit, used, remaining, logs) {
    let msg = `📊 中转站 API 状态报告\n`;
    msg += `=======================\n`;
    msg += `💰 总限额：$${limit.toFixed(2)}\n`;
    msg += `🔥 已消耗：$${used.toFixed(2)}\n`;
    msg += `🟢 剩余可用：$${remaining.toFixed(2)}\n\n`;

    if (logs && logs.length > 0) {
      msg += `📋 最近调用记录 (Top 5)：\n`;
      logs.forEach((item, index) => {
        const time = new Date(item.created_at * 1000).toLocaleString('zh-CN', {
          month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'
        });
        const actualCost = (item.quota / 500000).toFixed(6);

        msg += `\n${index + 1}️⃣ [${item.token_name || '未知'}] | 耗时: ${item.use_time}s`;
        msg += `\n🤖 模型: ${item.model_name}`;
        msg += `\n⏱️ 时间: ${time}`;
        msg += `\n🪙 花费: $${actualCost} (提示词 ${item.prompt_tokens} | 补全 ${item.completion_tokens})\n`;
      });
    } else {
      msg += `📋 暂无最近调用日志数据。`;
    }
    return msg;
  }

  async generateImage(htmlTemplate, prefix = 'api_dashboard') {
    const saveDir = path.join(this.dataDir, 'api_temp');
    ensureDir(saveDir);

    const htmlFileName = `${prefix}_${Date.now()}.html`;
    const htmlPath = path.resolve(`${saveDir}/${htmlFileName}`);
    fs.writeFileSync(htmlPath, htmlTemplate, 'utf-8');

    let finalImg = null;
    const fileUrl = `file:///${htmlPath.replace(/\\/g, '/')}`;

    try {
      const body = {
        file: fileUrl,
        selector: 'body',
        type: 'png',
        quality: 100,
        encoding: 'base64',
        pageGotoParams: { waitUntil: 'networkidle0' }
      };

      const response = await fetchWithTimeout(this.renderConfig.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', authorization: this.renderConfig.token },
        body: JSON.stringify(body)
      }, 3000);

      if (response.ok) {
        const base64Body = await response.text();
        finalImg = base64Body.startsWith('base64://') ? base64Body : `base64://${base64Body}`;
        try {
          const jsonRes = JSON.parse(base64Body);
          if (jsonRes && jsonRes.data) finalImg = `base64://${jsonRes.data}`;
        } catch {}
      } else {
        this.logger.warn(`[API查询] Karin渲染失败 (HTTP ${response.status})，准备降级。`);
      }
    } catch {
      this.logger.warn('[API查询] Karin渲染服务不可达，转为内置渲染...');
    }

    if (!finalImg && this.puppeteerPath) {
      try {
        const puppeteer = (await import(pathToFileURL(this.puppeteerPath).href)).default;
        if (puppeteer && puppeteer.browser) {
          const browser = await puppeteer.browserInit() || puppeteer.browser;
          if (browser) {
            const page = await browser.newPage();
            await page.goto(fileUrl, { waitUntil: 'networkidle0', timeout: 8000 });
            finalImg = await page.screenshot({ type: 'png', fullPage: true });
            await page.close();
            this.logger.log('[API查询] 已使用内置 Puppeteer 完成渲染。');
          }
        }
      } catch (err) {
        this.logger.error(`[API查询] 内置 Puppeteer 渲染也失败了: ${err.message}`);
      }
    }

    setTimeout(() => {
      if (fs.existsSync(htmlPath)) fs.unlinkSync(htmlPath);
    }, 5000);

    return finalImg;
  }

  toImageSegment(img) {
    if (!img) return null;
    if (Buffer.isBuffer(img)) return this.segment.image(`base64://${img.toString('base64')}`);
    if (typeof img === 'string') {
      if (img.startsWith('base64://') || img.startsWith('http') || img.startsWith('data:image')) {
        return this.segment.image(img);
      }
      return this.segment.image(`base64://${img}`);
    }
    return this.segment.image(img);
  }

  async queryApi(e) {
    if (!e.isMaster) return e.reply(`哼唧，这是主人的专属面板，${this.botName}不能随便给你看哦~ 🙅‍♀️`);

    if (!this.apiKey) {
      return e.reply('⚠️ 尚未配置 API 密钥，请在插件顶部设置。');
    }

    await e.reply('正在抓取接口数据，请稍候...');

    try {
      const subRes = await fetchWithProxy(`${this.balanceBaseUrl}/v1/dashboard/billing/subscription`, {
        headers: { Authorization: `Bearer ${this.apiKey}` }
      }, this.networkConfig);
      const subData = await subRes.json();

      const now = new Date();
      const endDate = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate() + 1}`;
      const startDate = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
      const startStr = `${startDate.getFullYear()}-${startDate.getMonth() + 1}-${startDate.getDate()}`;

      const usageRes = await fetchWithProxy(`${this.balanceBaseUrl}/v1/dashboard/billing/usage?start_date=${startStr}&end_date=${endDate}`, {
        headers: { Authorization: `Bearer ${this.apiKey}` }
      }, this.networkConfig);
      const usageData = await usageRes.json();

      const logRes = await fetchWithProxy(`${this.balanceBaseUrl}/api/log/token?key=${this.apiKey}`, {}, this.networkConfig);
      const logData = await logRes.json();

      const hardLimit = subData.hard_limit_usd || 0;
      const totalUsage = (usageData.total_usage || 0) / 100;
      const remaining = Math.max(0, hardLimit - totalUsage);

      let recentLogs = [];
      if (logData && logData.data && logData.data.length > 0) {
        const sortedLogs = logData.data.sort((a, b) => b.created_at - a.created_at);
        recentLogs = sortedLogs.slice(0, 5);
      }

      const botUin = typeof Bot !== 'undefined' ? Bot.uin : (global.Bot ? global.Bot.uin : 10001);
      const htmlTemplate = this.buildHtml(hardLimit, totalUsage, remaining, recentLogs, botUin);
      const img = await this.generateImage(htmlTemplate, 'api_dashboard');

      if (img) {
        await e.reply(this.toImageSegment(img));
      } else {
        this.logger.warn('[API查询] 所有图片渲染均失败，已降级为纯文本输出。');
        const textMsg = this.buildTextMsg(hardLimit, totalUsage, remaining, recentLogs);
        await e.reply(textMsg);
      }
    } catch (error) {
      this.logger.error(`API额度查询失败: ${error}`);
      return e.reply('❌ 查询失败，请检查网络连接、API 密钥或后台报错日志。');
    }
  }
}

class GenerationService {
  constructor({
    botName,
    apiUrl,
    apiKey,
    modelName,
    imageApiUrl,
    imageModelName,
    apiTimeout,
    bnnMaxCount,
    convertImageToBase64,
    useImageProxy,
    saveImgDir,
    networkConfig = {},
    segment,
    stores,
    presets,
    logger = console
  }) {
    this.botName = botName;
    this.apiUrl = apiUrl;
    this.apiKey = apiKey;
    this.modelName = modelName;
    this.imageApiUrl = imageApiUrl;
    this.imageModelName = imageModelName;
    this.apiTimeout = apiTimeout;
    this.bnnMaxCount = bnnMaxCount;
    this.convertImageToBase64 = convertImageToBase64;
    this.useImageProxy = useImageProxy;
    this.saveImgDir = saveImgDir;
    this.networkConfig = networkConfig;
    this.segment = segment;
    this.stores = stores;
    this.presets = presets;
    this.logger = logger;
  }

  getUsageId(e) {
    return this.stores.getUsageId(e);
  }

  getUserId(e) {
    return this.stores.getUserId(e);
  }

  async updateResourcesHandler(e) {
    if (!e.isMaster) return e.reply(`哼唧，只有主人才能更新${this.botName}的魔法书哦~ 🙅‍♀️`);

    await e.reply('正在拉取最新焚决预设（GitHub → 云端 → 内置），请稍等...', true);
    const jsonSuccess = await this.presets.refresh();

    if (!jsonSuccess) {
      return e.reply('更新失败啦，所有源均不可用，请查看后台控制台日志。🥺', true);
    }

    await e.reply(`✅ 魔法书更新成功！\n已加载 ${this.presets.presetGroup.length} 条神奇咒语。✨`, true);
    return true;
  }

  async addUsageCount(e) {
    if (!e.isMaster) return e.reply(`哼唧，这个是主人的专属魔法，${this.botName}不能听你的哦~ 🙅‍♀️`);

    const rawMsg = e.msg.replace(/^#绘图增加次数/, '').trim();
    const parts = rawMsg.split(/\s+/);
    const count = parseInt(parts[0] || 0);

    if (isNaN(count) || count <= 0) return e.reply('唔...充值的次数必须是正整数才行呀！✨');

    let targetId = null;
    let typeStr = '';

    if (e.at) {
      targetId = `user_${e.at}`;
      typeStr = `用户 ${e.at}`;
    } else if (parts[1]) {
      if (parts[1].toLowerCase().startsWith('u')) {
        const uid = parts[1].substring(1);
        targetId = `user_${uid}`;
        typeStr = `用户 ${uid}`;
      } else {
        targetId = parts[1];
        typeStr = `群 ${targetId}`;
      }
    } else if (e.isGroup) {
      targetId = String(e.group_id);
      typeStr = '本群';
    } else {
      targetId = `user_${e.user_id}`;
      typeStr = '你(专属)';
    }

    const current = await this.stores.getUsageCount(targetId);
    await this.stores.setUsageCount(targetId, current + count);
    await e.reply(`好耶！${this.botName}已经为 ${typeStr} 增加了 ${count} 次魔法✨\n🎁 当前剩余：${current + count} 次哟~ 💖`);
  }

  async queryUsageCount(e) {
    await e.reply(`${this.botName}正在翻看账本，请稍等哦… 📖`);

    const todayGenerated = await this.stores.getTodayGeneratedCount();
    const historyTotal = await this.stores.getHistoryTotalCount();

    let targetId = null;
    let typeStr = '';
    const rawMsg = e.msg.replace(/^#绘图查询次数/, '').trim();

    if (e.at) {
      targetId = `user_${e.at}`;
      typeStr = `用户 ${e.at}`;
    } else if (e.isMaster && rawMsg) {
      if (rawMsg.toLowerCase().startsWith('u')) {
        const uid = rawMsg.match(/\d+/)?.[0];
        if (uid) {
          targetId = `user_${uid}`;
          typeStr = `用户 ${uid}`;
        }
      } else {
        const gid = rawMsg.match(/\d+/)?.[0];
        if (gid) {
          targetId = gid;
          typeStr = `群 ${gid}`;
        }
      }
    }

    if (!targetId) {
      if (e.isGroup) {
        const groupCount = await this.stores.getUsageCount(String(e.group_id));
        const userCount = await this.stores.getUsageCount(`user_${e.user_id}`);
        await e.reply(`本群的剩余魔法次数：${groupCount} 次 ✨\n你个人的专属魔法次数：${userCount} 次 🎁\n\n📊 ${this.botName}今日全服作画：${todayGenerated}张\n🏆 ${this.botName}历史总共作画：${historyTotal}张`);
        return;
      }

      targetId = `user_${e.user_id}`;
      typeStr = '你的专属';
    }

    const count = await this.stores.getUsageCount(targetId);
    await e.reply(`${typeStr} 的剩余魔法次数：${count} 次 ✨\n\n📊 ${this.botName}今日全服作画：${todayGenerated}张\n🏆 ${this.botName}历史总共作画：${historyTotal}张`);
  }

  async queryAllCounts(e) {
    if (!e.isMaster) return e.reply(`哼唧，这个是主人的专属魔法，${this.botName}不能听你的哦~ 🙅‍♀️`);

    const cfg = this.stores.getUsageCountConfig();
    const list = Object.entries(cfg.users).filter(([_, count]) => count > 0).sort((a, b) => b[1] - a[1]);

    if (list.length === 0) return e.reply(`报告主人！${this.botName}的账本上还没有任何次数记录哦~ 📝`);

    const total = list.reduce((acc, cur) => acc + cur[1], 0);
    const info = [`📊 ${this.botName}的魔法账本：`, `总计分配: ${total} 次`, '----------------'];

    list.slice(0, 50).forEach((item, i) => {
      const typeLabel = item[0].startsWith('user_') ? `用户 ${item[0].substring(5)}` : `群 ${item[0]}`;
      info.push(`${i + 1}. ${typeLabel}: ${item[1]} 次`);
    });

    if (list.length > 50) info.push(`...以及其他 ${list.length - 50} 个目标`);

    const forwardMsg = await makeForwardMsg(e, info, `${this.botName}的魔法账本`);
    await e.reply(forwardMsg || info.join('\n'));
  }

  async deleteUsageCount(e) {
    if (!e.isMaster) return e.reply(`哼唧，这个是主人的专属魔法，${this.botName}不能听你的哦~ 🙅‍♀️`);
    let targetId = null;
    let typeStr = '';

    if (e.at) {
      targetId = `user_${e.at}`;
      typeStr = `用户 ${e.at}`;
    } else {
      const rawMsg = e.msg.replace(/^#绘图删除次数/, '').trim();
      if (rawMsg) {
        if (rawMsg.toLowerCase().startsWith('u')) {
          const uid = rawMsg.match(/\d+/)?.[0];
          if (uid) {
            targetId = `user_${uid}`;
            typeStr = `用户 ${uid}`;
          }
        } else {
          const gid = rawMsg.match(/\d+/)?.[0];
          if (gid) {
            targetId = gid;
            typeStr = `群 ${gid}`;
          }
        }
      }
    }

    if (!targetId) {
      if (e.isGroup) {
        targetId = String(e.group_id);
        typeStr = '本群';
      } else {
        return e.reply(`${this.botName}不知道你要清零谁，请指定一下哦：#绘图删除次数 <群号/uQQ号/@某人> 🧹`);
      }
    }

    const cfg = this.stores.getUsageCountConfig();
    if (cfg.users[targetId]) {
      delete cfg.users[targetId];
      this.stores.saveUsageCountConfig(cfg);
      await e.reply(`呼~ ${this.botName}已经把 ${typeStr} 的魔法次数清空啦！🧹`);
    } else {
      await e.reply(`咦？${typeStr} 还没有${this.botName}的次数记录呢 🐾`);
    }
  }

  async deleteAllCounts(e) {
    if (!e.isMaster) return e.reply(`哼唧，这个是主人的专属魔法，${this.botName}不能听你的哦~ 🙅‍♀️`);
    const cfg = this.stores.getUsageCountConfig();
    cfg.users = {};
    this.stores.saveUsageCountConfig(cfg);
    await e.reply(`好啦！${this.botName}已经把全服所有的次数记录都打扫干净啦！✨`);
  }

  async enableSaveImg(e) {
    if (!e.isMaster) return e.reply('哼唧，只有主人才能开启存图哦~ 🙅‍♀️');
    this.stores.setSaveImgEnabled(true);
    ensureDir(this.saveImgDir);
    await e.reply('✅ 已开启bnn存图！生成的图片会保存到本地 data/generated_images/ 目录 📁');
    return true;
  }

  async disableSaveImg(e) {
    if (!e.isMaster) return e.reply('哼唧，只有主人才能关闭存图哦~ 🙅‍♀️');
    this.stores.setSaveImgEnabled(false);
    await e.reply('✅ 已关闭bnn存图！后续生成的图片不再保存到本地 🚫');
    return true;
  }

  async takeSourceMsg(e, { img } = {}) {
    let source = '';
    if (e.getReply) {
      source = await e.getReply();
    } else if (e.source) {
      if (e.group?.getChatHistory) {
        source = (await e.group.getChatHistory(e.source.seq, 1)).pop();
      } else if (e.friend?.getChatHistory) {
        source = (await e.friend.getChatHistory(e.source.time, 1)).pop();
      }
    }
    if (!source) return false;

    if (img) {
      const imgArr = [];
      for (const i of source.message || []) {
        if (i.type === 'image') imgArr.push(i.url);
      }
      return imgArr.length > 0 ? imgArr : false;
    }
    return source;
  }

  async getImageUrls(e, useAvatarFallback = true) {
    const imageUrlList = [];

    if (e.getReply || e.source) {
      const replyImgs = await this.takeSourceMsg(e, { img: true });
      if (replyImgs && replyImgs.length > 0) imageUrlList.push(...replyImgs);
    }

    const imgSegments = e.message.filter(m => m.type === 'image');
    if (imgSegments.length > 0) {
      for (const imgSeg of imgSegments) {
        if (imgSeg.url) imageUrlList.push(imgSeg.url);
      }
    }

    const atSegments = e.message.filter(m => m.type === 'at');
    const atQQs = atSegments.map(atSeg => atSeg.qq).filter(qq => qq);

    for (const qq of atQQs) {
      const isGhostAt = e.source && String(qq) === String(e.source.user_id);
      if (!isGhostAt || imageUrlList.length === 0) {
        const avatarUrl = getAvatarUrl(qq);
        imageUrlList.push(avatarUrl);
      }
    }

    if (imageUrlList.length === 0 && useAvatarFallback) {
      const avatarUrl = getAvatarUrl(e.user_id);
      imageUrlList.push(avatarUrl);
    }
    return [...new Set(imageUrlList)];
  }

  async saveGeneratedImage(imgData, e, index = 0) {
    if (!this.stores.isSaveImgEnabled()) return;
    try {
      ensureDir(this.saveImgDir);
      const now = new Date();
      const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
      const timeStr = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
      const userId = e.user_id || 'unknown';
      const filename = `${dateStr}_${timeStr}_${userId}_${index}.png`;
      const filepath = path.join(this.saveImgDir, filename);

      let buffer;
      if (imgData.b64_json) {
        buffer = Buffer.from(imgData.b64_json, 'base64');
      } else if (imgData.url) {
        const base64Data = await urlToBase64(imgData.url, this.networkConfig);
        buffer = Buffer.from(base64Data, 'base64');
      }

      if (buffer) {
        fs.writeFileSync(filepath, buffer);
        this.logger.log(`[Painting] 💾 图片已保存: ${filename}`);
      }
    } catch (err) {
      this.logger.error(`[Painting] 存图失败: ${err.message}`);
    }
  }

  async consumeQuota(e, cost, todayCount) {
    if (e.isMaster) {
      return `\n📊 全服作画：${todayCount}张\n👑 主人拥有无限魔法！`;
    }

    const groupId = this.getUsageId(e);
    const userId = this.getUserId(e);
    const groupCount = groupId ? await this.stores.getUsageCount(groupId) : 0;
    const userCount = await this.stores.getUsageCount(userId);

    if (groupCount >= cost) {
      await this.stores.decreaseUsageCount(groupId, cost);
      return `\n📊 全服作画：${todayCount}张\n🎁 本群魔法余量：${groupCount - cost}次`;
    }

    let remaining = cost;
    if (groupCount > 0) {
      await this.stores.decreaseUsageCount(groupId, groupCount);
      remaining -= groupCount;
    }
    await this.stores.decreaseUsageCount(userId, remaining);
    return `\n📊 全服作画：${todayCount}张\n🎁 你的专属魔法余量：${userCount - remaining}次`;
  }

  toImageSegment(img) {
    if (!img) return null;
    if (Buffer.isBuffer(img)) return this.segment.image(`base64://${img.toString('base64')}`);
    if (typeof img === 'string') {
      if (img.startsWith('base64://') || img.startsWith('http')) return this.segment.image(img);
      if (img.startsWith('data:image/')) return this.segment.image(img.replace(/^data:image\/\w+;base64,/, 'base64://'));
      return this.segment.image(`base64://${img}`);
    }
    return this.segment.image(img);
  }

  async postJsonWithRetry(url, payload, maxRetries = 3) {
    let lastError = null;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      if (attempt > 1) await sleep(Math.min(1000 * attempt, 5000));
      try {
        const res = await fetchWithProxy(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` },
          body: JSON.stringify(payload)
        }, this.networkConfig);

        let data;
        try {
          data = await res.json();
        } catch (parseErr) {
          lastError = { reason: `响应解析失败(${res.status})`, error: parseErr.message };
          continue;
        }

        if (data.error) {
          lastError = { reason: 'API返回错误', error: data.error.message || '未知API错误' };
          continue;
        }

        return data;
      } catch (err) {
        lastError = { reason: '请求失败', error: String(err), attempt };
      }
    }

    const error = new Error(lastError?.error || lastError?.reason || '未知错误');
    error.details = lastError;
    throw error;
  }

  async callApiAndReply(e, payload, startTime, presetName = '', cost = 1) {
    const maxRetries = 3;
    let lastError = null;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      if (attempt > 1) await sleep(Math.min(1000 * attempt, 5000));
      try {
        const data = await this.postJsonWithRetry(this.apiUrl, payload, 1);
        const extractedImages = extractImagesFromResponse(data);
        const genImageUrl = extractedImages.length > 0 ? extractedImages[0] : null;

        if (genImageUrl) {
          let processedImageUrl = genImageUrl;
          if (this.convertImageToBase64 && genImageUrl.startsWith('http')) {
            const base64Data = await urlToBase64(genImageUrl, this.networkConfig);
            processedImageUrl = `base64://${base64Data}`;
          } else if (genImageUrl.startsWith('data:image/')) {
            const base64Data = genImageUrl.split(',')[1];
            processedImageUrl = `base64://${base64Data}`;
          }

          const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
          const todayCount = await this.stores.increaseTodayGeneratedCount();
          const countInfo = await this.consumeQuota(e, cost, todayCount);
          const replyText = presetName
            ? `\n✨ 铛铛铛！画好啦，耗时 ${elapsed}s ｜类型：${presetName}${countInfo}`
            : `\n✨ 铛铛铛！画好啦，耗时 ${elapsed}s ${countInfo}`;

          const imgSegment = this.toImageSegment(processedImageUrl);
          await e.reply([imgSegment, { type: 'text', text: replyText }]);
          return;
        }

        lastError = { reason: '响应中未找到图片数据', content: data?.choices?.[0]?.message?.content || '无内容' };
      } catch (err) {
        lastError = { reason: '请求失败', error: String(err), attempt };
      }
    }

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
    await e.reply(`呜呜呜...画画失败了 (${elapsed}s，尝试了${maxRetries}次)\n💣 报错啦: ${lastError?.reason || '未知'}\n🔍 小本本记录: ${lastError?.error || lastError?.content || '无'} 🥺`);
  }

  async requestSingleImage(prompt, maxRetries = 3) {
    let lastError = null;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      if (attempt > 1) await sleep(Math.min(1000 * attempt, 5000));
      try {
        const data = await this.postJsonWithRetry(this.imageApiUrl, {
          model: this.imageModelName,
          prompt,
          n: 1,
          size: '1024x1024'
        }, 1);

        const imgData = data.data && data.data[0];
        if (!imgData) throw new Error('响应中未找到图片数据');
        return imgData;
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError || new Error('生成失败');
  }

  async requestResponsesImage(responsesPayload, maxRetries = 3) {
    let lastError = null;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      if (attempt > 1) await sleep(Math.min(1000 * attempt, 5000));
      try {
        const data = await this.postJsonWithRetry(this.apiUrl.replace('/v1/chat/completions', '/v1/responses'), responsesPayload, 1);
        let imgBase64 = null;
        for (const item of (data.output || [])) {
          if (item.type === 'image_generation_call' && item.result) {
            imgBase64 = item.result;
            break;
          }
        }
        if (!imgBase64) throw new Error('响应中未找到图片数据');
        return imgBase64;
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError || new Error('生成失败');
  }

  async makeFigurine(e) {
    if (!e.isMaster) {
      const groupId = this.getUsageId(e);
      const userId = this.getUserId(e);
      const groupCount = groupId ? await this.stores.getUsageCount(groupId) : 0;
      const userCount = await this.stores.getUsageCount(userId);

      if (groupCount < 1 && userCount < 1) {
        if (!groupId) await e.reply(`呜呜，这个魔法需要消耗次数哦，你的专属次数不足啦，快去请主人充值吧~ 🎀`);
        else await e.reply(`哎呀，本群和你的专属魔法次数都已经用完啦，快去请主人给${this.botName}充值吧~ ✨`);
        return;
      }
    }

    const startTime = Date.now();
    const cmdMatch = e.msg.match(this.presets.presetReg);
    if (!cmdMatch) return;

    const cmd = cmdMatch[1];
    const preset = this.presets.findPreset(cmd);
    if (!preset) return;

    const prompt = preset.prompt;
    const presetName = preset.keywords[0];

    await e.reply(`🪄 ${this.botName}收到 [${presetName}] 指令啦，正在为你施展魔法，请稍等哦… 🎨`);

    const imageUrlList = await this.getImageUrls(e, true);
    if (preset.needImage && imageUrlList.length === 0) {
      await e.reply('呀，这个魔法需要你发送一张参考图片给我哦~ 🖼️');
      return;
    }

    const imageUrl = imageUrlList[0];
    let finalImageUrl = imageUrl;

    if (this.convertImageToBase64) {
      let base64Data = null;
      for (let retry = 0; retry < 2; retry++) {
        try {
          base64Data = await urlToBase64(imageUrl, this.networkConfig);
          break;
        } catch (err) {
          this.logger.error(`图片转Base64失败(第${retry + 1}次): ${err.message || err}`);
          if (retry === 0) await sleep(1000);
        }
      }
      if (base64Data) {
        finalImageUrl = `data:image/jpeg;base64,${base64Data}`;
      } else {
        await e.reply(`${this.botName}获取你发的图片失败了（可能图片已过期），请重新发送图片试试哦~ 🥺`);
        return;
      }
    } else {
      finalImageUrl = getSafeImageUrl(imageUrl, this.useImageProxy);
    }

    const payload = {
      model: this.modelName,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: finalImageUrl } }
          ]
        }
      ],
      max_tokens: 1000,
      stream: false
    };

    await this.callApiAndReply(e, payload, startTime, presetName);
  }

  async makeBnn(e) {
    if (!e.isMaster) {
      const groupId = this.getUsageId(e);
      const userId = this.getUserId(e);
      const groupCount = groupId ? await this.stores.getUsageCount(groupId) : 0;
      const userCount = await this.stores.getUsageCount(userId);

      if (groupCount < 1 && userCount < 1) {
        if (!groupId) await e.reply(`呜呜，${this.botName}的这个魔法需要消耗次数哦，你的专属次数不足，快去请主人充值吧~ 🎀`);
        else await e.reply(`哎呀，本群和你的专属魔法次数都已经用完啦，快去请主人给${this.botName}充值吧~ ✨`);
        return;
      }
    }

    const startTime = Date.now();
    const match = e.msg.match(/^#bnn(\d*)\s+([\s\S]+)$/);
    if (!match || !match[2]) {
      await e.reply('格式不对啦！正确咒语是：#bnn <提示词> [图片] 或 #bnn3 <提示词> 生成多张 🪄');
      return;
    }

    let genCount = match[1] ? parseInt(match[1]) : 1;
    if (isNaN(genCount) || genCount < 1) genCount = 1;
    if (genCount > this.bnnMaxCount) {
      await e.reply(`最多一次生成 ${this.bnnMaxCount} 张哦，${this.botName}帮你调整到 ${this.bnnMaxCount} 张啦~ 🎨`);
      genCount = this.bnnMaxCount;
    }

    const prompt = match[2].trim();

    if (!e.isMaster) {
      const groupId = this.getUsageId(e);
      const userId = this.getUserId(e);
      const groupCount = groupId ? await this.stores.getUsageCount(groupId) : 0;
      const userCount = await this.stores.getUsageCount(userId);
      const totalAvailable = groupCount + userCount;
      if (totalAvailable < genCount) {
        await e.reply(`你的剩余次数(${totalAvailable})不够生成 ${genCount} 张哦，${this.botName}帮你调整到 ${totalAvailable} 张~ 🎁`);
        genCount = totalAvailable;
        if (genCount < 1) return;
      }
    }

    const imageUrlList = await this.getImageUrls(e, false);
    const originalCount = imageUrlList.length;
    let replyMessage = '';

    if (originalCount === 0) {
      replyMessage = genCount > 1
        ? `收到！${this.botName}正在生成 ${genCount} 张图，请耐心等待哦… 💭✨`
        : `收到！${this.botName}正在根据提示词闭眼想象，马上画出来哦… 💭✨`;
    } else if (originalCount > 5) {
      imageUrlList.splice(5);
      replyMessage = genCount > 1
        ? `哇！图片太多啦，${this.botName}挑了前 5 张，正在生成 ${genCount} 张图… 🪄`
        : `哇！图片太多啦，${this.botName}挑了前 5 张，结合提示词开始施展魔法啦… 🪄`;
    } else {
      replyMessage = genCount > 1
        ? `收到 ${originalCount} 张图片！${this.botName}正在生成 ${genCount} 张图，请稍等… 🎨`
        : `收到 ${originalCount} 张图片！${this.botName}正在结合提示词努力作画中… 🎨`;
    }

    await e.reply(replyMessage);

    const contentPayload = [{ type: 'text', text: prompt }];
    let failedImages = 0;

    for (const url of imageUrlList) {
      let finalUrl = url;
      if (this.convertImageToBase64) {
        let base64Data = null;
        for (let retry = 0; retry < 2; retry++) {
          try {
            base64Data = await urlToBase64(url, this.networkConfig);
            break;
          } catch (err) {
            this.logger.error(`图片转Base64失败(第${retry + 1}次): ${err.message || err}`);
            if (retry === 0) await sleep(1000);
          }
        }
        if (base64Data) {
          finalUrl = `data:image/jpeg;base64,${base64Data}`;
        } else {
          this.logger.error('[Painting] 图片下载彻底失败，跳过该图:', url);
          failedImages++;
          continue;
        }
      } else {
        finalUrl = getSafeImageUrl(url, this.useImageProxy);
      }
      contentPayload.push({ type: 'image_url', image_url: { url: finalUrl } });
    }

    if (failedImages > 0 && contentPayload.length <= 1) {
      await e.reply(`${this.botName}获取你发的图片失败了（可能图片已过期），请重新发送图片试试哦~ 🥺`);
      return;
    }
    if (failedImages > 0) {
      await e.reply(`⚠️ 有 ${failedImages} 张图片获取失败，${this.botName}用剩余的图片继续画哦~`);
    }

    if (genCount === 1 && originalCount === 0) {
      const imgPromptSingle = prompt;
      try {
        const imgData = await this.requestSingleImage(imgPromptSingle);
        await this.saveGeneratedImage(imgData, e, 0);

        let imgSegment;
        if (imgData.b64_json) {
          imgSegment = this.segment.image(`base64://${imgData.b64_json}`);
        } else if (imgData.url) {
          if (this.convertImageToBase64) {
            const base64Data = await urlToBase64(imgData.url, this.networkConfig);
            imgSegment = this.segment.image(`base64://${base64Data}`);
          } else {
            imgSegment = this.segment.image(imgData.url);
          }
        } else {
          await e.reply('生成失败: 响应中未找到图片数据');
          return;
        }

        const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
        const todayCount = await this.stores.increaseTodayGeneratedCount();
        const countInfo = await this.consumeQuota(e, 1, todayCount);
        const replyText = `\n✨ 铛铛铛！画好啦，耗时 ${elapsed}s ｜类型：${originalCount === 0 ? '文生图' : '自定义创作'}${countInfo}`;
        await e.reply([replyText, imgSegment]);
      } catch (err) {
        await e.reply(`生成失败: ${err.message || err}`);
      }
      return;
    }

    if (genCount > 1 && originalCount === 0) {
      const results = [];
      let successCount = 0;
      const maxRetries = 3;

      for (let i = 0; i < genCount; i++) {
        let lastError = null;
        let generated = false;

        for (let attempt = 1; attempt <= maxRetries; attempt++) {
          if (attempt > 1) await sleep(Math.min(1000 * attempt, 5000));
          try {
            const imgData = await this.requestSingleImage(prompt, 1);
            await this.saveGeneratedImage(imgData, e, i);

            let imgSegment;
            if (imgData.b64_json) {
              imgSegment = this.segment.image(`base64://${imgData.b64_json}`);
            } else if (imgData.url) {
              if (this.convertImageToBase64) {
                const base64Data = await urlToBase64(imgData.url, this.networkConfig);
                imgSegment = this.segment.image(`base64://${base64Data}`);
              } else {
                imgSegment = this.segment.image(imgData.url);
              }
            } else {
              lastError = '响应中未找到图片数据';
              continue;
            }

            results.push(imgSegment);
            successCount++;
            generated = true;
            break;
          } catch (err) {
            lastError = String(err);
            continue;
          }
        }

        if (!generated) {
          results.push({ type: 'text', text: `第 ${i + 1} 张生成失败: ${lastError}` });
        }
      }

      const cost = successCount;
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);

      if (successCount > 0) {
        await this.stores.increaseTodayGeneratedCount(successCount);
        const todayCount = await this.stores.getTodayGeneratedCount();
        const countInfo = await this.consumeQuota(e, cost, todayCount);

        const forwardMsgList = [...results];
        forwardMsgList.push(`✨ 铛铛铛！${successCount}/${genCount} 张画好啦，总耗时 ${elapsed}s${countInfo}`);

        const forwardMsg = await makeForwardMsg(e, forwardMsgList, `${this.botName}的 ${successCount} 张画作`);
        if (forwardMsg) {
          await e.reply(forwardMsg);
        } else {
          for (const item of results) {
            await e.reply(item);
          }
          await e.reply(`✨ ${successCount}/${genCount} 张画好啦，总耗时 ${elapsed}s${countInfo}`);
        }
      } else {
        await e.reply(`呜呜呜...${genCount} 张图全部生成失败了 (${elapsed}s) 🥺`);
      }
      return;
    }

    const responsesPayload = {
      model: this.modelName,
      input: [{
        role: 'user',
        content: [
          { type: 'input_text', text: prompt },
          ...contentPayload.slice(1).map(c => ({ type: 'input_image', image_url: c.image_url.url }))
        ]
      }],
      tools: [{ type: 'image_generation' }]
    };

    if (genCount === 1) {
      try {
        const imgBase64 = await this.requestResponsesImage(responsesPayload);
        const imgSegment = this.segment.image(`base64://${imgBase64}`);
        const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
        const todayCount = await this.stores.increaseTodayGeneratedCount();
        const countInfo = await this.consumeQuota(e, 1, todayCount);
        const replyText = `\n✨ 铛铛铛！画好啦，耗时 ${elapsed}s ｜类型：图生图${countInfo}`;
        await e.reply([imgSegment, { type: 'text', text: replyText }]);
      } catch (err) {
        await e.reply(`生成失败: ${err.message || err}`);
      }
      return;
    }

    const results = [];
    let successCount = 0;
    const maxRetries = 3;

    for (let i = 0; i < genCount; i++) {
      let lastError = null;
      let generated = false;
      for (let attempt = 1; attempt <= maxRetries; attempt++) {
        if (attempt > 1) await sleep(Math.min(1000 * attempt, 5000));
        try {
          const imgBase64 = await this.requestResponsesImage(responsesPayload, 1);
          results.push(this.segment.image(`base64://${imgBase64}`));
          successCount++;
          generated = true;
          break;
        } catch (err) {
          lastError = String(err);
          continue;
        }
      }
      if (!generated) {
        results.push({ type: 'text', text: `第 ${i + 1} 张生成失败: ${lastError}` });
      }
    }

    const cost = successCount;
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
    if (successCount > 0) {
      await this.stores.increaseTodayGeneratedCount(successCount);
      const todayCount = await this.stores.getTodayGeneratedCount();
      const countInfo = await this.consumeQuota(e, cost, todayCount);

      const forwardMsgList = [...results];
      forwardMsgList.push(`✨ 铛铛铛！${successCount}/${genCount} 张画好啦，总耗时 ${elapsed}s ｜类型：图生图${countInfo}`);
      const forwardMsg = await makeForwardMsg(e, forwardMsgList, `${this.botName}的 ${successCount} 张画作`);
      if (forwardMsg) {
        await e.reply(forwardMsg);
      } else {
        for (const item of results) {
          await e.reply(item);
        }
        await e.reply(`✨ ${successCount}/${genCount} 张画好啦，总耗时 ${elapsed}s ｜类型：图生图${countInfo}`);
      }
    } else {
      await e.reply(`呜呜呜...${genCount} 张图全部生成失败了 (${elapsed}s) 🥺`);
    }
  }

  async showHelp(e) {
    const forwardMsgList = [];
    forwardMsgList.push(`🎨 ${this.botName}Painting魔法使用帮助：`);
    if (this.presets.presetGroup && this.presets.presetGroup.length > 0) {
      const lines = this.presets.listHelpLines();
      forwardMsgList.push(`📌 基础咒语 (读取自云端，会消耗群魔法/个人魔法)：\n${lines.join('\n')}`);
    } else {
      forwardMsgList.push('📌 基础咒语：\n暂无本地预设，请发送 #更新焚决 获取。');
    }
    forwardMsgList.push(`📌 创作咒语：
#bnn <提示词> [图片] - ${this.botName}看图作画
#bnn <提示词> - ${this.botName}闭眼想象作画 (纯文生图)

📌 次数与魔法机制：
消耗【群次数】。如果群次数不足，${this.botName}会自动检查【你的个人专属次数】哦！`);
    forwardMsgList.push(`📌 主人专属指令：
#绘图更新预设 (或 #更新焚决) - 从云端拉取最新的画图咒语
#绘图增加次数 <数量> [@某人/uQQ号/群号] - 给群或个人充能
#绘图查询/删除所有次数 - 管理全服魔法账本
#绘图删除次数 [@某人/uQQ号/群号] - 清空某个记录
#查询额度 (或 #查余额) - 查询 API 中转站余额状态
#开启bnn存图 - 开启本地存图（图片保存到 data/generated_images/）
#关闭bnn存图 - 关闭本地存图（默认关闭）

📌 大家都可以用的：
#绘图查询次数 - 看看群里和个人的魔法余量
#排行bnn - 查看本周每日作画统计排行`);

    const forwardMsg = await makeForwardMsg(e, forwardMsgList, `${this.botName}的魔法使用帮助`);
    if (forwardMsg) {
      await e.reply(forwardMsg);
    } else {
      await e.reply(`哎呀，${this.botName}制作魔法帮助手册(合并转发)失败啦，请检查Bot是否有发送合并转发的权限哦~ 🥺`);
    }

    return true;
  }

  async weeklyRanking(e) {
    const stats = this.stores.loadDailyStatsConfig();
    const now = new Date();
    const dayOfWeek = now.getDay() || 7;
    const mondayDate = new Date(now);
    mondayDate.setDate(now.getDate() - dayOfWeek + 1);
    mondayDate.setHours(0, 0, 0, 0);

    const weekDays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
    const weekData = [];
    let totalWeek = 0;
    let maxDay = { count: 0, label: '' };

    for (let i = 0; i < 7; i++) {
      const d = new Date(mondayDate);
      d.setDate(mondayDate.getDate() + i);
      if (d > now) break;
      const dateKeyStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const dayCount = (stats.daily && stats.daily[dateKeyStr]) || 0;
      weekData.push({ dateKey: dateKeyStr, dayLabel: weekDays[i], count: dayCount });
      totalWeek += dayCount;
      if (dayCount > maxDay.count) {
        maxDay = { count: dayCount, label: `${weekDays[i]} (${dateKeyStr})` };
      }
    }

    if (weekData.length === 0 || totalWeek === 0) {
      await e.reply(`📊 本周还没有任何作画记录哦~ 快来让${this.botName}施展魔法吧！✨`);
      return true;
    }

    const maxCount = maxDay.count || 1;
    const barMaxLen = 12;

    const forwardMsgList = [];
    forwardMsgList.push(`📊 ${this.botName}本周作画排行榜`);

    const chartLines = [];
    for (const day of weekData) {
      const barLen = Math.round((day.count / maxCount) * barMaxLen);
      const bar = '█'.repeat(barLen) + '░'.repeat(barMaxLen - barLen);
      const isToday = day.dateKey === `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const suffix = day.count === maxDay.count && day.count > 0 ? ' 👑' : (isToday ? ' 🔵' : '');
      chartLines.push(`📅 ${day.dateKey} (${day.dayLabel})：${bar} ${day.count}张${suffix}`);
    }
    forwardMsgList.push(chartLines.join('\n'));

    const avg = (totalWeek / weekData.length).toFixed(1);
    forwardMsgList.push(`━━━━━━━━
🏆 本周总计：${totalWeek} 张
📈 日均：${avg} 张
🔥 最高日：${maxDay.label} ${maxDay.count} 张`);

    const forwardMsg = await makeForwardMsg(e, forwardMsgList, `${this.botName}本周作画排行榜`);
    if (forwardMsg) {
      await e.reply(forwardMsg);
    } else {
      await e.reply(forwardMsgList.join('\n\n'));
    }
    return true;
  }
}

export class Painting extends plugin {
  constructor() {
    super({
      name: 'Painting',
      dsc: '画图及余额查询插件',
      event: 'message',
      priority: -Infinity,
      rule: [
        { reg: '^#?(绘图更新预设|更新焚决)$', fnc: 'updateResourcesHandler' },
        { reg: '^#?__NO_MATCH_PRESET__$', fnc: 'makeFigurine' },
        { reg: '^#bnn(\\d*)\\s+([\\s\\S]+)$', fnc: 'makeBnn' },
        { reg: '^#绘图帮助$', fnc: 'showHelp' },
        { reg: '^#绘图增加次数\\s*(\\d+)?(?:\\s+(.+))?$', fnc: 'addUsageCount' },
        { reg: '^#绘图查询(所有|全部)次数$', fnc: 'queryAllCounts' },
        { reg: '^#绘图删除(所有|全部)次数$', fnc: 'deleteAllCounts' },
        { reg: '^#绘图查询次数(?:\\s+(.+))?$', fnc: 'queryUsageCount' },
        { reg: '^#绘图删除次数(?:\\s+(.+))?$', fnc: 'deleteUsageCount' },
        { reg: '^#?(查询额度|查余额|查询api|查api)$', fnc: 'queryApi' },
        { reg: '^#开启bnn存图$', fnc: 'enableSaveImg' },
        { reg: '^#关闭bnn存图$', fnc: 'disableSaveImg' },
        { reg: '^#排行bnn$', fnc: 'weeklyRanking' }
      ]
    });

    this.stores = new PaintingStores({
      dataDir: DATA_DIR,
      userCountFile: USER_COUNT_FILE,
      dailyStatsFile: DAILY_STATS_FILE,
      saveConfigFile: SAVE_CONFIG_FILE,
      initialUserCount: INITIAL_USER_COUNT
    });

    this.presets = new PresetManager({
      presetFile: PRESET_FILE,
      builtinPresetPath: path.join(__dirname, 'presets', 'ht.json'),
      presetSources: PRESET_SOURCES,
      timeoutMs: 20000,
      logger: console
    });

    const networkConfig = {
      useProxy: USE_PROXY,
      proxyUrl: PROXY_URL,
      timeout: API_TIMEOUT
    };

    this.generator = new GenerationService({
      botName: BOT_NAME,
      apiUrl: API_URL,
      apiKey: API_KEY,
      modelName: MODEL_NAME,
      imageApiUrl: IMAGE_API_URL,
      imageModelName: IMAGE_MODEL_NAME,
      apiTimeout: API_TIMEOUT,
      bnnMaxCount: BNN_MAX_COUNT,
      convertImageToBase64: CONVERT_IMAGE_TO_BASE64,
      useImageProxy: USE_IMAGE_PROXY,
      saveImgDir: SAVE_IMG_DIR,
      networkConfig,
      segment,
      stores: this.stores,
      presets: this.presets,
      logger: console
    });

    this.balance = new BalanceRenderer({
      dataDir: DATA_DIR,
      renderConfig: RENDER_CONFIG,
      balanceBaseUrl: BALANCE_BASE_URL,
      apiKey: API_KEY,
      botName: BOT_NAME,
      segment,
      networkConfig,
      puppeteerPath: PUPPETEER_PATH,
      logger: console
    });

    this.initResources().catch((err) => {
      console.error(`[Painting] 资源初始化失败: ${err.message}`);
    });
  }

  syncPresetRule() {
    const presetRule = this.rule.find((r) => r.fnc === 'makeFigurine');
    if (presetRule) {
      presetRule.reg = this.presets.presetReg;
    }
  }

  async initResources() {
    await this.presets.init();
    this.syncPresetRule();
  }

  async updateResourcesHandler(e) {
    const ok = await this.generator.updateResourcesHandler(e);
    if (ok) this.syncPresetRule();
    return ok;
  }

  async makeFigurine(e) {
    return this.generator.makeFigurine(e);
  }

  async makeBnn(e) {
    return this.generator.makeBnn(e);
  }

  async showHelp(e) {
    return this.generator.showHelp(e);
  }

  async addUsageCount(e) {
    return this.generator.addUsageCount(e);
  }

  async queryUsageCount(e) {
    return this.generator.queryUsageCount(e);
  }

  async queryAllCounts(e) {
    return this.generator.queryAllCounts(e);
  }

  async deleteUsageCount(e) {
    return this.generator.deleteUsageCount(e);
  }

  async deleteAllCounts(e) {
    return this.generator.deleteAllCounts(e);
  }

  async enableSaveImg(e) {
    return this.generator.enableSaveImg(e);
  }

  async disableSaveImg(e) {
    return this.generator.disableSaveImg(e);
  }

  async weeklyRanking(e) {
    return this.generator.weeklyRanking(e);
  }

  async queryApi(e) {
    return this.balance.queryApi(e);
  }
}
