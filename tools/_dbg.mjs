import { chromium } from 'playwright';
const b = await chromium.launch({ args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 400, height: 300 } });
p.on('pageerror', e => console.log('ERR', e.message, e.stack?.split('\n').slice(0,3).join(' | ')));
await p.goto(process.argv[2]);
await p.waitForTimeout(8000);
await b.close();
