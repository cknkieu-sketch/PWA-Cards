// Card Vault — client-side encrypted PWA
// Storage model: one encrypted blob "vault" in IndexedDB (metadata minimized).
// Key derivation: PBKDF2 -> AES-GCM 256. Export/Import: .ccvault file (encrypted).

const DB_NAME = "card_vault_db";
const DB_STORE = "kv";
let db, vault = {cards: [], version: 1}, unlocked = false, encKey = null, lockTimer = null;

const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));

// ---- IndexedDB helpers ----
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if(!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
    };
    req.onsuccess = e => resolve(e.target.result);
    req.onerror = e => reject(e.target.error);
  });
}
function idbGet(key) {
  return new Promise((resolve,reject)=>{
    const tx = db.transaction(DB_STORE, "readonly");
    const store = tx.objectStore(DB_STORE);
    const r = store.get(key);
    r.onsuccess = ()=> resolve(r.result);
    r.onerror = ()=> reject(r.error);
  });
}
function idbSet(key, val) {
  return new Promise((resolve,reject)=>{
    const tx = db.transaction(DB_STORE, "readwrite");
    const store = tx.objectStore(DB_STORE);
    const r = store.put(val, key);
    r.onsuccess = ()=> resolve();
    r.onerror = ()=> reject(r.error);
  });
}

// ---- Crypto ----
async function deriveKey(passphrase, salt) {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    {name:"PBKDF2", salt, iterations: 250_000, hash:"SHA-256"},
    keyMaterial,
    {name:"AES-GCM", length:256},
    false,
    ["encrypt","decrypt"]
  );
}
async function encryptVault(obj, key) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(JSON.stringify(obj));
  const ct = await crypto.subtle.encrypt({name:"AES-GCM", iv}, key, data);
  return {iv: Array.from(iv), ct: Array.from(new Uint8Array(ct))};
}
async function decryptVault(blob, key) {
  const iv = new Uint8Array(blob.iv);
  const ct = new Uint8Array(blob.ct);
  const pt = await crypto.subtle.decrypt({name:"AES-GCM", iv}, key, ct);
  return JSON.parse(new TextDecoder().decode(pt));
}

// ---- UI helpers ----
function maskNumber(num) {
  const s = (num||"").replace(/\D/g,"");
  if(!s) return "";
  return s.replace(/\d(?=\d{4})/g, "•").replace(/(.{4})/g, "$1 ").trim();
}
function brandFromNumber(num) {
  const s=(num||"").replace(/\D/g,"");
  if(/^4/.test(s)) return "Visa";
  if(/^(5[1-5])/.test(s)) return "Mastercard";
  if(/^(3[47])/.test(s)) return "AmEx";
  if(/^6(?:011|5)/.test(s)) return "Discover";
  return "Card";
}
function scheduleAutoLock() {
  clearTimeout(lockTimer);
  const seconds = parseInt($("#autolock").value,10);
  if(!seconds) return;
  lockTimer = setTimeout(()=> lock(), seconds*1000);
}
function requireUnlock(fn) {
  return (...args) => {
    if(!unlocked) return;
    scheduleAutoLock();
    return fn(...args);
  };
}

// ---- Vault persistence ----
async function saveVault() {
  if(!encKey) return;
  const salt = await idbGet("salt");
  const blob = await encryptVault(vault, encKey);
  await idbSet("vault", { salt: Array.from(salt), blob });
}
async function loadVaultWith(passphrase) {
  // if first time, create salt
  let meta = await idbGet("vault");
  let salt = await idbGet("salt");
  if(!salt) {
    salt = crypto.getRandomValues(new Uint8Array(16));
    await idbSet("salt", salt);
  }
  if(!meta) {
    encKey = await deriveKey(passphrase, salt);
    vault = {cards: [], version: 1};
    await saveVault();
    return true;
  } else {
    encKey = await deriveKey(passphrase, new Uint8Array(meta.salt||salt));
    try {
      vault = await decryptVault(meta.blob, encKey);
      return true;
    } catch (e) {
      console.error(e);
      return false;
    }
  }
}

// ---- Backup/Restore ----
async function exportVaultFile() {
  if(!encKey) return;
  const meta = await idbGet("vault");
  const payload = {
    format: "card-vault/1",
    createdAt: new Date().toISOString(),
    data: meta
  };
  const blob = new Blob([JSON.stringify(payload)], {type: "application/json"});
  const fname = `card-vault-${Date.now()}.ccvault`;

  if('showSaveFilePicker' in window){
    const handle = await window.showSaveFilePicker({
      suggestedName: fname,
      types: [{description:"Card Vault backup", accept: {"application/json": [".ccvault"]}}]
    });
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
  } else {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fname;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  alert("Backup saved. On Android, you can select your USB drive in the file picker.");
}

async function importVaultFile(file) {
  const text = await file.text();
  const payload = JSON.parse(text);
  if(!payload || !payload.data) throw new Error("Invalid backup file");
  await idbSet("vault", payload.data);
  // Clear key & force re-unlock to derive with stored salt
  encKey = null;
  unlocked = false;
  $("#app").classList.add("hidden");
  $("#lockScreen").classList.remove("hidden");
  $("#lockMsg").textContent = "Backup restored. Unlock again with your passphrase.";
  $("#lockMsg").classList.remove("hidden");
}

// ---- Rendering ----
function renderList(filter="") {
  const list = $("#list");
  list.innerHTML = "";
  const q = filter.trim().toLowerCase();
  const cards = vault.cards.filter(c => !q || JSON.stringify(c).toLowerCase().includes(q));
  for(const c of cards){
    const el = document.createElement("div");
    el.className = "card bg-white p-4";
    const brand = brandFromNumber(c.number);
    const masked = maskNumber(c.number);
    el.innerHTML = `
      <div class="flex items-center justify-between">
        <div>
          <div class="text-sm text-slate-500">${brand}</div>
          <div class="text-lg font-medium">${c.nick||"(no nickname)"} • <span class="mono">${masked}</span></div>
          <div class="text-sm text-slate-600">Exp ${c.exp||"—"} • CVV ${c.cvv? "•••" : "—"}</div>
          <div class="text-sm text-slate-600">${c.cs? "CS: "+c.cs : ""}</div>
        </div>
        <div class="flex gap-2">
          <button class="btn border" data-id="${c.id}" data-action="copy-num">Copy #</button>
          <button class="btn bg-slate-900 text-white" data-id="${c.id}" data-action="edit">Open</button>
        </div>
      </div>
    `;
    list.appendChild(el);
  }
  if(cards.length===0){
    const empty = document.createElement("div");
    empty.className = "text-slate-500 text-center p-8";
    empty.textContent = "No cards yet. Tap Add to create one.";
    list.appendChild(empty);
  }
}

// ---- Editor ----
let editingId = null;
function openEditor(id=null) {
  editingId = id;
  $("#editorTitle").textContent = id ? "Edit Card" : "New Card";
  $("#delBtn").classList.toggle("hidden", !id);
  if(id){
    const c = vault.cards.find(x=>x.id===id);
    $("#f_nick").value = c.nick||"";
    $("#f_name").value = c.name||"";
    $("#f_number").value = c.number||"";
    $("#f_exp").value = c.exp||"";
    $("#f_cvv").value = c.cvv||"";
    $("#f_bphone").value = c.bphone||"";
    $("#f_cs").value = c.cs||"";
    $("#f_notes").value = c.notes||"";
  }else{
    $$("#editor input, #editor textarea").forEach(el=> el.value="");
  }
  $("#editor").showModal();
}
function saveEditor() {
  const c = {
    id: editingId || crypto.randomUUID(),
    nick: $("#f_nick").value.trim(),
    name: $("#f_name").value.trim(),
    number: $("#f_number").value.trim(),
    exp: $("#f_exp").value.trim(),
    cvv: $("#f_cvv").value.trim(),
    bphone: $("#f_bphone").value.trim(),
    cs: $("#f_cs").value.trim(),
    notes: $("#f_notes").value.trim(),
    updatedAt: Date.now()
  };
  if(editingId){
    const idx = vault.cards.findIndex(x=>x.id===editingId);
    vault.cards[idx] = c;
  }else{
    vault.cards.push(c);
  }
  $("#editor").close();
  renderList($("#search").value);
  saveVault();
}
function deleteCurrent() {
  if(!editingId) return;
  const idx = vault.cards.findIndex(x=>x.id===editingId);
  if(idx>=0) vault.cards.splice(idx,1);
  $("#editor").close();
  renderList($("#search").value);
  saveVault();
}

// ---- Lock/Unlock ----
async function unlockFlow() {
  $("#lockMsg").classList.add("hidden");
  const pw = $("#passphrase").value;
  if(!pw){ $("#lockMsg").textContent = "Enter a passphrase."; $("#lockMsg").classList.remove("hidden"); return; }
  const ok = await loadVaultWith(pw);
  if(!ok){ $("#lockMsg").textContent = "Wrong passphrase."; $("#lockMsg").classList.remove("hidden"); return; }
  unlocked = true;
  $("#lockScreen").classList.add("hidden");
  $("#app").classList.remove("hidden");
  renderList();
  scheduleAutoLock();
}
function lock() {
  unlocked = false;
  encKey = null;
  $("#app").classList.add("hidden");
  $("#lockScreen").classList.remove("hidden");
  $("#lockMsg").textContent = "Vault locked.";
  $("#lockMsg").classList.remove("hidden");
}

// ---- PWA install + SW ----
let deferredPrompt = null;
window.addEventListener("beforeinstallprompt", (e)=>{
  e.preventDefault();
  deferredPrompt = e;
  $("#installBtn").classList.remove("hidden");
});
$("#installBtn")?.addEventListener("click", async ()=>{
  if(!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  $("#installBtn").classList.add("hidden");
});

if("serviceWorker" in navigator){
  window.addEventListener("load", ()=> navigator.serviceWorker.register("sw.js"));
}

// ---- Events ----
(async function init(){
  db = await openDB();
  // Wire menu
  $("#menuBtn").addEventListener("click", ()=> $("#menu").classList.toggle("hidden"));
  document.addEventListener("click", (e)=>{
    if(!$("#menu").contains(e.target) && e.target !== $("#menuBtn")) $("#menu").classList.add("hidden");
  });

  $("#unlock").addEventListener("click", unlockFlow);
  $("#addCard").addEventListener("click", requireUnlock(()=> openEditor(null)));
  $("#saveBtn").addEventListener("click", (e)=>{ e.preventDefault(); requireUnlock(saveEditor)(); });
  $("#delBtn").addEventListener("click", (e)=>{ e.preventDefault(); if(confirm("Delete this card?")) requireUnlock(deleteCurrent)(); });
  $("#closeEditor").addEventListener("click", (e)=>{ e.preventDefault(); $("#editor").close(); });

  $("#search").addEventListener("input", ()=> requireUnlock(renderList)($("#search").value));
  $("#exportBtn").addEventListener("click", ()=> requireUnlock(exportVaultFile)());
  $("#importFile").addEventListener("change", async (e)=>{
    try{
      await importVaultFile(e.target.files[0]);
      alert("Backup restored. Unlock with your passphrase.");
    }catch(err){ alert("Import failed: " + err.message); }
  });
  $("#lockNow").addEventListener("click", ()=> lock());

  $("#autolock").addEventListener("change", ()=> scheduleAutoLock());

  // list actions
  $("#list").addEventListener("click", requireUnlock((e)=>{
    const btn = e.target.closest("button[data-action]"); if(!btn) return;
    const id = btn.getAttribute("data-id");
    const c = vault.cards.find(x=>x.id===id);
    if(btn.dataset.action==="edit") openEditor(id);
    if(btn.dataset.action==="copy-num"){
      navigator.clipboard.writeText(c.number || "");
      alert("Card number copied.");
    }
  }));
})();
