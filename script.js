/* =====================================
   FRIENDVERSE - MAIN JAVASCRIPT
   Firebase Compat SDK
===================================== */

// 1. FIREBASE CONFIGURATION
const firebaseConfig = {
  apiKey: "AIzaSyDSF0HBp4FZMV_0vGnN9K5He2zzqdslZ1s",
  authDomain: "friendverse-51b06.firebaseapp.com",
  projectId: "friendverse-51b06",
  storageBucket: "friendverse-51b06.firebasestorage.app",
  messagingSenderId: "962155497114",
  appId: "1:962155497114:web:91596725ea7ed4fb53c123",
  measurementId: "G-2Y6FBN9FJ9"
};

firebase.initializeApp(firebaseConfig);

const auth = firebase.auth();
const db = firebase.firestore();
const ADMIN_UID = "HTuW8MGicwRZAijSxwE5HDfHLS82";

let currentUser = null;
let currentProfile = null;
let activeChatId = null;
let activeOtherUser = null;
let activeGroupId = null;
let contactCache = [];
let memberCache = [];
let unsubPrivate = null;
let unsubGroup = null;
let unsubContacts = null;
let unsubGroups = null;
let unsubFeed = null;

// 2. SMALL HELPERS
function el(id) {
  return document.getElementById(id);
}

function showToast(message) {
  const toast = el("toast");
  toast.textContent = message;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 2600);
}

function showMessage(id, message) {
  const node = el(id);
  if (node) node.textContent = message;
}

function safeText(value) {
  return String(value || "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function initials(name) {
  return (name || "F").trim().charAt(0).toUpperCase();
}

function formatTime(timestamp) {
  if (!timestamp) return "";
  const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
  return date.toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"});
}

function chatIdFor(uid1, uid2) {
  return [uid1, uid2].sort().join("_");
}

function setHidden(id, hidden) {
  el(id).classList.toggle("hidden", hidden);
}

// 3. AUTH TABS
function showAuth(type) {
  setHidden("loginForm", type !== "login");
  setHidden("registerForm", type !== "register");
  el("loginTab").classList.toggle("active", type === "login");
  el("registerTab").classList.toggle("active", type === "register");
  showMessage("authMessage", "");
}

// 4. REGISTRATION
el("registerForm").addEventListener("submit", async function(event) {
  event.preventDefault();

  const name = el("registerName").value.trim();
  const email = el("registerEmail").value.trim();
  const password = el("registerPassword").value;

  if (!name || !email || password.length < 6) {
    showMessage("authMessage", "Please enter valid information.");
    return;
  }

  try {
    showMessage("authMessage", "Creating account...");

    const result = await auth.createUserWithEmailAndPassword(email, password);

    await db.collection("users").doc(result.user.uid).set({
      displayName: name,
      email: email,
      role: "member",
      status: "pending",
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });

    showMessage("authMessage", "Account created. Waiting for admin approval.");
  } catch (error) {
    showMessage("authMessage", error.message);
  }
});

// 5. LOGIN
el("loginForm").addEventListener("submit", async function(event) {
  event.preventDefault();

  try {
    showMessage("authMessage", "Logging in...");
    await auth.signInWithEmailAndPassword(
      el("loginEmail").value.trim(),
      el("loginPassword").value
    );
  } catch (error) {
    showMessage("authMessage", error.message);
  }
});

// 6. LOGOUT
async function logout() {
  try {
    await auth.signOut();
    showToast("Logged out");
  } catch (error) {
    showToast(error.message);
  }
}

// 7. AUTH STATE
auth.onAuthStateChanged(async user => {
  stopListeners();

  currentUser = user;
  currentProfile = null;

  setHidden("authScreen", !!user);
  setHidden("appScreen", !user);

  if (!user) {
    setHidden("approvedArea", true);
    setHidden("pendingPage", true);
    setHidden("rejectedPage", true);
    setHidden("bottomNav", true);
    return;
  }

  try {
    let profileRef = db.collection("users").doc(user.uid);
    let profileSnap = await profileRef.get();

    // Admin profile initialization
    if (user.uid === ADMIN_UID) {
      if (!profileSnap.exists) {
        await profileRef.set({
          displayName: "Admin",
          email: user.email,
          role: "admin",
          status: "approved",
          createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });
      } else {
        await profileRef.update({
          role: "admin",
          status: "approved"
        });
      }
      profileSnap = await profileRef.get();
    }

    if (!profileSnap.exists) {
      showToast("Profile not found. Contact admin.");
      return;
    }

    currentProfile = profileSnap.data();

    setHidden("approvedArea", true);
    setHidden("pendingPage", true);
    setHidden("rejectedPage", true);
    setHidden("bottomNav", true);

    if (currentProfile.status === "pending") {
      setHidden("pendingPage", false);
      return;
    }

    if (currentProfile.status !== "approved") {
      setHidden("rejectedPage", false);
      return;
    }

    setHidden("approvedArea", false);
    setHidden("bottomNav", false);

    updateProfileUI();
    openPage("chats");
    loadContacts();
    loadGroups();
    loadFeed();

    if (currentProfile.role === "admin" || user.uid === ADMIN_UID) {
      setHidden("adminPanel", false);
      loadPendingMembers();
    } else {
      setHidden("adminPanel", true);
    }

  } catch (error) {
    console.error(error);
    showToast("Firebase error: " + error.message);
  }
});

// 8. STOP REALTIME LISTENERS
function stopListeners() {
  if (unsubPrivate) unsubPrivate();
  if (unsubGroup) unsubGroup();
  if (unsubContacts) unsubContacts();
  if (unsubGroups) unsubGroups();
  if (unsubFeed) unsubFeed();

  unsubPrivate = null;
  unsubGroup = null;
  unsubContacts = null;
  unsubGroups = null;
  unsubFeed = null;
}

// 9. PROFILE UI
function updateProfileUI() {
  const name = currentProfile.displayName || "Friend";

  el("profileName").textContent = name;
  el("profileEmail").textContent = currentUser.email || "";
  el("profileAvatar").textContent = initials(name);
  el("editDisplayName").value = name;
  el("profileRole").textContent =
    currentProfile.role === "admin" ? "Administrator" : "Member";
}

// 10. NAVIGATION
function openPage(page) {
  const pages = [
    "chats", "updates", "communities",
    "members", "profile", "groups"
  ];

  pages.forEach(name => {
    const node = el(name + "Page");
    if (node) node.classList.add("hidden");
  });

  setHidden("chatRoomPage", true);
  setHidden("groupRoomPage", true);

  if (page === "groups") {
    el("groupsPage").classList.remove("hidden");
  } else {
    const target = el(page + "Page");
    if (target) target.classList.remove("hidden");
  }

  document.querySelectorAll(".nav-item").forEach(button => {
    button.classList.toggle("active", button.dataset.page === page);
  });

  if (page === "members") loadMembers();
  if (page === "profile") updateProfileUI();
}

// 11. LOAD APPROVED CONTACTS
async function loadContacts() {
  if (!currentUser) return;

  try {
    const snapshot = await db.collection("users")
      .where("status", "==", "approved")
      .get();

    contactCache = snapshot.docs
      .filter(doc => doc.id !== currentUser.uid)
      .map(doc => ({uid: doc.id, ...doc.data()}));

    renderContacts(contactCache);
  } catch (error) {
    console.error(error);
    showToast("Could not load members: " + error.message);
  }
}

function renderContacts(list) {
  const container = el("contactList");
  container.innerHTML = "";

  if (!list.length) {
    container.innerHTML = '<div class="empty-state">No other approved members found.</div>';
    return;
  }

  list.forEach(person => {
    const name = safeText(person.displayName || "Friend");
    const row = document.createElement("div");
    row.className = "contact-row";
    row.innerHTML = `
      <div class="avatar">${safeText(initials(person.displayName))}</div>
      <div class="contact-info">
        <strong>${name}</strong>
        <small>${safeText(person.email || "FRIENDVERSE member")}</small>
      </div>
      <div class="contact-meta">Message ›</div>
    `;
    row.addEventListener("click", () => openChat(person));
    container.appendChild(row);
  });
}

function filterContacts() {
  const query = el("contactSearch").value.toLowerCase();
  renderContacts(contactCache.filter(person =>
    (person.displayName || "").toLowerCase().includes(query) ||
    (person.email || "").toLowerCase().includes(query)
  ));
}

// 12. OPEN PERSONAL CHAT
async function openChat(person) {
  if (!currentUser) return;

  try {
    if (unsubPrivate) unsubPrivate();

    activeOtherUser = person;
    activeChatId = chatIdFor(currentUser.uid, person.uid);

    const chatRef = db.collection("chats").doc(activeChatId);
    const chatSnap = await chatRef.get();

    if (!chatSnap.exists) {
      await chatRef.set({
        participants: [currentUser.uid, person.uid].sort(),
        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
        lastMessage: ""
      });
    }

    el("roomName").textContent = person.displayName || "Friend";
    el("roomAvatar").textContent = initials(person.displayName);

    setHidden("chatsPage", true);
    setHidden("chatRoomPage", false);

    unsubPrivate = chatRef.collection("messages")
      .orderBy("createdAt", "asc")
      .onSnapshot(snapshot => {
        const container = el("privateMessages");
        container.innerHTML = "";

        if (snapshot.empty) {
          container.innerHTML = '<div class="empty-state">Say hello to start chatting!</div>';
          return;
        }

        snapshot.forEach(doc => {
          const msg = doc.data();
          renderMessage(container, msg, false);
        });

        container.scrollTop = container.scrollHeight;
      }, error => showToast("Chat error: " + error.message));

  } catch (error) {
    showToast("Could not open chat: " + error.message);
  }
}

function renderMessage(container, msg, groupMode) {
  const mine = msg.senderId === currentUser.uid;
  const item = document.createElement("div");
  item.className = "message" + (mine ? " mine" : "");

  item.innerHTML = `
    ${groupMode && !mine ? `<div class="sender">${safeText(msg.senderName || "Member")}</div>` : ""}
    <div class="body">${safeText(msg.text)}</div>
    <time>${formatTime(msg.createdAt)}</time>
  `;
  container.appendChild(item);
}

function closeChat() {
  if (unsubPrivate) unsubPrivate();
  unsubPrivate = null;
  activeChatId = null;
  activeOtherUser = null;
  setHidden("chatRoomPage", true);
  setHidden("chatsPage", false);
}

// 13. SEND PERSONAL MESSAGE
el("privateMessageForm").addEventListener("submit", async event => {
  event.preventDefault();

  const text = el("privateMessageInput").value.trim();
  if (!text || !activeChatId || !currentUser) return;

  try {
    el("privateMessageInput").value = "";

    const chatRef = db.collection("chats").doc(activeChatId);

    await chatRef.collection("messages").add({
      senderId: currentUser.uid,
      text: text,
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });

    await chatRef.update({
      lastMessage: text,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    });

  } catch (error) {
    showToast("Message failed: " + error.message);
  }
});

// 14. CREATE GROUP
el("createGroupForm").addEventListener("submit", async event => {
  event.preventDefault();

  const name = el("groupName").value.trim();
  const description = el("groupDescription").value.trim();

  if (!name || !currentUser) return;

  try {
    await db.collection("groups").add({
      name,
      description,
      createdBy: currentUser.uid,
      createdByName: currentProfile.displayName || "Member",
      members: [currentUser.uid],
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });

    el("createGroupForm").reset();
    showToast("Group created!");
    loadGroups();

  } catch (error) {
    showToast("Group creation failed: " + error.message);
  }
});

// 15. LOAD GROUPS
async function loadGroups() {
  if (!currentUser) return;

  try {
    if (unsubGroups) unsubGroups();

    unsubGroups = db.collection("groups")
      .where("members", "array-contains", currentUser.uid)
      .onSnapshot(snapshot => {
        const container = el("groupList");
        container.innerHTML = "";

        if (snapshot.empty) {
          container.innerHTML = '<div class="empty-state">No groups yet. Create your first group!</div>';
          return;
        }

        snapshot.forEach(doc => {
          const group = doc.data();
          const row = document.createElement("div");
          row.className = "contact-row";

          row.innerHTML = `
            <div class="avatar group-avatar">♧</div>
            <div class="contact-info">
              <strong>${safeText(group.name)}</strong>
              <small>${safeText(group.description || "Group conversation")}</small>
            </div>
            <div class="contact-meta">Open ›</div>
          `;

          row.addEventListener("click", () => openGroup(doc.id, group));
          container.appendChild(row);
        });
      }, error => showToast("Group loading failed: " + error.message));

  } catch (error) {
    showToast(error.message);
  }
}

// 16. OPEN GROUP
async function openGroup(groupId, group) {
  try {
    if (unsubGroup) unsubGroup();

    activeGroupId = groupId;
    el("groupRoomName").textContent = group.name || "Group";

    setHidden("groupsPage", true);
    setHidden("groupRoomPage", false);
    setHidden("groupTools", true);

    await loadAddableMembers(group);

    unsubGroup = db.collection("groups").doc(groupId)
      .collection("messages")
      .orderBy("createdAt", "asc")
      .onSnapshot(snapshot => {
        const container = el("groupMessages");
        container.innerHTML = "";

        if (snapshot.empty) {
          container.innerHTML = '<div class="empty-state">Start the group conversation!</div>';
          return;
        }

        snapshot.forEach(doc => renderMessage(container, doc.data(), true));
        container.scrollTop = container.scrollHeight;
      }, error => showToast("Group messages error: " + error.message));

  } catch (error) {
    showToast("Could not open group: " + error.message);
  }
}

function closeGroup() {
  if (unsubGroup) unsubGroup();
  unsubGroup = null;
  activeGroupId = null;
  setHidden("groupRoomPage", true);
  setHidden("groupsPage", false);
}

function toggleGroupTools() {
  el("groupTools").classList.toggle("hidden");
}

// 17. LOAD MEMBERS FOR GROUP ADD
async function loadAddableMembers(group) {
  try {
    const snapshot = await db.collection("users")
      .where("status", "==", "approved")
      .get();

    const select = el("memberToAdd");
    select.innerHTML = '<option value="">Choose approved member</option>';

    snapshot.forEach(doc => {
      if (!(group.members || []).includes(doc.id)) {
        const option = document.createElement("option");
        option.value = doc.id;
        option.textContent = doc.data().displayName || doc.data().email || "Member";
        select.appendChild(option);
      }
    });

  } catch (error) {
    showMessage("groupToolMessage", "Could not load members: " + error.message);
  }
}

// 18. ADD GROUP MEMBER
async function addGroupMember() {
  const uid = el("memberToAdd").value;
  if (!uid || !activeGroupId) {
    showMessage("groupToolMessage", "Please select a member first.");
    return;
  }

  try {
    const groupRef = db.collection("groups").doc(activeGroupId);
    const groupSnap = await groupRef.get();

    if (!groupSnap.exists) throw new Error("Group not found.");

    const group = groupSnap.data();

    if (group.createdBy !== currentUser.uid && currentUser.uid !== ADMIN_UID) {
      throw new Error("Only the group creator or admin can add members.");
    }

    await groupRef.update({
      members: firebase.firestore.FieldValue.arrayUnion(uid)
    });

    showMessage("groupToolMessage", "Member added successfully!");
    showToast("Member added!");
    await loadAddableMembers({
      ...group,
      members: [...(group.members || []), uid]
    });

  } catch (error) {
    showMessage("groupToolMessage", error.message);
  }
}

// 19. SEND GROUP MESSAGE
el("groupMessageForm").addEventListener("submit", async event => {
  event.preventDefault();

  const text = el("groupMessageInput").value.trim();
  if (!text || !activeGroupId) return;

  try {
    el("groupMessageInput").value = "";

    await db.collection("groups").doc(activeGroupId)
      .collection("messages").add({
        senderId: currentUser.uid,
        senderName: currentProfile.displayName || "Member",
        text,
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });

  } catch (error) {
    showToast("Group message failed: " + error.message);
  }
});

// 20. COMMUNITY POSTS

function loadFeed() {
  if (unsubFeed) unsubFeed();

  unsubFeed = db.collection("posts")
    .orderBy("createdAt", "desc")
    .limit(50)
    .onSnapshot(snapshot => {
      const container = el("feedList");
      const home = el("homeFeed");

      if (container) container.innerHTML = "";
      if (home) home.innerHTML = "";

      if (snapshot.empty) {
        if (container) {
          container.innerHTML =
            '<div class="empty-state">No updates yet. Be the first to post!</div>';
        }
        if (home) {
          home.innerHTML =
            '<div class="empty-state">No community updates yet.</div>';
        }
        return;
      }

      snapshot.forEach(doc => {
        const post = doc.data();
        const card = document.createElement("article");
        card.className = "post-card";

        card.innerHTML = `
          <div class="post-head">
            <div class="avatar">${safeText(initials(post.authorName))}</div>
            <div>
              <strong>${safeText(post.authorName || "Member")}</strong>
              <small>${formatTime(post.createdAt)}</small>
            </div>
          </div>
          <div class="post-text">${safeText(post.text)}</div>
          <div class="post-actions">FRIENDVERSE COMMUNITY</div>
        `;

        if (container) container.appendChild(card);
      });

      if (home && container && container.firstElementChild) {
        home.appendChild(container.firstElementChild.cloneNode(true));
      }
    }, error => {
      showToast("Feed error: " + error.message);
    });
}


// 21. MEMBERS DIRECTORY
async function loadMembers() {
  try {
    const snapshot = await db.collection("users")
      .where("status", "==", "approved")
      .get();

    memberCache = snapshot.docs.map(doc => ({
      uid: doc.id,
      ...doc.data()
    }));

    
async function loadMembers() {
  try {
    const snapshot = await db.collection("users")
      .where("status", "==", "approved")
      .get();

    memberCache = snapshot.docs.map(doc => ({
      uid: doc.id,
      ...doc.data()
    }));

    renderMembers(memberCache);
  } catch (error) {
    showToast("Members error: " + error.message);
  }
}

function renderMembers(list) {
  const container = el("memberList");
  if (!container) return;

  container.innerHTML = "";

  if (!list.length) {
    container.innerHTML =
      '<div class="empty-state">No members found.</div>';
    return;
  }

  list.forEach(person => {
    const row = document.createElement("div");
    row.className = "contact-row";

    row.innerHTML = `
      <div class="avatar">${safeText(initials(person.displayName))}</div>
      <div class="contact-info">
        <strong>${safeText(person.displayName || "Friend")}</strong>
        <small>${safeText(person.email || "FRIENDVERSE member")}</small>
      </div>
      <div class="contact-meta">Message ›</div>
    `;

    if (person.uid !== currentUser.uid) {
      row.addEventListener("click", () => openChat(person));
    }

    container.appendChild(row);
  });
}

function filterMembers() {
  const input = el("memberSearch");
  if (!input) return;

  const query = input.value.toLowerCase().trim();

  renderMembers(memberCache.filter(person =>
    (person.displayName || "").toLowerCase().includes(query) ||
    (person.email || "").toLowerCase().includes(query)
  ));
}


// 22. PROFILE UPDATE
el("profileForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (!currentUser) return;

  const name = el("editDisplayName").value.trim();

  if (!name) {
    showToast("Please enter your name.");
    return;
  }

  try {
    await db.collection("users").doc(currentUser.uid).update({
      displayName: name
    });

    currentProfile.displayName = name;
    updateProfileUI();
    showToast("Profile updated successfully!");

    loadContacts();
    loadMembers();

  } catch (error) {
    showToast("Profile update failed: " + error.message);
  }
});

// 23. ADMIN - LOAD PENDING MEMBERS
async function loadPendingMembers() {
  if (!currentUser || currentUser.uid !== ADMIN_UID) return;

  try {
    const snapshot = await db.collection("users")
      .where("status", "==", "pending")
      .get();

    const container = el("pendingMembers");
    container.innerHTML = "";

    if (snapshot.empty) {
      container.innerHTML =
        '<div class="empty-state">No pending requests.</div>';
      return;
    }

    snapshot.forEach(doc => {
      const person = doc.data();

      const row = document.createElement("div");
      row.className = "admin-user";

      row.innerHTML = `
        <div class="contact-info">
          <strong>${safeText(person.displayName || "New Member")}</strong>
          <small>${safeText(person.email || "")}</small>
        </div>
        <div class="admin-actions">
          <button type="button" class="approve-btn">Approve</button>
          <button type="button" class="reject-btn">Reject</button>
        </div>
      `;

      row.querySelector(".approve-btn").addEventListener("click", () => {
        updateMemberStatus(doc.id, "approved");
      });

      row.querySelector(".reject-btn").addEventListener("click", () => {
        updateMemberStatus(doc.id, "rejected");
      });

      container.appendChild(row);
    });

  } catch (error) {
    showToast("Admin panel error: " + error.message);
  }
}

// 24. ADMIN - APPROVE / REJECT
async function updateMemberStatus(uid, status) {
  if (!currentUser || currentUser.uid !== ADMIN_UID) {
    showToast("Admin permission required.");
    return;
  }

  if (!["approved", "rejected"].includes(status)) return;

  try {
    await db.collection("users").doc(uid).update({
      status: status
    });

    showToast(
      status === "approved"
        ? "Member approved!"
        : "Member rejected!"
    );

    loadPendingMembers();
    loadContacts();
    loadMembers();

  } catch (error) {
    showToast("Status update failed: " + error.message);
  }
}

// 25. NAVIGATION BUTTONS
document.querySelectorAll(".nav-item").forEach(button => {
  button.addEventListener("click", () => {
    const page = button.dataset.page;
    if (page) openPage(page);
  });
});

// 26. SEARCH EVENTS
if (el("contactSearch")) {
  el("contactSearch").addEventListener("input", filterContacts);
}

// 27. INITIAL PAGE
console.log("FRIENDVERSE JavaScript loaded successfully!");
// FRIENDVERSE PWA SERVICE WORKER
if ("serviceWorker" in navigator) {
  window.addEventListener("load", function () {
    const swCode = `
      const CACHE_NAME = "friendverse-v1";

      self.addEventListener("install", event => {
        self.skipWaiting();
      });

      self.addEventListener("activate", event => {
        event.waitUntil(self.clients.claim());
      });

      self.addEventListener("fetch", event => {
        if (event.request.method !== "GET") return;

        event.respondWith(
          fetch(event.request).catch(() => {
            return caches.match(event.request);
          })
        );
      });
    `;

    const blob = new Blob([swCode], {
      type: "text/javascript"
    });

    const swURL = URL.createObjectURL(blob);

    navigator.serviceWorker.register(swURL)
      .then(() => console.log("FRIENDVERSE PWA Ready"))
      .catch(error => console.log("PWA Error:", error));
  });
}
// FRIENDVERSE PWA SERVICE WORKER
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js")
      .then(() => console.log("FRIENDVERSE PWA ready"))
      .catch(error => console.error("PWA error:", error));
  });
}
     
