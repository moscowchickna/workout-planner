import { firebaseConfig } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, doc, addDoc, getDoc, updateDoc, deleteDoc,
  query, where, orderBy, limit, onSnapshot, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// ---------- helpers ----------
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  Object.assign(n, props);
  kids.forEach((k) => n.append(k));
  return n;
};
function flash(text, isError = false) {
  const t = $("toast");
  t.textContent = text;
  t.className = isError ? "error" : "";
  setTimeout(() => (t.textContent = ""), 4000);
}
async function run(fn) {
  try { await fn(); }
  catch (err) {
    flash(err.code === "permission-denied" ? "Blocked by security rules." : err.message, true);
  }
}
const DAYS = ["Any", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

let user = null, isAdmin = false, editingId = null;
let unsubs = [], stopList = null, allRoutines = [];

function stopAll() {
  unsubs.forEach((f) => f()); unsubs = [];
  if (stopList) { stopList(); stopList = null; }
}

// ---------- AUTH ----------
let signUpMode = false;
$("toggleAuth").onclick = (e) => {
  e.preventDefault();
  signUpMode = !signUpMode;
  $("authTitle").textContent = signUpMode ? "Sign up" : "Sign in";
  $("authSubmit").textContent = signUpMode ? "Create account" : "Sign in";
  $("toggleAuth").textContent = signUpMode ? "Have an account? Sign in" : "No account? Sign up";
  $("authMsg").textContent = "";
};

function friendlyAuthError(code) {
  const map = {
    "auth/invalid-email": "That email address isn't valid.",
    "auth/email-already-in-use": "An account with this email already exists.",
    "auth/weak-password": "Password is too weak (min 6 characters).",
    "auth/invalid-credential": "Wrong email or password.",
    "auth/user-not-found": "No account with this email.",
    "auth/wrong-password": "Wrong email or password.",
    "auth/too-many-requests": "Too many attempts. Try again later.",
    "auth/network-request-failed": "Network error. Check your connection.",
    "auth/operation-not-allowed": "Email/Password sign-in is not enabled in Firebase console."
  };
  return map[code] || "Something went wrong: " + code;
}

$("authForm").onsubmit = async (e) => {
  e.preventDefault();
  const email = $("email").value.trim();
  const pw = $("password").value;
  if (!/^\S+@\S+\.\S+$/.test(email)) return ($("authMsg").textContent = "Enter a valid email.");
  if (pw.length < 6) return ($("authMsg").textContent = "Password must be at least 6 characters.");
  try {
    if (signUpMode) await createUserWithEmailAndPassword(auth, email, pw);
    else await signInWithEmailAndPassword(auth, email, pw);
    $("authMsg").textContent = "";
    $("authForm").reset();
  } catch (err) {
    $("authMsg").textContent = friendlyAuthError(err.code);
  }
};

$("logoutBtn").onclick = () => signOut(auth);

onAuthStateChanged(auth, async (u) => {
  stopAll();
  user = u;
  if (!u) {
    $("authView").hidden = false; $("appView").hidden = true; $("userBar").hidden = true;
    return;
  }
  $("userEmail").textContent = u.email;
  $("authView").hidden = true; $("appView").hidden = false; $("userBar").hidden = false;
  try { isAdmin = (await getDoc(doc(db, "admins", u.uid))).exists(); } catch { isAdmin = false; }
  $("adminCard").hidden = !isAdmin;
  watchLibrary(); watchAllRoutines(); watchRoutineList(); watchHistory();
});

// ---------- EXERCISE LIBRARY (shared, admin-write) ----------
function watchLibrary() {
  const q = query(collection(db, "exerciseLibrary"), orderBy("name"), limit(100));
  unsubs.push(onSnapshot(q, (snap) => {
    $("libList").replaceChildren();
    $("libAdminList").replaceChildren();
    snap.forEach((d) => {
      const x = d.data();
      $("libList").append(el("option", { value: x.name }));
      if (isAdmin) {
        $("libAdminList").append(el("li", {}, `${x.name} (${x.muscleGroup || "-"}) `,
          el("button", { textContent: "Delete", onclick: () => run(() => deleteDoc(d.ref)) })));
      }
    });
  }, (err) => flash(err.message, true)));
}

$("libForm").onsubmit = async (e) => {
  e.preventDefault();
  const name = $("libName").value.trim();
  if (!name) return;
  await run(async () => {
    await addDoc(collection(db, "exerciseLibrary"), { name, muscleGroup: $("libGroup").value.trim() });
    $("libForm").reset();
  });
};

// ---------- ROUTINES (CRUD) ----------
$("rDay").append(...DAYS.map((d) => el("option", { value: d, textContent: d })));
$("filterDay").append(el("option", { value: "", textContent: "All" }),
  ...DAYS.map((d) => el("option", { value: d, textContent: d })));

function addRow(ex = { name: "", sets: 3, reps: 10 }) {
  const name = el("input", { className: "exName", placeholder: "Exercise", value: ex.name, maxLength: 50 });
  name.setAttribute("list", "libList");
  const sets = el("input", { className: "exSets", type: "number", min: 1, max: 20, value: ex.sets, title: "Sets" });
  const reps = el("input", { className: "exReps", type: "number", min: 1, max: 100, value: ex.reps, title: "Reps" });
  const rm = el("button", { type: "button", textContent: "✕", onclick: () => row.remove() });
  const row = el("div", { className: "row" }, name, sets, reps, rm);
  $("exerciseRows").append(row);
}
$("addRow").onclick = () => addRow();

function readRows() {
  return [...document.querySelectorAll("#exerciseRows .row")]
    .map((r) => ({
      name: r.querySelector(".exName").value.trim(),
      sets: Number(r.querySelector(".exSets").value),
      reps: Number(r.querySelector(".exReps").value)
    }))
    .filter((x) => x.name);
}

function resetForm() {
  editingId = null;
  $("routineForm").reset();
  $("exerciseRows").replaceChildren();
  addRow();
  $("formTitle").textContent = "New routine";
  $("cancelEdit").hidden = true;
}
$("cancelEdit").onclick = resetForm;

function startEdit(r) {
  editingId = r.id;
  $("rName").value = r.name;
  $("rDay").value = r.day;
  $("exerciseRows").replaceChildren();
  r.exercises.forEach((ex) => addRow(ex));
  $("formTitle").textContent = "Edit routine";
  $("cancelEdit").hidden = false;
  $("routineForm").scrollIntoView({ behavior: "smooth" });
}

$("routineForm").onsubmit = async (e) => {
  e.preventDefault();
  const name = $("rName").value.trim();
  const exercises = readRows();
  if (!name) return flash("Routine name is required.", true);
  if (!exercises.length) return flash("Add at least one exercise.", true);
  if (exercises.some((x) => !(x.sets >= 1 && x.reps >= 1))) return flash("Sets and reps must be at least 1.", true);
  const data = { name, day: $("rDay").value, exercises };
  await run(async () => {
    const col = collection(db, "users", user.uid, "routines");
    if (editingId) await updateDoc(doc(col, editingId), { ...data, updatedAt: serverTimestamp() });
    else await addDoc(col, { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    resetForm();
    flash("Routine saved.");
  });
};

// Live list with optional FILTER (where) + limit
function watchRoutineList() {
  if (stopList) stopList();
  const day = $("filterDay").value;
  const parts = [collection(db, "users", user.uid, "routines")];
  if (day) parts.push(where("day", "==", day));
  parts.push(limit(50));
  stopList = onSnapshot(query(...parts), (snap) => {
    const ul = $("routineList");
    ul.replaceChildren();
    const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (!items.length) ul.append(el("li", { textContent: "No routines yet." }));
    items.forEach((r) => ul.append(el("li", {},
      el("strong", { textContent: `${r.name} (${r.day})` }),
      el("div", { textContent: r.exercises.map((e) => `${e.name} ${e.sets}×${e.reps}`).join(", ") }),
      el("button", { textContent: "Edit", onclick: () => startEdit(r) }),
      el("button", { textContent: "Delete", onclick: () => removeRoutine(r) })
    )));
  }, (err) => flash(err.message, true));
}
$("filterDay").onchange = () => user && watchRoutineList();

function removeRoutine(r) {
  if (!confirm(`Delete routine "${r.name}"?`)) return;
  run(() => deleteDoc(doc(db, "users", user.uid, "routines", r.id)));
}

// ---------- LOG A SESSION ----------
function watchAllRoutines() {
  const q = query(collection(db, "users", user.uid, "routines"), limit(50));
  unsubs.push(onSnapshot(q, (snap) => {
    allRoutines = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const sel = $("sessRoutine");
    const prev = sel.value;
    sel.replaceChildren(el("option", { value: "", textContent: "Choose routine…" }),
      ...allRoutines.map((r) => el("option", { value: r.id, textContent: r.name })));
    sel.value = prev;
    renderChecklist();
  }, (err) => flash(err.message, true)));
}

function renderChecklist() {
  const box = $("sessChecklist");
  box.replaceChildren();
  const r = allRoutines.find((x) => x.id === $("sessRoutine").value);
  if (!r) return;
  r.exercises.forEach((ex) => {
    const inp = el("input", { type: "number", className: "done", min: 0, max: ex.sets, value: ex.sets });
    box.append(el("label", {}, `${ex.name} (target ${ex.sets}×${ex.reps}) — sets done: `, inp));
  });
}
$("sessRoutine").onchange = renderChecklist;

$("sessionForm").onsubmit = async (e) => {
  e.preventDefault();
  const r = allRoutines.find((x) => x.id === $("sessRoutine").value);
  if (!r) return flash("Pick a routine first.", true);
  const date = $("sessDate").value;
  if (!date) return flash("Pick a date.", true);
  const inputs = [...document.querySelectorAll("#sessChecklist .done")];
  const exercises = r.exercises.map((ex, i) => ({
    name: ex.name, targetSets: ex.sets, reps: ex.reps,
    setsDone: Math.min(Math.max(Number(inputs[i].value) || 0, 0), ex.sets)
  }));
  await run(async () => {
    await addDoc(collection(db, "users", user.uid, "sessions"), {
      routineId: r.id, routineName: r.name, date, exercises,
      notes: $("sessNotes").value.trim().slice(0, 200),
      createdAt: serverTimestamp()
    });
    $("sessNotes").value = "";
    flash("Session logged.");
  });
};

// ---------- HISTORY: sorted + limited + live ----------
function watchHistory() {
  const q = query(collection(db, "users", user.uid, "sessions"), orderBy("date", "desc"), limit(20));
  unsubs.push(onSnapshot(q, (snap) => {
    const ul = $("historyList");
    ul.replaceChildren();
    if (snap.empty) ul.append(el("li", { textContent: "No sessions logged yet." }));
    snap.forEach((d) => {
      const s = d.data();
      ul.append(el("li", {},
        el("strong", { textContent: `${s.date} — ${s.routineName}` }),
        el("div", { textContent: s.exercises.map((e) => `${e.name} ${e.setsDone}/${e.targetSets}`).join(", ") }),
        s.notes ? el("em", { textContent: s.notes }) : "",
        el("button", { textContent: "Delete", onclick: () => run(() => deleteDoc(d.ref)) })
      ));
    });
  }, (err) => flash(err.message, true)));
}

// ---------- init ----------
$("sessDate").value = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
addRow();