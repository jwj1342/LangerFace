import { PHONE_UA } from "./support/deviceIdentity";
import { expect, test, type Page } from "@playwright/test";
import { uploadGeneratedPhoto } from "./support/incisionPhoto";

// Language checks start with no preference; other UI suites explicitly use Chinese.
test.use({ storageState: { cookies: [], origins: [] } });

async function untranslated(page: Page) {
  return page.evaluate(() => {
    const missing = new Set<string>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!parent || parent.closest('script,style,[data-i18n-ignore],textarea')) continue;
      if (parent.getClientRects().length && /[\u3400-\u9fff]/u.test(node.textContent || "")) missing.add(node.textContent!.trim());
    }
    for (const el of document.querySelectorAll('[title],[aria-label],[placeholder]')) {
      if (el.closest('[data-i18n-ignore]') || !el.getClientRects().length) continue;
      for (const name of ['title','aria-label','placeholder']) {
        const value = el.getAttribute(name) || '';
        if (/[\u3400-\u9fff]/u.test(value)) missing.add(value);
      }
    }
    return [...missing];
  });
}

test('English covers workbenches and language preference survives navigation and reload', async ({ page }) => {
  test.setTimeout(120000);
  await page.goto('/app/workflow');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('button', { name:'English', exact:true })).toHaveAttribute('aria-pressed','true');
  for (const route of ['/app/workflow','/app','/app/live','/app/incision','/app/settings/atlas','/app/settings/developer','/app/annotate','/app/surgery','/app/personalized','/app/v6-review']) {
    await page.goto(route);
    const ready = route === '/app' ? '.dashboard-workbench-page'
      : route.includes('/settings/') ? '.settings-workbench-page'
      : route.endsWith('/personalized') ? '.personalized-page'
      : route.endsWith('/v6-review') ? '.v6-review-page'
      : `.${route.split('/').pop()}-workbench`;
    await expect(page.locator(ready).first()).toBeVisible();
    await page.locator('details').evaluateAll(elements => elements.forEach(el => { (el as HTMLDetailsElement).open=true; }));
    await expect(page.getByRole('button', { name:'English', exact:true })).toHaveAttribute('aria-pressed','true');
    await expect(page.locator('html')).toHaveAttribute('lang','en');
    await expect.poll(() => untranslated(page), {timeout:15000, message:route}).toEqual([]);
  }
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await page.getByRole('button', {name:'中文',exact:true}).click();
  await expect(page.locator('html')).toHaveAttribute('lang','zh-CN');
  await expect(page.getByText('审核你自己的 V6 输出', {exact:true})).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang','zh-CN');
});

test.describe('phone language switch', () => {
  test.use({viewport:{width:393,height:852},hasTouch:true,userAgent:PHONE_UA,isMobile:true});
  test('fits left of export; preserves photo, nodes, edits, option values and dynamic feedback', async ({ page }) => {
    const errors:string[]=[];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/app/workflow');
    await page.getByRole('button',{name:'中文',exact:true}).click();
    await expect(page.locator('.mobile-upload-action')).toBeEnabled();
    await uploadGeneratedPhoto(page,'single','#fileInput');
    await expect(page.locator('#refine2dBtn')).toBeEnabled({timeout:45000});
    await page.getByRole('button',{name:'切口设计',exact:true}).click();
    await page.locator('#reviewerName').fill('中英切换医生');
    const before=await page.evaluate(() => {
      Reflect.set(window,'languageNodes',['canvas','fileInput','reviewerName','wrinkleDetectBtn'].map(id=>document.getElementById(id)));
      return {photo:document.querySelector<HTMLCanvasElement>('#canvas')!.toDataURL(),values:[...document.querySelectorAll<HTMLOptionElement>('option')].map(el=>el.value)};
    });
    const english=page.getByRole('button',{name:'English',exact:true});
    await english.click();
    expect(await english.evaluate(el => ({border:getComputedStyle(el).borderWidth,background:getComputedStyle(el).backgroundColor,font:getComputedStyle(el).fontWeight})))
      .toEqual({border:'0px',background:'rgba(0, 0, 0, 0)',font:'800'});
    await expect(page.getByRole('button',{name:'Export photo or video'})).toHaveText('Export');
    for (const width of [320,393,560,820,1440,393]) {
      await page.setViewportSize({width,height:width>560?1000:852});
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      if(width<=560) {
        const sw=(await page.locator('.language-switch').boundingBox())!;
        const ex=(await page.locator('.mobile-workflow-export').boundingBox())!;
        const legend=(await page.locator('.canvas-legend').boundingBox())!;
        expect(sw.x+sw.width).toBeLessThanOrEqual(ex.x-2);
        expect(sw.y).toBe(ex.y);
        expect(legend.x+legend.width).toBeLessThanOrEqual(sw.x);
        for(const name of ['Skin-line adjustment','Wrinkle detection','Incision design']) {
          const toggle=page.getByRole('button',{name,exact:true});
          if(await toggle.getAttribute('aria-expanded')!=='true') await toggle.click();
          await expect.poll(()=>untranslated(page)).toEqual([]);
        }
        await page.screenshot({path:test.info().outputPath(`english-phone-${width}.png`)});
      }
    }
    await page.locator('.mobile-workflow-export > button').click();
    await expect(page.getByRole('group',{name:'Export options'})).toBeVisible();
    await expect.poll(()=>untranslated(page)).toEqual([]);
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'中文',exact:true}).click();
    await expect(page.locator('#reviewerName')).toHaveValue('中英切换医生');
    await expect(page.locator('#boundaryMode option[value=freehand]')).toHaveText('手动描绘边界');
    expect(await page.evaluate(()=>Reflect.get(window,'languageNodes').every((node:Element)=>node===document.getElementById(node.id)))).toBe(true);
    expect(await page.evaluate(()=>[...document.querySelectorAll<HTMLOptionElement>('option')].map(el=>el.value))).toEqual(before.values);
    expect(await page.locator('#canvas').evaluate((el:HTMLCanvasElement)=>el.toDataURL())).toEqual(before.photo);
    // Controller messages created after a switch must translate, then restore exactly.
    await english.click();
    await page.evaluate(()=> {
      const probe=document.createElement('div');probe.id='language-probe';
      probe.innerHTML='<p title="照片模型就绪">正在识别肿物边界…</p><select><option>皮纹线</option></select><input value="切口医生" />';
      document.body.append(probe);
    });
    await expect(page.locator('#language-probe p')).toHaveText('Detecting lesion boundary…');
    await expect(page.locator('#language-probe p')).toHaveAttribute('title','Photo model ready');
    await expect(page.locator('#language-probe select')).toHaveValue('皮纹线');
    await expect(page.locator('#language-probe input')).toHaveValue('切口医生');
    await page.evaluate(()=>document.querySelector('#language-probe p')!.textContent='皱纹检测完成 · 已保留手动修改');
    await expect(page.locator('#language-probe p')).toHaveText('Detection complete · Manual edits retained');
    await page.getByRole('button',{name:'中文',exact:true}).click();
    await expect(page.locator('#language-probe p')).toHaveText('皱纹检测完成 · 已保留手动修改');
    expect(errors).toEqual([]);
  });

  test('switch works when browser storage is unavailable',async({page})=>{
    await page.addInitScript(()=>{Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Blocked','SecurityError');}});});
    await page.goto('/app/workflow');
    await expect(page.locator('html')).toHaveAttribute('lang','en');
    await expect(page.getByRole('button',{name:'Export photo or video'})).toHaveText('Export');
    await page.getByRole('button',{name:'中文',exact:true}).click();
    await expect(page.getByRole('button',{name:'照片视频导出'})).toHaveText('导出');
  });
});
