import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

test.use({
  viewport: { width: 390, height: 844 },
  hasTouch: true, isMobile: true, deviceScaleFactor: 1,
  contextOptions: { reducedMotion: 'reduce' }, serviceWorkers: 'block',
});

test('Room Lab turns a local phone photo into three views and a private, editable plan', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (/INVALID_VALUE|INVALID_OPERATION|WebGL.*(?:texSubImage|texImage)/i.test(message.text()))
      errors.push(message.text());
  });
  await page.goto('/room-lab/');
  await expect(page.locator('#camera')).toHaveAttribute('capture', 'environment');
  await expect(page.locator('#files')).toHaveAttribute('multiple', '');

  // The viewer may lazy-load Three.js. Once a photo is selected only static
  // dependencies from this origin are allowed. Block any upload before it leaves.
  const origin = new URL(page.url()).origin;
  const unexpected: string[] = [];
  const materials = new Set<string>();
  let releaseTextures!: () => void;
  const firstFrame = new Promise<void>(resolve => { releaseTextures = resolve; });
  page.on('websocket', () => unexpected.push('WebSocket'));
  await page.route(/^https?:/, async route => {
    const request = route.request();
    const url = new URL(request.url());
    const material = ['/assets/materials/aura-chalk-plaster-v5.webp',
      '/assets/materials/premium-v3/natural-oak.webp'].includes(url.pathname);
    if (request.method() === 'GET' && url.origin === origin && !url.search &&
        (material || /\.(m?js|css|woff2)$/.test(url.pathname))) {
      if (material) {
        materials.add(url.pathname);
        await firstFrame;
      }
      return route.continue();
    }
    unexpected.push(`${request.method()} ${request.resourceType()}`);
    return route.abort();
  });

  const photo = new URL('../../public/assets/demo/threshold-front-v3.webp', import.meta.url);
  await page.locator('#files').setInputFiles(fileURLToPath(photo));
  await expect(page.locator('#walls canvas')).toHaveCount(1);
  await page.locator('#scale').tap();
  const description = '4,5 m breit, 5 m lang, 2,7 m hoch';
  await page.locator('#prompt').fill(description);
  await page.locator('#read').tap();
  await page.locator('#build').tap();
  const scene = page.locator('#scene');
  await expect(scene).toBeVisible();
  await scene.tap();
  releaseTextures();
  await expect.poll(() => materials.size).toBe(2);
  await page.locator('#overview').tap();
  await expect(page.locator('#overview')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#walk').tap();
  await expect(page.locator('#walk')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#add').tap();
  await expect(page.locator('#items .item')).toHaveCount(1);

  await page.locator('#render').tap();
  const proofs = page.locator('#proofs img');
  await expect(proofs).toHaveCount(3);
  // Check decoded pixels at low resolution, without storing photos in CI.
  const views = await proofs.evaluateAll(async images => Promise.all(images.map(async element => {
    const image = element as HTMLImageElement;
    await image.decode();
    const sample = document.createElement('canvas');
    sample.width = 16;
    sample.height = 10;
    const context = sample.getContext('2d')!;
    context.drawImage(image, 0, 0, 16, 10);
    const pixels = new Uint32Array(context.getImageData(0, 0, 16, 10).data.buffer);
    return { width: image.naturalWidth, height: image.naturalHeight,
      colours: new Set(pixels).size, signature: pixels.join(',') };
  })));
  expect(new Set(views.map(view => view.signature)).size).toBe(3);
  for (const view of views) {
    expect([view.width, view.height]).toEqual([1280, 800]);
    expect(view.colours).toBeGreaterThan(8);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#save').tap()]);
  expect(download.suggestedFilename()).toMatch(/^Room-.*\.json$/);
  const text = await readFile(await download.path(), 'utf8');
  expect(text).not.toContain(description);
  expect(text).not.toMatch(/threshold-front-v3|data:image|blob:|prompt/i);
  const colour = expect.stringMatching(/^#[0-9a-f]{6}$/i);
  const number = expect.any(Number);
  expect(JSON.parse(text)).toEqual({
    version: 1, width: 4.5, depth: 5, height: 2.7,
    walls: [colour, colour, colour, colour], ceiling: colour, floor: colour,
    openings: [], art: [{ wall: number, x: number, y: number, width: number, height: number, color: colour }],
  });
  expect(unexpected).toEqual([]);
  expect(errors).toEqual([]);
});

test('Room Lab releases the camera on cancel and after eight consecutive shots', async ({ page }) => {
  test.setTimeout(60_000);
  type Camera = { audio: MediaStreamConstraints['audio']; track: MediaStreamTrack };
  await page.addInitScript(() => {
    const cameras: Camera[] = [];
    Object.defineProperty(navigator, 'mediaDevices', { value: {
      cameras,
      getUserMedia: async ({ audio }: MediaStreamConstraints) => {
        const canvas = document.createElement('canvas');
        canvas.width = 360;
        canvas.height = 240;
        const ctx = canvas.getContext('2d')!;
        const stream = canvas.captureStream(15);
        const [track] = stream.getVideoTracks();
        cameras.push({ audio, track });
        let frame = 0;
        function paint() {
          if (track.readyState === 'ended') return;
          ctx.fillStyle = '#ece6da';
          ctx.fillRect(0, 0, 360, 40);
          ctx.fillStyle = `hsl(${frame * 4} 35% 64%)`;
          ctx.fillRect(0, 40, 360, 150);
          ctx.fillStyle = '#936949';
          ctx.fillRect(0, 190, 360, 50);
          ctx.fillStyle = '#27434b';
          ctx.fillRect(20 + (frame * 3) % 240, 70, 72, 90);
          frame++;
          requestAnimationFrame(paint);
        }
        paint();
        return stream;
      },
    } });
  });
  const states = () => page.evaluate(() =>
    (navigator.mediaDevices as MediaDevices & { cameras: Camera[] }).cameras
      .map(({ audio, track }) => ({ audio, state: track.readyState })));
  const ended = { audio: false, state: 'ended' };
  const dialog = page.locator('#captureDialog');
  const shutter = page.locator('#capture');
  await page.goto('/room-lab/');
  await page.locator('#snap').tap();
  await expect(dialog).toBeVisible();
  await expect(shutter).toBeEnabled();
  await page.locator('#closeCamera').tap();
  await expect(dialog).toBeHidden();
  await expect.poll(states).toEqual([ended]);

  await page.locator('#snap').tap();
  await expect(dialog).toBeVisible();
  for (let taken = 0; taken < 8; taken++) {
    await expect(page.locator('#capturedCount')).toHaveText(new RegExp(`^${taken}\\b`));
    await expect(shutter).toBeEnabled();
    await shutter.tap();
  }
  await expect(dialog).toBeHidden();
  await expect(page.locator('#walls canvas')).toHaveCount(4);
  await expect(page.locator('#corners canvas')).toHaveCount(4);
  await expect.poll(states).toEqual([ended, ended]);
  await page.locator('#scale').tap();
  await expect(page.locator('#scaleStep')).toBeVisible();
});

test('guided room review keeps openings and finishes when emptying and reopening the room', async ({page}) => {
  const unexpected:string[]=[];
  page.on('pageerror',error=>unexpected.push(error.message));
  page.on('request',request=>{if(request.method()!=='GET')unexpected.push(request.method());});
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'mediaDevices',{value:{
      getUserMedia:async()=>{throw new DOMException('Denied','NotAllowedError');},
    }});
  });
  await page.goto('/room-lab/');
  const images=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=640;canvas.height=400;
    const c=canvas.getContext('2d')!;
    return ['#cec5b6','#b0c1ba','#eee3d2','#e1e2d2','#fcf6ed'].map((colour,i)=>{
      c.fillStyle=colour;c.fillRect(0,0,640,400);
      if(i<4) {
        c.fillStyle='#fffcf0';c.fillRect(0,0,640,32);
        c.fillStyle='#916845';c.fillRect(0,360,640,40);
      }
      if(i===0) {
        c.fillStyle='#735244';c.fillRect(70,110,110,250);
        c.fillStyle='#ffffff';c.fillRect(360,80,170,155);
      }
      if(i===1) {c.fillStyle='#455a6d';c.fillRect(135,254,338,106);}
      if(i===2) {c.fillStyle='#643f24';c.fillRect(100,160,160,200);}
      if(i===3) {c.fillStyle='#ffffff';c.fillRect(180,120,230,142);}
      return canvas.toDataURL('image/png').split(',')[1];
    });
  });
  await page.locator('#startGuide').tap();
  const guide=page.getByRole('dialog',{name:'Guided room scan'});
  await expect(guide.getByText(/Live camera unavailable/)).toBeVisible();
  for(const [i,title] of ['At A, face B','At B, face A','At C, face D','At D, face C','Look up'].entries()) {
    await expect(guide.getByRole('heading')).toHaveText(title);
    await guide.locator('input[type=file]:not([capture])').setInputFiles({
      name:'private-'+i+'.png',mimeType:'image/png',buffer:Buffer.from(images[i],'base64'),
    });
  }
  await guide.getByText('Use 5 photos').tap();
  await expect(page.locator('#modelActions')).toBeVisible();
  await expect(page.locator('#explore')).toBeHidden();
  await expect(page.locator('#placements button')).toHaveCount(5);
  await page.locator('#rotate').tap();
  await page.locator('#placements button').filter({hasText:'sofa'}).tap();
  await page.locator('#detail-depth').fill('0.78');
  await page.locator('#itemForm button[type=submit]').tap();
  await page.locator('#stucco').setChecked(true);
  await page.locator('#approximate').check();
  await page.locator('#build').tap();
  await expect(page.locator('#scene')).toBeVisible();
  await page.locator('#surfaces summary').tap();
  await page.locator('#floorFinish').selectOption('walnut');
  const savePlan=async()=>{
    const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#save').tap()]);
    const json=await readFile(await download.path(),'utf8');
    expect(json).not.toMatch(/data:image|blob:|private-|signature|prompt/i);
    return JSON.parse(json);
  };
  const full=await savePlan();
  expect(full).toMatchObject({version:2,stucco:true,floorFinish:'walnut'});
  expect(full.furnishings).toContainEqual(expect.objectContaining({kind:'sofa',wall:2,depth:.78}));
  expect(full.openings).toHaveLength(3);
  await page.locator('#emptyRoom').tap();
  expect(await savePlan()).toEqual({...full,furnishings:[]});
  await page.locator('nav [data-step="1"]').tap();
  await expect(page.locator('#placements button')).toHaveCount(3);
  await page.locator('#build').tap();
  await expect(page.locator('#emptyRoom')).toHaveText('Restore furniture');
  await page.locator('#emptyRoom').tap();
  await page.locator('#add').tap();
  await expect(page.locator('#problem')).toBeEmpty();
  await expect(page.locator('#items .item')).toHaveCount(4);
  await page.reload();
  full.width=4.504;
  full.openings.push({kind:'door',wall:2,x:4.004,y:1,width:1,height:2});
  await page.locator('#plan').setInputFiles({
    name:'Room.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(full)),
  });
  await expect(page.locator('#placements button')).toHaveCount(6);
  await page.locator('#build').tap();
  await expect(page.locator('#emptyRoom')).toBeVisible();
  expect(await savePlan()).toEqual(full);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(unexpected).toEqual([]);
});
