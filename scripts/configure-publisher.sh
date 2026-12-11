#!/usr/bin/env bash
# Write content-publisher credentials from GitHub Secrets into its home config.
# Values are never echoed; only key names are reported.
set -euo pipefail

node <<'NODE'
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = path.join(os.homedir(), '.content-publisher');
const file = path.join(dir, 'config.json');
fs.mkdirSync(dir, { recursive: true });

let config = {};
try {
  config = JSON.parse(fs.readFileSync(file, 'utf-8'));
} catch (_) {
  config = {};
}

const mapping = {
  WECHAT_APPID: 'wechat.appid',
  WECHAT_APPSECRET: 'wechat.appsecret',
  WECHAT_DEFAULT_AUTHOR: 'wechat.default-author',
  WECHAT_DEFAULT_COLLECTION: 'wechat.default-collection',
  X_BEARER_TOKEN: 'x.bearer-token',
  X_USERNAME: 'x.username',
  ZHIHU_TOKEN: 'zhihu.token',
  ZHIHU_COOKIES: 'zhihu.cookies',
  WEIBO_UID: 'weibo.uid',
  WEIBO_COOKIES: 'weibo.cookies',
  CSDN_COOKIE: 'csdn.cookie',
  YUQUE_TOKEN: 'yuque.token',
  GLOBAL_DEFAULT_PLATFORM: 'global.default-platform',
  GLOBAL_DEFAULT_COVER: 'global.default-cover',
};

const written = [];
for (const [envName, key] of Object.entries(mapping)) {
  const value = process.env[envName];
  if (value !== undefined && value !== '') {
    config[key] = value;
    written.push(key);
  }
}

fs.writeFileSync(file, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 });
console.log(`Publisher config written: ${file}`);
console.log(`Configured keys: ${written.length ? written.join(', ') : '(none)'}`);
NODE
