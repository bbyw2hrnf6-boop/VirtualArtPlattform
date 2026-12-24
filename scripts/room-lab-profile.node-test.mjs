import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { profileControls } from '../room-lab/profile.mjs';

const sample = JSON.parse(readFileSync(new URL('../blender/room-lab/sample.json',import.meta.url)));
const settle = () => new Promise(resolve => setImmediate(resolve));

test('private rooms save explicitly, restore without photos and never overwrite a stale revision', async t => {
  const elements = {};
  globalThis.document = { getElementById: key => elements[key] ??= {} };
  const dom = globalThis.document.getElementById;
  const dialog = dom('profileDialog');
  Object.assign(dialog, {
    addEventListener(event, callback) { this[event+'Handler'] = callback; },
    showModal() { this.open = true; },
    close() { this.open = false; this.closeHandler(); },
  });
  const url = globalThis.location = new URL('https://lieuva.com/room-lab/');
  globalThis.history = { replaceState: (_,__,href) => { url.href = new URL(href,url).href; } };
  t.after(() => { delete globalThis.document; delete globalThis.location; delete globalThis.history; });

  const writes = [], rows = [];
  let uid = null, plan = structuredClone(sample), loads = 0;
  const account = async () => {
    loads++;
    return {
      roomOwner: async () => uid && {uid,label:'Account'},
      async roomPlans(owner,request) {
        assert.equal(owner,'owner');
        if (request.action === 'save') {
          writes.push(structuredClone(request));
          const { id, title, revision, plan } = request;
          const i = rows.findIndex(r=>r.id===id);
          if ((rows[i]?.revision ?? 0) !== revision) throw {code:'functions/aborted'};
          if (i>=0) rows.splice(i,1);
          rows.unshift(structuredClone({ id, title, revision:revision+1, plan, updatedAt:1 }));
        }
        return structuredClone(rows);
      },
    };
  };
  const init = () => profileControls(() => plan, record => {
    plan = record.plan;
    profile.link(record);
  }, account);
  let profile = init();
  const submit = async () => {
    dom('profileForm').onsubmit({preventDefault() {}});
    await settle();
  };
  assert.equal(loads,0);
  dom('profile').onclick();
  await settle();
  assert.equal(dom('login').hidden,false);
  uid = 'owner';
  await submit();
  assert.equal(writes.length,0);
  dom('roomTitle').value = '  Art room  ';
  await submit();
  assert.equal(dialog.open,false);
  const id = url.hash.slice(1);
  assert.match(id,/^[a-f0-9-]{36}$/);
  assert.deepEqual(writes,[{ action:'save', title:'Art room', id, revision:0, plan:sample }]);
  assert.match(dom('saved').textContent,/Saved privately/);

  plan = null;
  profile = init();
  await settle();
  assert.deepEqual(plan,sample);
  plan=Object.fromEntries(Object.entries(plan).reverse());
  profile.reflect();
  assert.match(dom('saved').textContent,/Saved privately/);
  plan = {...plan, art:[]};
  profile.reflect();
  assert.match(dom('saved').textContent,/Unsaved/);
  dom('profile').onclick();
  await settle();
  await submit();
  assert.equal(rows.length,1);
  assert.equal(rows[0].revision,2);
  assert.deepEqual(rows[0].plan.art,[]);

  rows[0].revision++;
  dom('profile').onclick();
  await settle();
  await submit();
  assert.equal(dialog.open,true);
  assert.equal(dom('copyRoom').hidden,false);
  dom('copyRoom').onclick();
  await settle();
  assert.notEqual(url.hash.slice(1),id);
  assert.equal(rows.length,2);
  assert.equal(rows[1].revision,3);

  uid = 'another';
  dom('profile').onclick();
  await settle();
  assert.equal(dom('login').hidden,false);
  await submit();
  assert.equal(writes.length,4);
  profile.link();
  assert.equal(url.hash,'');
});
