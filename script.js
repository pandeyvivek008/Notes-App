document.addEventListener("DOMContentLoaded", () => {
  const titleInput = document.getElementById("titleInput");
  const noteInput = document.getElementById("noteInput");
  const categoryInput = document.getElementById("categoryInput");
  const addNoteBtn = document.getElementById("addNoteBtn");
  const searchInput = document.getElementById("searchInput");
  const notesContainer = document.getElementById("notesContainer");
  const themeToggle = document.getElementById("themeToggle");

  let notes = [];
  const localStorageKey = "notes";
  const localThemeKey = "theme";

  /* ---------- Helper Functions ---------- */
  const formatDate = (ts) => {
    const date = new Date(ts);
    return date.toLocaleString();
  };

  const getBadgeClass = (cat = "General") => {
    const c = (cat || "").toLowerCase();
    if (c === "work") return "category-badge category-work";
    if (c === "personal") return "category-badge category-personal";
    if (c === "study") return "category-badge category-study";
    return "category-badge category-general";
  };

  const escapeHTML = (s = "") =>
    s.replace(
      /[&<>"']/g,
      (ch) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#039;",
        }[ch])
    );

  const saveNotes = () =>
    localStorage.setItem(localStorageKey, JSON.stringify(notes));

  const loadNotes = () => {
    try {
      const raw = localStorage.getItem(localStorageKey);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  };

  /* ---------- Base64 helpers for encryption ---------- */
  const arrayBufferToBase64 = (buffer) => {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i++)
      binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  };

  const base64ToArrayBuffer = (base64) => {
    const binary = atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  };

  /* ---------- Web Crypto (Lock/Unlock) ---------- */
  async function deriveKey(password, saltBase64) {
    const enc = new TextEncoder();
    const salt = base64ToArrayBuffer(saltBase64);
    const baseKey = await crypto.subtle.importKey(
      "raw",
      enc.encode(password),
      "PBKDF2",
      false,
      ["deriveKey"]
    );
    return await crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: 250000, hash: "SHA-256" },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  async function encryptContent(plainText, password) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const saltB = arrayBufferToBase64(salt.buffer);
    const ivB = arrayBufferToBase64(iv.buffer);
    const key = await deriveKey(password, saltB);
    const enc = new TextEncoder();
    const cipherBuffer = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      enc.encode(plainText)
    );
    const cipherB = arrayBufferToBase64(cipherBuffer);
    return { salt: saltB, iv: ivB, cipher: cipherB };
  }

  async function decryptContent(cipherB, password, saltB, ivB) {
    const key = await deriveKey(password, saltB);
    const iv = base64ToArrayBuffer(ivB);
    const cipherBuf = base64ToArrayBuffer(cipherB);
    const plainBuf = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: new Uint8Array(iv) },
      key,
      cipherBuf
    );
    return new TextDecoder().decode(plainBuf);
  }

  /* ---------- Render Notes ---------- */
  const renderNotes = (list = notes) => {
    if (!list.length) {
      notesContainer.innerHTML =
        '<p style="text-align:center; opacity:0.9">No notes yet - add one!</p>';
      return;
    }

    const html = list
      .slice()
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(
        (n) => `
                <div class="note-card" data-id="${n.id}">
                    <span class="${getBadgeClass(n.category)}">${escapeHTML(
          n.category
        )}</span>
                    <h3>${escapeHTML(n.title)}</h3>
                    <p class="note-content-text">${escapeHTML(n.content)}</p>
                    <small>Created: ${formatDate(n.createdAt)}</small>
                    <div class="actions">
                        <div class="left-actions">
                            ${
                              n.encrypted
                                ? `
                                <button class="small-btn unlock-btn" data-id="${n.id}">
                                    <i class="fa-solid fa-unlock"></i><span>UnLock</span>
                                </button>
                            `
                                : `
                                <button class="small-btn lock-btn" data-id="${n.id}">
                                    <i class="fa-solid fa-lock"></i><span>Lock</span>
                                </button>
                            `
                            }
                        </div>
                        <button class="delete-btn" data-id="${n.id}">
                            <i class="fa-solid fa-trash"></i><span>Delete</span>
                        </button>
                    </div>
                </div>
            `
      )
      .join("");

    notesContainer.innerHTML = html;
  };

  /* ---------- Lock/Unlock Handlers ---------- */
  async function lockNoteById(id) {
    const note = notes.find((n) => n.id === id);
    if (!note) return alert("Note not found");
    const password = prompt("Set a password to lock this note");
    if (!password) return;

    try {
      const enc = await encryptContent(note.content || "", password);
      note.encrypted = true;
      note.encryptedData = enc;
      note.content = "This note is locked."; // Placeholder text
      saveNotes();
      renderNotes();
      alert("Note locked.");
    } catch (err) {
      console.error(err);
      alert("Failed to lock note.");
    }
  }

  async function unlockNoteById(id) {
    const note = notes.find((n) => n.id === id);
    if (!note || !note.encrypted || !note.encryptedData)
      return alert("No encrypted data");
    const password = prompt("Enter password to unlock");
    if (!password) return;

    try {
      const plain = await decryptContent(
        note.encryptedData.cipher,
        password,
        note.encryptedData.salt,
        note.encryptedData.iv
      );
      note.content = plain;
      note.encrypted = false;
      delete note.encryptedData;
      saveNotes();
      renderNotes();
      alert("Unlocked!");
    } catch {
      alert("Wrong password.");
    }
  }

  /* ---------- Summarize Handler ---------- */
  async function summarizeNoteById(id) {
    const note = notes.find((n) => n.id === id);
    if (!note) return;
    if (note.encrypted) return alert("Unlock first to summarize.");

    if (!note.summary) {
      note.summary = await aiSummarize(note.content);
      saveNotes();
    }

    const modal = document.createElement("div");
    modal.className = "note-modal active";
    modal.innerHTML = `
            <div class="note-modal-content">
                <h2>Summary of: ${note.title}</h2>
                <p>${note.summary}</p>
                <button id="closeModal">Close</button>
            </div>
        `;
    document.body.appendChild(modal);

    document.getElementById("closeModal").onclick = () => modal.remove();
    modal.addEventListener("click", (ev) => {
      if (ev.target === modal) modal.remove();
    });

    renderNotes();
  }

  /* ---------- Add Note ---------- */
  const addNote = () => {
    const title = titleInput.value.trim();
    const content = noteInput.value.trim();
    const category = categoryInput.value || "General";
    if (!title && !content) {
      alert("Please write a title or some content.");
      return;
    }
    const note = {
      id: Date.now().toString(),
      title,
      content,
      category,
      createdAt: Date.now(),
    };
    notes.push(note);
    saveNotes();
    renderNotes();
    titleInput.value = "";
    noteInput.value = "";
    titleInput.focus();
  };

  /* ---------- Event Delegation ---------- */
  notesContainer.addEventListener("click", async (e) => {
    const del = e.target.closest(".delete-btn");
    if (del) {
      const id = del.dataset.id;
      notes = notes.filter((n) => n.id !== id);
      saveNotes();
      renderNotes();
      return;
    }

    const sbtn = e.target.closest(".summarize-btn");
    if (sbtn) {
      await summarizeNoteById(sbtn.dataset.id);
      return;
    }

    const lbtn = e.target.closest(".lock-btn");
    const ulbtn = e.target.closest(".unlock-btn");
    if (lbtn) {
      await lockNoteById(lbtn.dataset.id);
      return;
    }
    if (ulbtn) {
      await unlockNoteById(ulbtn.dataset.id);
      return;
    }

    const noteContent = e.target.closest(".note-content-text");
    if (noteContent) {
      const card = noteContent.closest(".note-card");
      const id = card.dataset.id;
      const note = notes.find((n) => n.id === id);
      if (!note) return;

      const modal = document.createElement("div");
      modal.className = "note-modal active";
      modal.innerHTML = `
                <div class="note-modal-content">
                    <h2>${note.title}</h2>
                    <p>${note.content}</p>
                    <button id="closeModal">Close</button>
                </div>
            `;
      document.body.appendChild(modal);
      document.getElementById("closeModal").onclick = () => modal.remove();
      modal.addEventListener("click", (ev) => {
        if (ev.target === modal) modal.remove();
      });
    }
  });

  /* ---------- Search ---------- */
  const handleSearch = () => {
    const q = (searchInput.value || "").trim().toLowerCase();
    if (!q) return renderNotes();

    const filtered = notes.filter(
      (n) =>
        (n.title || "").toLowerCase().includes(q) ||
        (n.content || "").toLowerCase().includes(q) ||
        (n.category || "").toLowerCase().includes(q)
    );
    renderNotes(filtered);
  };

  /* ---------- Theme ---------- */
  const applyTheme = (theme) => {
    document.body.classList.toggle("dark", theme === "dark");
    if (themeToggle)
      themeToggle.innerHTML =
        theme === "dark"
          ? '<i class="fa-solid fa-sun"></i>'
          : '<i class="fa-solid fa-moon"></i>';
  };

  const toggleTheme = () => {
    const next = document.body.classList.contains("dark") ? "light" : "dark";
    localStorage.setItem(localThemeKey, next);
    applyTheme(next);
  };

  /* ---------- Init ---------- */
  notes = loadNotes();
  const savedTheme = localStorage.getItem(localThemeKey) || "light";
  applyTheme(savedTheme);
  renderNotes();

  /* ---------- Events ---------- */
  addNoteBtn.addEventListener("click", addNote);
  searchInput.addEventListener("input", handleSearch);
  noteInput.addEventListener("keypress", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      addNote();
    }
  });
  if (themeToggle) themeToggle.addEventListener("click", toggleTheme);
});
