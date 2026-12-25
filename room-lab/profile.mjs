import { problem } from './plan.mjs';

const $ = id => document.getElementById(id);
const roomId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

// Firestore may reorder fields. Object order has no meaning in a room plan,
// but placement array order does, because it identifies each artwork image.
const fingerprint = plan => JSON.stringify(plan,(_,v) =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v);

// Only a profile action or opening a saved room loads Firebase. Never forward a
// photo, canvas, image URL, free-text measurement or local file to the service.
export function profileControls(current, restore, loadAccount = () => import('../src/services/roomPlans.ts')) {
  const dialog = $('profileDialog'), status = $('profileStatus'), title = $('roomTitle');
  const submit = $('commitRoom'), copy = $('copyRoom'), cancel = $('cancelRoom');
  let linked, saved, owner, opening, api, attempt = 0, saving = false;

  function reflect() {
    $('profile').textContent = linked ? 'Save changes' : 'Save to profile';
    $('saved').textContent = linked ?
      (fingerprint(current()) === saved ? 'Saved privately · ' : 'Unsaved changes · ') + linked.title : '';
  }
  function link(record) {
    linked = record && { uid:owner.uid, id:record.id, revision:record.revision, title:record.title };
    saved = fingerprint(current());
    if (location.protocol !== 'file:' && (record || roomId.test(location.hash.slice(1))))
      history.replaceState(null,'',location.pathname + location.search + (record ? '#'+record.id : ''));
    reflect();
  }
  function progress(text) {
    status.textContent = text;
    submit.disabled = true;
    $('login').hidden = copy.hidden = true;
  }
  function retry(text, login = false) {
    owner = null;
    status.textContent = text;
    $('login').hidden = !login;
    submit.disabled = false;
    submit.textContent = login ? 'Check sign-in' : 'Try again';
    copy.hidden = true;
  }
  function signIn() {
    retry('Sign in with a verified LIEUVA account in a new tab. Then come back here and check sign-in.',true);
  }
  async function connect() {
    const run = ++attempt;
    progress(opening ? 'Opening your room…' : 'Checking your account…');
    try {
      api = await loadAccount();
      const account = await api.roomOwner();
      if (run !== attempt || !dialog.open) return;
      if (!account) return signIn();
      if (linked && account.uid !== linked.uid)
        return retry('Switch back to the account that owns this room, then check sign-in.',true);
      owner = account;
      if (opening) {
        const rooms = await api.roomPlans(owner.uid,{action:'list'});
        if (run !== attempt || !dialog.open) return;
        const record = rooms.find(r => r.id === opening);
        if (!record || problem(record.plan)) {
          retry('Room unavailable. Check the account in My Spaces or choose another room.',true);
          return;
        }
        dialog.close();
        restore(record);
        return;
      }
      status.textContent = 'Saving to ' + account.label;
      $('profileFields').hidden = false;
      submit.textContent = linked ? 'Save changes' : 'Save privately';
      submit.disabled = false;
      copy.hidden = !linked;
    } catch (e) {
      if (run !== attempt || !dialog.open) return;
      if (['functions/unauthenticated','functions/permission-denied','functions/failed-precondition'].includes(e.code)) signIn();
      else retry('Can’t reach My Spaces. Check your connection and try again.');
    }
  }
  function show(id) {
    opening = id;
    owner = null;
    title.value = linked?.title || 'My room';
    $('profileHeading').textContent = id ? 'Open room' : linked ? 'Save changes' : 'Save to profile';
    $('profileFields').hidden = true;
    submit.textContent = id ? 'Open room' : 'Save privately';
    dialog.showModal();
    connect();
  }
  async function save(asCopy) {
    if (saving || (submit.disabled && !asCopy)) return;
    if (!owner) return connect();
    const name = title.value.trim();
    if (!name) {
      status.textContent = 'Enter a room name.';
      title.focus();
      return;
    }
    const plan = current();
    const error = problem(plan);
    if (error) { status.textContent = error; return; }
    saving = cancel.disabled = title.disabled = true;
    progress('Saving privately…');
    const existing = !asCopy && linked;
    try {
      const id = existing ? existing.id : crypto.randomUUID();
      const rooms = await api.roomPlans(owner.uid,{
        action:'save', id, revision:existing ? existing.revision : 0, title:name, plan,
      });
      const record = rooms.find(r => r.id === id);
      if (!record) throw new Error('Unconfirmed save');
      link(record);
      dialog.close();
    } catch (e) {
      if (['functions/aborted','functions/not-found','functions/already-exists'].includes(e.code)) {
        status.textContent = 'This room changed or was removed elsewhere. Save a new room to keep your version.';
        copy.hidden = false;
      } else if (['functions/unauthenticated','functions/permission-denied','functions/failed-precondition'].includes(e.code)) signIn();
      else retry(e.code === 'functions/resource-exhausted' ?
        'Room limit reached. Make space in My Spaces or download this plan.' :
        'Save not confirmed. Check My Spaces before retrying. Your work is still here.');
    } finally { saving = cancel.disabled = title.disabled = false; }
  }
  $('profileForm').onsubmit = e => { e.preventDefault(); save(false); };
  copy.onclick = () => save(true);
  dialog.oncancel = e => { if (saving) e.preventDefault(); };
  cancel.onclick = () => dialog.close();
  dialog.addEventListener('close', () => { if (!dialog.open) attempt++; });
  $('profile').onclick = () => show();
  const id = location.hash.slice(1);
  if (roomId.test(id)) show(id.toLowerCase());
  return { link, reflect, get title(){return linked?.title;} };
}
