/* Firebase-powered collaboration. Solo mode never requires the SDK or network. */
(() => {
  "use strict";
  const config = {
    apiKey: "AIzaSyDF_Yx5EXPrMB0b9eWlJbi8Iwifrx6M2e4",
    authDomain: "wizard101-calc.firebaseapp.com",
    databaseURL: "https://wizard101-calc-default-rtdb.firebaseio.com",
    projectId: "wizard101-calc",
    storageBucket: "wizard101-calc.firebasestorage.app",
    messagingSenderId: "333408774588",
    appId: "1:333408774588:web:f9ad775149864bcd2363b9"
  };
  const SDK = "https://www.gstatic.com/firebasejs/13.5.1/";
  const LAST_ROOM = "w101LastRoom_v1", DISPLAY_NAME = "w101RoomName_v1";
  const $ = id => document.getElementById(id);
  const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
  const safeKey = k => !["__proto__", "constructor", "prototype"].includes(k);
  const own = (obj, key) => isObject(obj) && Object.prototype.hasOwnProperty.call(obj, key);
  const get = (obj, path) => path.reduce((node, key) => own(node, key) ? node[key] : undefined, obj);

  // Stable record IDs allow different wizards, spells, cards and fields to be
  // edited concurrently. Order lives with each record rather than array indexes.
  function encode(value, key = "") {
    if (Array.isArray(value)) {
      if (key === "schools" || key === "prioritySpellIds") {
        return { __type: "array", json: JSON.stringify(value) };
      }
      if (value.every(item => isObject(item) && typeof item.id === "string" && safeKey(item.id))) {
        const list = { __type: "list" };
        if (value.length) list.items = Object.fromEntries(value.map((item, order) =>
          [item.id, { order, value: encode(item) }]));
        return list;
      }
      return { __type: "array", json: JSON.stringify(value) };
    }
    if (isObject(value)) return {
      __type: "object",
      ...Object.fromEntries(Object.entries(value).filter(([k,v]) => safeKey(k) && v !== undefined).map(([k,v]) => [k,encode(v,k)]))
    };
    return value;
  }
  function decode(value) {
    if (!isObject(value)) return value;
    if (value.__type === "array") return JSON.parse(value.json);
    if (value.__type === "list") return Object.entries(value.items || {})
      .sort(([a,x],[b,y]) => x.order - y.order || a.localeCompare(b))
      .map(([,entry]) => decode(entry.value));
    return Object.fromEntries(Object.entries(value).filter(([k]) => k !== "__type" && safeKey(k)).map(([k,v]) => [k,decode(v)]));
  }
  function diff(before, after, path = [], guards = [], ops = []) {
    if (before === after) return ops;
    if (before === undefined || after === undefined) {
      if (before === undefined && after?.__type === "object") {
        for (const [k,v] of Object.entries(after)) diff(undefined,v,[...path,k],guards,ops);
      } else ops.push({path, value:clone(after), guards});
      return ops;
    }
    if (!isObject(before) || !isObject(after) || before.__type !== after.__type ||
      before.__type === "array" || after.__type === "array") {
      if (JSON.stringify(before) !== JSON.stringify(after)) ops.push({path,value:clone(after),guards});
      return ops;
    }
    if (after.__type === "list") {
      const a = before.items || {}, b = after.items || {};
      for (const id of new Set([...Object.keys(a),...Object.keys(b)])) {
        const p = [...path,"items",id];
        if (!own(a,id) || !own(b,id)) ops.push({path:p,value:clone(b[id]),guards});
        else diff(a[id],b[id],p,[...guards,p],ops);
      }
      return ops;
    }
    for (const k of new Set([...Object.keys(before),...Object.keys(after)])) {
      if (safeKey(k)) diff(before[k],after[k],[...path,k],guards,ops);
    }
    return ops;
  }
  function applyOps(source, ops) {
    let out = clone(source);
    for (const op of ops) {
      if (op.guards.some(path => get(out,path) === undefined)) continue; // no resurrecting deleted records
      if (!op.path.length) { out = clone(op.value); continue; }
      let parent = out;
      if (!isObject(parent)) continue;
      for (const key of op.path.slice(0,-1)) {
        if (!safeKey(key)) { parent = null; break; }
        if (!isObject(parent[key])) parent[key] = {};
        parent = parent[key];
      }
      const key = op.path.at(-1);
      if (!parent || !safeKey(key)) continue;
      if (op.value === undefined) delete parent[key];
      else parent[key] = clone(op.value);
    }
    return out;
  }
  // Firebase omits empty maps; canonicalize before comparing.
  function canonical(tree) { return encode(decode(tree)); }
  const same = (a,b) => diff(a,b).length === 0;
  const randomCode = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b=>b.toString(16).padStart(2,"0")).join("");
  // A private room name maps deterministically to the existing 32-hex room
  // key format, so existing security rules and randomly generated invites work.
  function validateRoomName(value) {
    const name = value.trim();
    const length = [...name].length;
    if (length < 12 || length > 128) throw Error("Room name must be 12–128 characters.");
    return name;
  }
  async function roomKey(name) {
    name = validateRoomName(name);
    if (/^[a-f0-9]{32}$/i.test(name)) return name.toLowerCase(); // legacy invites
    const digest = await crypto.subtle.digest("SHA-256",new TextEncoder().encode("w101-room-name-v1:"+name));
    return Array.from(new Uint8Array(digest).slice(0,16),b=>b.toString(16).padStart(2,"0")).join("");
  }
  function remember(key,value) { try { localStorage.setItem(key,value); } catch {} }
  function recall(key) { try { return localStorage.getItem(key) || ""; } catch { return ""; } }


  // Only wizard/enemy visual collapse flags are private to this browser.
  // Spell Include is calculation data, not a visual preference, and remains shared.
  const LAYOUT_PREFIX = "w101RoomLayout_v1:";
  function withoutLocalLayout(data) {
    const shared = {...data};
    for (const key of ["wizards","enemies"]) {
      if (Array.isArray(data[key])) shared[key] = data[key].map(({collapsed, ...record}) => record);
    }
    return shared;
  }
  function captureLayout(data) {
    return Object.fromEntries(["wizards","enemies"].map(key=>[
      key, (data[key] || []).filter(record=>record.collapsed === true).map(record=>record.id)
    ]));
  }
  function withLocalLayout(data, layout) {
    const result = {...data};
    for (const key of ["wizards","enemies"]) {
      const ids = new Set(Array.isArray(layout?.[key]) ? layout[key] : []);
      if (Array.isArray(data[key])) result[key] = data[key].map(record=>({...record,collapsed:ids.has(record.id)}));
    }
    return result;
  }
  function sharedEncode(data) { return encode(withoutLocalLayout(data)); }
  function sharedTree(tree) { return sharedEncode(decode(tree)); }
  function readLayout(code) {
    try {
      const saved = JSON.parse(recall(LAYOUT_PREFIX+code));
      // Empty arrays are valid saved preferences (all expanded), not a first visit.
      return saved && Array.isArray(saved.wizards) && Array.isArray(saved.enemies) ? saved : null;
    } catch { return null; }
  }
  function defaultRoomLayout(data) {
    return Object.fromEntries(["wizards","enemies"].map(key=>[
      key, (data[key] || []).map(record=>record.id)
    ]));
  }
  function rememberLayout(s, layout) {
    if (JSON.stringify(s.layout) === JSON.stringify(layout)) return;
    s.layout = layout;
    remember(LAYOUT_PREFIX+s.code, JSON.stringify(layout));
  }

  let sdkPromise, db, auth, f, session = null, busy = false, pageSuspended = false;
  function disconnectDatabase() {
    if (db && f) f.goOffline(db);
  }
  function reconnectDatabase() {
    if (db && f && !pageSuspended) f.goOnline(db);
  }
  function message(text="") { $("roomMessage").textContent = text; }
  function showStatus() {
    const status = $("roomStatus");
    status.dataset.connected = String(Boolean(session?.connected));
    status.textContent = busy ? "Connecting…" : !session ? "Solo mode · saved on this device" :
      !session.connected ? "Room offline · edits waiting to sync" :
      session.failed ? "Room connected · sync needs retry" :
      session.pending.length || session.flight ? "Room connected · syncing…" : "Room connected · saved online";
    $("roomLobby").hidden = !!session;
    $("roomActive").hidden = !session;
    $("createRoom").disabled = busy;
    $("joinRoom").disabled = busy;
    $("joinCode").disabled = busy;
    $("roomName").disabled = busy;
    $("leaveRoom").disabled = busy;
    document.querySelectorAll(".calculatorContainer > .section:not(.multiplayerPanel)").forEach(section=>{section.inert=busy;});
    $("saveRoomSolo").disabled = busy;
    $("retryRoomSync").hidden = !session?.failed;
    $("clearSavedCalculatorData")?.toggleAttribute("disabled",!!session);
  }
  async function connectSDK() {
    if (!sdkPromise) sdkPromise = (async()=>{
      const [appMod,authMod,dbMod] = await Promise.all([
        import(SDK+"firebase-app.js"), import(SDK+"firebase-auth.js"), import(SDK+"firebase-database.js")
      ]);
      const app = appMod.initializeApp(config);
      auth = authMod.getAuth(app);
      db = dbMod.getDatabase(app);
      f = {...authMod,...dbMod};
      disconnectDatabase();
      await auth.authStateReady();
      if (!auth.currentUser) await authMod.signInAnonymously(auth);
    })().catch(error=>{ sdkPromise=null; throw error; });
    await sdkPromise;
    if (!auth.currentUser) await f.signInAnonymously(auth);
    if (pageSuspended) throw Error("Connection interrupted. Please try again.");
    reconnectDatabase();
    return auth.currentUser.uid;
  }
  function explain(error) {
    const code = String(error?.code || "").toLowerCase();
    if (code.includes("permission") || code.includes("denied")) return "Access denied. Check the room name and your Realtime Database rules.";
    if (code.includes("operation-not-allowed")) return "Enable Anonymous sign-in in Firebase Authentication.";
    if (code.includes("unauthorized-domain")) return "Add your GitHub Pages hostname to Firebase Authentication’s authorized domains.";
    return error?.message || "Could not connect. Check your internet connection and Firebase setup.";
  }
  function currentName() {
    const name = $("roomName").value.trim().slice(0,40) || "Wizard";
    remember(DISPLAY_NAME,name); return name;
  }
  async function enter(create) {
    if (busy || session) return;
    let invite;
    try { invite = validateRoomName($("joinCode").value); }
    catch(error) { message(error.message); return; }
    busy = true; message(); showStatus();
    try {
      const code = await roomKey(invite);
      const uid = await connectSDK(), name = currentName();
      const root = f.ref(db,"rooms/"+code);
      const stateRef = f.child(root,"state");
      let snapshot;
      let layout = readLayout(code);
      if (create) {
        const localData = collectCalculatorData();
        layout = captureLayout(localData);
        const data = sharedEncode(localData);
        // Existing rules allow creation only if the destination is empty.
        // This prevents accidental overwriting, including concurrent creates.
        try { await f.set(root,{owner:uid,members:{[uid]:true},state:{rev:0,data}}); }
        catch(error) {
          if (/permission|denied/i.test(String(error?.code)+" "+String(error?.message))) {
            throw Error("Could not create this room. The name may already be taken. Choose another name or join the existing room if it is yours.");
          }
          throw error;
        }
        snapshot = {rev:0,data};
      } else {
        // The private room name is a bearer capability. A holder may add only
        // their own authenticated UID to the room; they cannot list other rooms.
        await f.set(f.child(root,"members/"+uid),true);
        snapshot = (await f.get(stateRef)).val();
        if (!snapshot?.data) throw Error("Room has no calculator state.");
      }
      const data = decode(snapshot.data);
      if (!Array.isArray(data.wizards)) throw Error("Room data is invalid.");
      // First-time joiners collapse all wizard/enemy cards. Returning players
      // keep their own saved layout; room creators keep their solo layout.
      layout ??= defaultRoomLayout(data);
      const s = {code,invite,uid,name,root,stateRef,remote:{rev:snapshot.rev,data:sharedTree(snapshot.data)},
        layout,
        view:null,pending:[],flight:null,connected:false,failed:false,unsubs:[],timer:null,renderTimer:null,presence:null};
      session = s;
      applyCalculatorData(withLocalLayout(data,s.layout));
      s.view = sharedEncode(collectCalculatorData());
      remember(LAYOUT_PREFIX+code,JSON.stringify(s.layout));
      $("activeCode").value = invite;
      $("joinCode").value = invite;
      remember(LAST_ROOM,invite);
      subscribe(s);
    } catch (error) {
      if (session) { stopSession(session); session=null; applyCalculatorData(readSavedData()); }
      message(explain(error));
    } finally { if (!session) disconnectDatabase(); busy=false; showStatus(); }
  }
  function acceptRemote(s, value) {
    if (session !== s || !value?.data || !Number.isInteger(value.rev)) return;
    if (value.rev < s.remote.rev) return;
    try {
      const data = sharedTree(value.data);
      if (!Array.isArray(decode(data).wizards)) throw Error("Invalid room data.");
      s.remote = {rev:value.rev,data};
      requestRender(s);
    } catch(error) { message("Room contains invalid data: "+error.message); }
  }
  function subscribe(s) {
    s.unsubs.push(f.onValue(s.stateRef,snap=>acceptRemote(s,snap.val()),e=>message(explain(e))));
    const presence = f.child(s.root,"presence/"+s.uid+"/"+randomCode());
    s.presence = presence;
    s.unsubs.push(f.onValue(f.ref(db,".info/connected"), snap=>{
      if (session !== s || pageSuspended) return;
      s.connected = snap.val()===true;
      showStatus();
      if (s.connected) {
        f.onDisconnect(presence).remove().then(()=>{
          if (session===s && s.connected && !pageSuspended) return f.set(presence,s.name);
        }).catch(e=>{if(session===s) message(explain(e));});
        s.failed=false; flush(s);
      }
    }));
    s.unsubs.push(f.onValue(f.child(s.root,"presence"),snap=>{
      if (session!==s) return;
      const people = Object.values(snap.val() || {}).map(connections=>Object.values(connections)[0]).filter(Boolean);
      $("roomPlayers").textContent = people.length+" online"+(people.length?": "+people.join(", "):"");
    },e=>message(explain(e))));
  }
  function save(data) {
    const s = session;
    if (!s) return false;
    rememberLayout(s,captureLayout(data));
    const next = sharedEncode(data);
    if (!s.view) { s.view=next; return true; }
    const changes = diff(s.view,next);
    s.view = next;
    if (changes.length) {
      s.pending.push(...changes);
      clearTimeout(s.timer);
      s.timer = setTimeout(()=>flush(s),150);
      showStatus();
    }
    return true; // never overwrite the separate solo save
  }
  async function flush(s) {
    if (session!==s || !s.connected || s.failed || s.flight || !s.pending.length) return;
    const batch=s.pending.splice(0);
    s.flight=batch; showStatus();
    try {
      const result=await f.runTransaction(s.stateRef,current=>{
        if (!current?.data || !Number.isInteger(current.rev)) return;
        return {rev:current.rev+1,data:sharedTree(applyOps(sharedTree(current.data),batch))};
      },{applyLocally:false});
      if (!result.committed) throw Error("Room update was not committed.");
      if (session!==s) return;
      s.flight=null;
      acceptRemote(s,result.snapshot.val());
      message();
    } catch(error) {
      if (session!==s) return;
      s.flight=null; s.pending.unshift(...batch); s.failed=true;
      message(explain(error)+" Edits are retained in this tab; use Retry Sync.");
    } finally {
      if(session===s) { showStatus(); requestRender(s); if(!s.failed) flush(s); }
    }
  }
  // Remotely changing another wizard must not cancel an in-progress drag or
  // confirmation. Keep the focused input and caret through a remote refresh.
  function focusToken() {
    const el=document.activeElement, container=el?.closest(".calculatorContainer");
    if(!container || el.closest(".multiplayerPanel")) return null;
    const owner=el.closest("[data-id]");
    const base=owner || container;
    const key=el.classList[0];
    if(!key) return null;
    const matches=[...base.querySelectorAll("."+CSS.escape(key))];
    return {owner:owner?.dataset.id,key,index:matches.indexOf(el),start:el.selectionStart,end:el.selectionEnd};
  }
  function restoreFocus(token) {
    if(!token) return;
    const base=token.owner ? [...document.querySelectorAll("[data-id]")].find(e=>e.dataset.id===token.owner) : document.querySelector(".calculatorContainer");
    const el=base?.querySelectorAll("."+CSS.escape(token.key))[token.index];
    if(!el || el.offsetParent===null) return;
    el.focus({preventScroll:true});
    if(token.start!==null && token.start!==undefined) try{el.setSelectionRange(token.start,token.end);}catch{}
  }
  function requestRender(s) {
    if(session!==s) return;
    clearTimeout(s.renderTimer);
    s.renderTimer=setTimeout(()=>{
      if(session!==s) return;
      if(document.querySelector(".dragging, .wizardDragging, .touchDragging, dialog[open], .resistanceSchoolPicker[open]") || mobileDrag) {
        requestRender(s); return;
      }
      const merged=canonical(applyOps(s.remote.data,[...(s.flight||[]),...s.pending]));
      if(same(s.view,merged)) return;
      const token=focusToken();
      try{
        applyCalculatorData(withLocalLayout(decode(merged),s.layout));
        s.view=sharedEncode(collectCalculatorData());
        restoreFocus(token);
      }catch(error){ message("Could not display room update: "+error.message); }
    },100);
  }
  function stopSession(s) {
    clearTimeout(s.timer); clearTimeout(s.renderTimer);
    for(const unsub of s.unsubs) unsub();
    if(s.presence && s.connected) {
      // Start removing our presence while still online. Keep the server-side
      // onDisconnect cleanup armed in case the explicit write never arrives.
      f.remove(s.presence).catch(()=>{});
    }
    s.connected=false;
    disconnectDatabase();
  }
  function leave() {
    const s=session;
    if(!s) return;
    if(s.pending.length || s.flight) {
      message("Wait for edits to sync, or save the room to solo first. Unsynced edits cannot safely be discarded.");
      if(!s.failed) flush(s);
      return;
    }
    stopSession(s); session=null;
    applyCalculatorData(readSavedData()); saveCalculatorData(); message(); showStatus();
  }
  function saveToSolo() {
    if(!session || !confirm("Replace your existing solo save with a copy of this shared room? The room itself will not change.")) return;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(collectCalculatorData())); message("Copied to solo save. Your shared room is unchanged."); }
    catch(error){ message("Could not save to this device: "+error.message); }
  }
  async function copyInvite() {
    if(!session) return;
    try { await navigator.clipboard.writeText(session.invite); message("Room name copied. Send it only to people you trust."); }
    catch { $("activeCode").focus(); $("activeCode").select(); message("Copy the selected room name manually."); }
  }
  window.calculatorMultiplayer={save,inRoom:()=>!!session};
  window.addEventListener("DOMContentLoaded",()=>{
    $("roomName").value=recall(DISPLAY_NAME);
    $("joinCode").value=recall(LAST_ROOM);
    $("createRoom").addEventListener("click",()=>enter(true));
    $("joinRoom").addEventListener("click",()=>enter(false));
    $("joinCode").addEventListener("keydown",e=>{if(e.key==="Enter")enter(false);});
    $("copyRoom").addEventListener("click",copyInvite);
    $("leaveRoom").addEventListener("click",leave);
    $("saveRoomSolo").addEventListener("click",saveToSolo);
    $("retryRoomSync").addEventListener("click",()=>{if(session){session.failed=false;showStatus();flush(session);}});
    // pagehide runs after any beforeunload confirmation. Do not disconnect
    // just because the person switches tabs. If the page is restored from
    // the back-forward cache, resume the same room.
    window.addEventListener("pagehide",()=>{
      pageSuspended = true;
      if(session) session.connected=false;
      disconnectDatabase();
    });
    window.addEventListener("pageshow",()=>{
      pageSuspended = false;
      if(session || busy) reconnectDatabase();
      showStatus();
    });
    window.addEventListener("beforeunload",event=>{
      if(session && (session.pending.length || session.flight)){event.preventDefault();event.returnValue="";}
    });
    showStatus();
  });
  // Pure helpers for local regression tests, not exposed to the webpage.
  if (typeof module !== "undefined" && module.exports) module.exports={encode,decode,diff,applyOps,canonical,sharedEncode,sharedTree,captureLayout,withLocalLayout,defaultRoomLayout,readLayout,validateRoomName,roomKey};
})();
