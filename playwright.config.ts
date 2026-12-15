import { defineConfig } from '@playwright/test';
import path from 'node:path';
const root=process.env.MILIASTRA_TEST_ROOT;
const baseURL=process.env.MILIASTRA_TEST_URL;
if(!root||!baseURL||!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL))throw Error('请通过 npm run test:browser 启动隔离测试');
export default defineConfig({
  testDir:'tests/browser',fullyParallel:false,workers:1,reporter:'list',outputDir:path.join(root,'results'),
  use:{baseURL,browserName:'chromium',channel:'chrome',viewport:{width:1440,height:1000}},
});
