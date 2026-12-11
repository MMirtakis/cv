(() => {
  const KEYS = {
    accounts: "isozugio.accounts.v1",
    expenses: "isozugio.expenses.v1",
    recurring: "isozugio.recurring.v1",
    categories: "isozugio.categories.v1",
    tasks: "isozugio.tasks.v1",
    taskDay: "isozugio.taskDay.v1",
  };

  const DEFAULT_CATEGORIES = [
    "Σούπερ μάρκετ",
    "Λογαριασμοί",
    "Μετακινήσεις",
    "Υγεία",
    "Ψυχαγωγία",
    "Ενοίκιο",
    "Άλλο",
  ];

  const euro = new Intl.NumberFormat("el-GR", {
    style: "currency",
    currency: "EUR",
  });
  const dayFmt = new Intl.DateTimeFormat("el-GR", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });

  const $ = (id) => document.getElementById(id);

  let accounts = [];
  let expenses = [];
  let recurring = [];
  let categories = [];
  let tasks = [];
  let tab = "tasks";
  let expenseFilter = "all";
  let accountFilter = "all";
  let taskFilter = "open";
  let recognition = null;
  let listening = false;

  function uid() {
    return crypto.randomUUID
      ? crypto.randomUUID()
      : `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function todayStr() {
    return new Date().toISOString().slice(0, 10);
  }

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback();
      const parsed = JSON.parse(raw);
      return parsed;
    } catch {
      return fallback();
    }
  }

  function save(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function sampleAccounts() {
    return [
      { id: uid(), name: "Τρεχούμενος λογαριασμός", kind: "asset", amount: 2450, note: "Μισθοδοσία" },
      { id: uid(), name: "Αποταμίευση", kind: "asset", amount: 8200, note: "" },
      { id: uid(), name: "Πιστωτική κάρτα", kind: "liability", amount: 680, note: "Μηνιαία δόση" },
      { id: uid(), name: "Δάνειο αυτοκινήτου", kind: "liability", amount: 4100, note: "" },
    ];
  }

  function sampleExpenses() {
    const t = todayStr();
    const y = new Date();
    y.setDate(y.getDate() - 1);
    const yesterday = y.toISOString().slice(0, 10);
    return [
      {
        id: uid(),
        title: "Σούπερ μάρκετ",
        amount: 42.5,
        date: t,
        dueDate: null,
        paid: true,
        category: "Σούπερ μάρκετ",
        note: "",
        createdAt: new Date().toISOString(),
        receiptData: null,
        fromRecurringId: null,
      },
      {
        id: uid(),
        title: "ΔΕΗ",
        amount: 87.2,
        date: yesterday,
        dueDate: t,
        paid: false,
        category: "Λογαριασμοί",
        note: "Ηλεκτρικό",
        createdAt: new Date(Date.now() - 86400000).toISOString(),
        receiptData: null,
        fromRecurringId: null,
      },
    ];
  }

  function normalizeAccounts(list) {
    if (!Array.isArray(list)) return sampleAccounts();
    return list
      .filter(
        (item) =>
          item &&
          typeof item.name === "string" &&
          (item.kind === "asset" || item.kind === "liability") &&
          Number.isFinite(Number(item.amount))
      )
      .map((item) => ({
        id: typeof item.id === "string" ? item.id : uid(),
        name: String(item.name).slice(0, 80),
        kind: item.kind,
        amount: Math.max(0, Number(item.amount)),
        note: item.note ? String(item.note).slice(0, 120) : "",
      }));
  }

  function normalizeExpenses(list) {
    if (!Array.isArray(list)) return sampleExpenses();
    return list
      .filter(
        (item) =>
          item &&
          typeof item.title === "string" &&
          Number.isFinite(Number(item.amount)) &&
          typeof item.date === "string"
      )
      .map((item) => ({
        id: typeof item.id === "string" ? item.id : uid(),
        title: String(item.title).slice(0, 80),
        amount: Math.max(0, Number(item.amount)),
        date: item.date,
        dueDate: item.dueDate || null,
        paid: item.dueDate ? item.paid === true : true,
        category: item.category ? String(item.category).slice(0, 60) : "Άλλο",
        note: item.note ? String(item.note).slice(0, 120) : "",
        createdAt: item.createdAt || new Date().toISOString(),
        receiptData: null,
        fromRecurringId: item.fromRecurringId || null,
      }));
  }

  function normalizeRecurring(list) {
    if (!Array.isArray(list)) return [];
    return list
      .filter(
        (item) =>
          item &&
          typeof item.title === "string" &&
          (item.amountType === "fixed" || item.amountType === "variable") &&
          typeof item.nextDue === "string"
      )
      .map((item) => ({
        id: typeof item.id === "string" ? item.id : uid(),
        title: String(item.title).slice(0, 80),
        amountType: item.amountType,
        amount:
          item.amountType === "fixed" ? Math.max(0, Number(item.amount) || 0) : null,
        frequency: ["weekly", "monthly", "yearly"].includes(item.frequency)
          ? item.frequency
          : "monthly",
        nextDue: item.nextDue,
        category: item.category ? String(item.category).slice(0, 60) : "Άλλο",
        note: item.note ? String(item.note).slice(0, 120) : "",
        active: item.active !== false,
      }));
  }

  function normalizeCategories(list) {
    const base = Array.isArray(list) ? list.map(String) : [];
    const merged = [...DEFAULT_CATEGORIES];
    for (const c of base) {
      const name = c.trim().slice(0, 60);
      if (name && !merged.includes(name)) merged.push(name);
    }
    return merged;
  }

  function normalizeTasks(list) {
    if (!Array.isArray(list)) return [];
    return list
      .filter((item) => item && typeof item.text === "string" && item.text.trim())
      .map((item, index) => ({
        id: typeof item.id === "string" ? item.id : uid(),
        text: String(item.text).trim().slice(0, 200),
        day: typeof item.day === "string" ? item.day : todayStr(),
        createdAt: item.createdAt || new Date(Date.now() + index).toISOString(),
        completedAt: item.completedAt || null,
        archived: Boolean(item.archived) || Boolean(item.completedAt),
        source: item.source === "voice" ? "voice" : "text",
        seq: Number.isFinite(Number(item.seq)) ? Number(item.seq) : index + 1,
      }));
  }

  function nextTaskSeq() {
    return tasks.reduce((max, t) => Math.max(max, t.seq || 0), 0) + 1;
  }

  /** Incomplete tasks from past days move to today (end-of-day rollover). */
  function rolloverTasks() {
    const today = todayStr();
    const lastDay = localStorage.getItem(KEYS.taskDay);
    if (lastDay === today) return;
    let moved = 0;
    tasks = tasks.map((t) => {
      if (!t.archived && t.day < today) {
        moved += 1;
        return { ...t, day: today };
      }
      return t;
    });
    if (moved) save(KEYS.tasks, tasks);
    localStorage.setItem(KEYS.taskDay, today);
  }

  function initData() {
    const rawAccounts = localStorage.getItem(KEYS.accounts);
    accounts = normalizeAccounts(
      rawAccounts ? JSON.parse(rawAccounts) : sampleAccounts()
    );
    if (!rawAccounts) save(KEYS.accounts, accounts);

    const rawExpenses = localStorage.getItem(KEYS.expenses);
    expenses = normalizeExpenses(
      rawExpenses ? JSON.parse(rawExpenses) : sampleExpenses()
    );
    if (!rawExpenses) save(KEYS.expenses, expenses);

    recurring = normalizeRecurring(loadJson(KEYS.recurring, () => []));
    save(KEYS.recurring, recurring);

    categories = normalizeCategories(loadJson(KEYS.categories, () => DEFAULT_CATEGORIES));
    save(KEYS.categories, categories);

    tasks = normalizeTasks(loadJson(KEYS.tasks, () => []));
    rolloverTasks();
    save(KEYS.tasks, tasks);
  }

  function persistAll() {
    save(KEYS.accounts, accounts);
    save(KEYS.expenses, expenses);
    save(KEYS.recurring, recurring);
    save(KEYS.categories, categories);
    save(KEYS.tasks, tasks);
  }

  function fillCategorySelects() {
    for (const id of ["expenseCategory", "recurringCategory"]) {
      const sel = $(id);
      const current = sel.value;
      sel.innerHTML = "";
      for (const cat of categories) {
        const opt = document.createElement("option");
        opt.value = cat;
        opt.textContent = cat;
        sel.appendChild(opt);
      }
      if (current && categories.includes(current)) sel.value = current;
    }
  }

  function addCategoryInteractive() {
    const name = prompt("Όνομα νέας κατηγορίας:");
    if (!name) return null;
    const cleaned = name.trim().slice(0, 60);
    if (!cleaned) return null;
    if (!categories.includes(cleaned)) {
      categories.push(cleaned);
      save(KEYS.categories, categories);
      fillCategorySelects();
    }
    return cleaned;
  }

  function advanceDate(iso, frequency) {
    const d = new Date(`${iso}T12:00:00`);
    if (frequency === "weekly") d.setDate(d.getDate() + 7);
    else if (frequency === "yearly") d.setFullYear(d.getFullYear() + 1);
    else d.setMonth(d.getMonth() + 1);
    return d.toISOString().slice(0, 10);
  }

  function freqLabel(f) {
    return { weekly: "εβδομαδιαία", monthly: "μηνιαία", yearly: "ετήσια" }[f] || f;
  }

  function monthKey(iso) {
    return iso.slice(0, 7);
  }

  function currentMonthKey() {
    return todayStr().slice(0, 7);
  }

  function dayLabel(iso) {
    const today = todayStr();
    if (iso === today) return "Σήμερα";
    const y = new Date(`${today}T12:00:00`);
    y.setDate(y.getDate() - 1);
    if (iso === y.toISOString().slice(0, 10)) return "Χθες";
    return dayFmt.format(new Date(`${iso}T12:00:00`));
  }

  function upcomingItems() {
    const today = todayStr();
    const fromExpenses = expenses
      .filter((e) => e.dueDate && !e.paid)
      .map((e) => ({
        kind: "expense",
        id: e.id,
        title: e.title,
        amount: e.amount,
        dueDate: e.dueDate,
        category: e.category,
        overdue: e.dueDate < today,
      }));

    const fromRecurring = recurring
      .filter((r) => r.active)
      .map((r) => ({
        kind: "recurring",
        id: r.id,
        title: r.title,
        amount: r.amountType === "fixed" ? r.amount : null,
        dueDate: r.nextDue,
        category: r.category,
        amountType: r.amountType,
        overdue: r.nextDue < today,
      }));

    return [...fromExpenses, ...fromRecurring].sort((a, b) =>
      a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0
    );
  }

  function filteredExpenses() {
    const month = currentMonthKey();
    let list = [...expenses];
    if (expenseFilter === "upcoming") {
      list = list.filter((e) => e.dueDate && !e.paid);
    } else if (expenseFilter === "month") {
      list = list.filter((e) => monthKey(e.date) === month);
    }
    return list.sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return a.createdAt < b.createdAt ? 1 : -1;
    });
  }

  function monthTotal() {
    const month = currentMonthKey();
    return expenses
      .filter((e) => monthKey(e.date) === month && e.paid)
      .reduce((sum, e) => sum + e.amount, 0);
  }

  /* ---------- Render ---------- */

  function setTab(name) {
    tab = name;
    document.querySelectorAll(".tab").forEach((btn) => {
      const on = btn.dataset.tab === name;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-selected", on ? "true" : "false");
    });
    $("panelTasks").hidden = name !== "tasks";
    $("panelTasks").classList.toggle("is-active", name === "tasks");
    $("panelExpenses").hidden = name !== "expenses";
    $("panelExpenses").classList.toggle("is-active", name === "expenses");
    $("panelRecurring").hidden = name !== "recurring";
    $("panelRecurring").classList.toggle("is-active", name === "recurring");
    $("panelPosition").hidden = name !== "position";
    $("panelPosition").classList.toggle("is-active", name === "position");
    $("addExpenseBtn").hidden = name !== "expenses";
    $("scanLabel").hidden = name !== "expenses";
    if (name !== "tasks" && listening) stopListening();
  }

  function openTasksToday() {
    const today = todayStr();
    return tasks
      .filter((t) => !t.archived && t.day === today)
      .sort((a, b) => (a.seq || 0) - (b.seq || 0) || (a.createdAt < b.createdAt ? -1 : 1));
  }

  function archiveTasksToday() {
    const today = todayStr();
    return tasks
      .filter((t) => t.archived && (t.completedAt || "").slice(0, 10) === today)
      .sort((a, b) => (a.completedAt < b.completedAt ? 1 : -1));
  }

  function addTask(text, source) {
    const cleaned = String(text || "").trim().slice(0, 200);
    if (!cleaned) return;
    tasks = [
      ...tasks,
      {
        id: uid(),
        text: cleaned,
        day: todayStr(),
        createdAt: new Date().toISOString(),
        completedAt: null,
        archived: false,
        source: source === "voice" ? "voice" : "text",
        seq: nextTaskSeq(),
      },
    ];
    persistAll();
    taskFilter = "open";
    document.querySelectorAll("[data-task-filter]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.taskFilter === "open");
    });
    renderTasks();
  }

  function completeTask(id) {
    tasks = tasks.map((t) =>
      t.id === id
        ? {
            ...t,
            archived: true,
            completedAt: new Date().toISOString(),
          }
        : t
    );
    persistAll();
    renderTasks();
  }

  function restoreTask(id) {
    tasks = tasks.map((t) =>
      t.id === id
        ? { ...t, archived: false, completedAt: null, day: todayStr() }
        : t
    );
    persistAll();
    renderTasks();
  }

  function renderTasks() {
    const open = openTasksToday();
    const archived = archiveTasksToday();
    $("taskOpenCount").textContent = String(open.length);
    $("taskDoneCount").textContent = String(archived.length);

    const list = $("taskList");
    list.innerHTML = "";
    const items = taskFilter === "archive" ? archived : open;
    $("taskEmpty").hidden = items.length > 0;
    $("taskEmpty").textContent =
      taskFilter === "archive"
        ? "Καμία ολοκληρωμένη εργασία σήμερα στο αρχείο."
        : "Καμία ανοιχτή εργασία για σήμερα.";

    for (const task of items) {
      const li = document.createElement("li");
      li.className = `task-item${task.archived ? " is-done" : ""}`;

      const check = document.createElement("button");
      check.type = "button";
      check.className = "task-check";
      check.setAttribute(
        "aria-label",
        task.archived ? "Επαναφορά στην ανοιχτή λίστα" : "Ολοκλήρωση"
      );
      check.textContent = task.archived ? "↩" : "✓";
      check.addEventListener("click", (e) => {
        e.stopPropagation();
        if (task.archived) restoreTask(task.id);
        else completeTask(task.id);
      });

      const body = document.createElement("div");
      body.className = "task-body";
      const title = document.createElement("p");
      title.className = "task-text";
      title.textContent = task.text;
      const meta = document.createElement("p");
      meta.className = "task-meta";
      meta.textContent = task.source === "voice" ? "Voice memo" : "Κείμενο";
      body.append(title, meta);

      li.append(check, body);
      list.appendChild(li);
    }
  }

  function getSpeechRecognition() {
    const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
    return Ctor ? new Ctor() : null;
  }

  function setMicUi(on) {
    listening = on;
    const btn = $("micBtn");
    btn.classList.toggle("is-listening", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    $("micLabel").textContent = on ? "Ακούω…" : "Μικρόφωνο";
    $("micHint").textContent = on
      ? "Μίλα τώρα. Η εργασία θα αποθηκευτεί όταν σταματήσεις."
      : "Πάτα το μικρόφωνο και μίλα· η εργασία αποθηκεύεται αυτόματα.";
  }

  function stopListening() {
    if (recognition) {
      try {
        recognition.onend = null;
        recognition.stop();
      } catch {
        /* ignore */
      }
    }
    recognition = null;
    setMicUi(false);
  }

  function startListening() {
    const rec = getSpeechRecognition();
    if (!rec) {
      $("micHint").textContent =
        "Το voice memo δεν υποστηρίζεται σε αυτόν τον browser. Χρησιμοποίησε το πεδίο κειμένου.";
      $("taskQuickInput").focus();
      return;
    }
    recognition = rec;
    rec.lang = "el-GR";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.continuous = false;

    rec.onstart = () => setMicUi(true);
    rec.onerror = () => {
      setMicUi(false);
      $("micHint").textContent =
        "Δεν άκουσα καθαρά. Δοκίμασε ξανά ή γράψε την εργασία.";
    };
    rec.onend = () => setMicUi(false);
    rec.onresult = (event) => {
      const text = event.results?.[0]?.[0]?.transcript || "";
      if (text.trim()) {
        addTask(text, "voice");
        $("micHint").textContent = "Αποθηκεύτηκε από voice memo.";
      }
    };

    try {
      rec.start();
    } catch {
      $("micHint").textContent = "Το μικρόφωνο είναι ήδη σε χρήση.";
      setMicUi(false);
    }
  }

  function toggleMic() {
    if (listening) stopListening();
    else startListening();
  }

  function renderUpcoming() {
    const items = upcomingItems();
    const section = $("upcomingSection");
    const list = $("upcomingList");
    list.innerHTML = "";
    if (!items.length || expenseFilter === "month") {
      section.hidden = true;
      return;
    }
    section.hidden = false;
    for (const item of items.slice(0, 8)) {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `upcoming-item${item.overdue ? " is-overdue" : ""}`;
      const amountText =
        item.amount == null ? "μεταβλητό" : euro.format(item.amount);
      btn.innerHTML = `
        <span class="upcoming-meta">
          <strong>${escapeHtml(item.title)}</strong>
          <span>έως ${escapeHtml(item.dueDate)}${item.overdue ? " · καθυστέρηση" : ""}</span>
        </span>
        <span class="upcoming-amount">${amountText}</span>`;
      btn.addEventListener("click", () => {
        if (item.kind === "expense") openExpenseEdit(item.id);
        else openPayRecurring(item.id);
      });
      li.appendChild(btn);
      list.appendChild(li);
    }
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderExpenses() {
    $("monthTotal").textContent = euro.format(monthTotal());
    renderUpcoming();
    const list = filteredExpenses();
    const root = $("expenseTimeline");
    root.innerHTML = "";
    $("expenseEmpty").hidden = list.length > 0;

    let lastDay = null;
    for (const exp of list) {
      if (exp.date !== lastDay) {
        lastDay = exp.date;
        const h = document.createElement("h3");
        h.className = "day-heading";
        h.textContent = dayLabel(exp.date);
        root.appendChild(h);
      }
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "expense-row";
      const due =
        exp.dueDate && !exp.paid
          ? `<span class="due-chip">έως ${escapeHtml(exp.dueDate)}</span>`
          : "";
      btn.innerHTML = `
        <span class="expense-meta">
          <strong>${escapeHtml(exp.title)}</strong>
          <span class="expense-sub">${escapeHtml(exp.category)}${due ? " · " : ""}${due}</span>
        </span>
        <span class="expense-amount">${euro.format(exp.amount)}</span>`;
      btn.addEventListener("click", () => openExpenseEdit(exp.id));
      root.appendChild(btn);
    }
  }

  function renderRecurring() {
    const list = $("recurringList");
    list.innerHTML = "";
    const items = recurring.filter((r) => r.active);
    $("recurringEmpty").hidden = items.length > 0;
    for (const r of items) {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "account-item";
      const amount =
        r.amountType === "fixed" ? euro.format(r.amount || 0) : "Μεταβλητό";
      btn.innerHTML = `
        <span class="badge badge-asset">${freqLabel(r.frequency)}</span>
        <span class="account-meta">
          <p class="account-name">${escapeHtml(r.title)}</p>
          <p class="account-note">${escapeHtml(r.category)} · επόμενο ${escapeHtml(r.nextDue)}</p>
        </span>
        <span class="account-amount is-asset">${amount}</span>`;
      btn.addEventListener("click", () => openRecurringEdit(r.id));
      li.appendChild(btn);
      list.appendChild(li);
    }
  }

  function renderAccounts() {
    const { have, owe, net } = accounts.reduce(
      (acc, a) => {
        if (a.kind === "asset") acc.have += a.amount;
        else acc.owe += a.amount;
        acc.net = acc.have - acc.owe;
        return acc;
      },
      { have: 0, owe: 0, net: 0 }
    );
    $("totalHave").textContent = euro.format(have);
    $("totalOwe").textContent = euro.format(owe);
    $("totalNet").textContent = euro.format(net);
    $("totalNet").parentElement.classList.toggle("is-negative", net < 0);

    const list = $("accountList");
    list.innerHTML = "";
    const items = accounts
      .filter((a) => accountFilter === "all" || a.kind === accountFilter)
      .sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === "asset" ? -1 : 1;
        return b.amount - a.amount;
      });
    $("accountEmpty").hidden = items.length > 0;
    for (const a of items) {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "account-item";
      btn.innerHTML = `
        <span class="badge badge-${a.kind}">${a.kind === "asset" ? "Έχω" : "Χρωστάω"}</span>
        <span class="account-meta">
          <p class="account-name">${escapeHtml(a.name)}</p>
          ${a.note ? `<p class="account-note">${escapeHtml(a.note)}</p>` : ""}
        </span>
        <span class="account-amount is-${a.kind}">${euro.format(a.amount)}</span>`;
      btn.addEventListener("click", () => openAccountEdit(a.id));
      li.appendChild(btn);
      list.appendChild(li);
    }
  }

  function renderAll() {
    fillCategorySelects();
    renderTasks();
    renderExpenses();
    renderRecurring();
    renderAccounts();
  }

  /* ---------- Dialogs: expenses ---------- */

  function closeDialog(id) {
    const el = $(id);
    if (el.open) el.close();
  }

  function resetReceiptPreview() {
    $("receiptPreview").hidden = true;
    $("receiptImage").removeAttribute("src");
    $("expenseReceiptData").value = "";
    $("ocrStatus").textContent = "";
  }

  function openExpenseCreate(prefill = {}) {
    $("expenseForm").reset();
    $("expenseId").value = "";
    $("expenseFromRecurringId").value = prefill.fromRecurringId || "";
    $("expenseDialogTitle").textContent = prefill.approve
      ? "Έλεγχος από φωτογραφία"
      : "Νέο έξοδο";
    $("saveExpenseBtn").textContent = prefill.approve ? "Έγκριση & καταχώρηση" : "Καταχώρηση";
    $("deleteExpenseBtn").hidden = true;
    $("expenseTitle").value = prefill.title || "";
    $("expenseAmount").value =
      prefill.amount != null && prefill.amount !== "" ? String(prefill.amount) : "";
    $("expenseDate").value = prefill.date || todayStr();
    $("expenseDueDate").value = prefill.dueDate || "";
    $("expensePaid").checked = prefill.paid !== false;
    $("expenseNote").value = prefill.note || "";
    fillCategorySelects();
    if (prefill.category && categories.includes(prefill.category)) {
      $("expenseCategory").value = prefill.category;
    }
    if (prefill.receiptData) {
      $("expenseReceiptData").value = prefill.receiptData;
      $("receiptImage").src = prefill.receiptData;
      $("receiptPreview").hidden = false;
      $("ocrStatus").textContent =
        prefill.ocrNote || "Έλεγξε τα πεδία και πάτα έγκριση.";
    } else {
      resetReceiptPreview();
    }
    $("expenseDialog").showModal();
    $("expenseTitle").focus();
  }

  function openExpenseEdit(id) {
    const exp = expenses.find((e) => e.id === id);
    if (!exp) return;
    openExpenseCreate({
      title: exp.title,
      amount: exp.amount,
      date: exp.date,
      dueDate: exp.dueDate || "",
      paid: exp.paid,
      category: exp.category,
      note: exp.note,
      fromRecurringId: exp.fromRecurringId,
    });
    $("expenseId").value = exp.id;
    $("expenseDialogTitle").textContent = "Επεξεργασία εξόδου";
    $("saveExpenseBtn").textContent = "Αποθήκευση";
    $("deleteExpenseBtn").hidden = false;
  }

  function openPayRecurring(id) {
    const r = recurring.find((x) => x.id === id);
    if (!r) return;
    openExpenseCreate({
      title: r.title,
      amount: r.amountType === "fixed" ? r.amount : "",
      date: todayStr(),
      dueDate: r.nextDue,
      paid: true,
      category: r.category,
      note: r.note,
      fromRecurringId: r.id,
    });
    $("expenseDialogTitle").textContent = "Πληρωμή επαναλαμβανόμενου";
    $("saveExpenseBtn").textContent = "Καταχώρηση πληρωμής";
    if (r.amountType === "variable") $("expenseAmount").focus();
  }

  function saveExpense(event) {
    event.preventDefault();
    const title = $("expenseTitle").value.trim();
    const amount = Number($("expenseAmount").value);
    const date = $("expenseDate").value;
    const dueDate = $("expenseDueDate").value || null;
    const paid = dueDate ? $("expensePaid").checked : true;
    const category = $("expenseCategory").value;
    const note = $("expenseNote").value.trim();
    const id = $("expenseId").value;
    const fromRecurringId = $("expenseFromRecurringId").value || null;

    if (!title || !Number.isFinite(amount) || amount < 0 || !date) return;

    const payload = {
      title,
      amount,
      date,
      dueDate,
      paid,
      category,
      note,
      fromRecurringId,
      receiptData: null,
    };

    if (id) {
      expenses = expenses.map((e) =>
        e.id === id ? { ...e, ...payload } : e
      );
    } else {
      expenses = [
        {
          id: uid(),
          createdAt: new Date().toISOString(),
          ...payload,
        },
        ...expenses,
      ];
      if (fromRecurringId) {
        recurring = recurring.map((r) =>
          r.id === fromRecurringId
            ? { ...r, nextDue: advanceDate(r.nextDue, r.frequency) }
            : r
        );
      }
    }

    persistAll();
    closeDialog("expenseDialog");
    resetReceiptPreview();
    setTab("expenses");
    renderAll();
  }

  /* ---------- Recurring ---------- */

  function syncRecurringAmountField() {
    const type = document.querySelector('input[name="amountType"]:checked')?.value;
    const field = $("recurringAmountField");
    const input = $("recurringAmount");
    if (type === "variable") {
      field.hidden = true;
      input.required = false;
      input.value = "";
    } else {
      field.hidden = false;
      input.required = true;
    }
  }

  function openRecurringCreate() {
    $("recurringForm").reset();
    $("recurringId").value = "";
    $("recurringDialogTitle").textContent = "Νέο επαναλαμβανόμενο";
    $("deleteRecurringBtn").hidden = true;
    $("recurringNextDue").value = todayStr();
    document.querySelector('input[name="amountType"][value="fixed"]').checked = true;
    syncRecurringAmountField();
    fillCategorySelects();
    $("recurringDialog").showModal();
    $("recurringTitle").focus();
  }

  function openRecurringEdit(id) {
    const r = recurring.find((x) => x.id === id);
    if (!r) return;
    openRecurringCreate();
    $("recurringId").value = r.id;
    $("recurringDialogTitle").textContent = "Επεξεργασία";
    $("deleteRecurringBtn").hidden = false;
    $("recurringTitle").value = r.title;
    document.querySelector(
      `input[name="amountType"][value="${r.amountType}"]`
    ).checked = true;
    syncRecurringAmountField();
    if (r.amountType === "fixed") $("recurringAmount").value = String(r.amount ?? "");
    $("recurringFrequency").value = r.frequency;
    $("recurringNextDue").value = r.nextDue;
    $("recurringCategory").value = r.category;
    $("recurringNote").value = r.note || "";
  }

  function saveRecurring(event) {
    event.preventDefault();
    const title = $("recurringTitle").value.trim();
    const amountType = document.querySelector(
      'input[name="amountType"]:checked'
    ).value;
    const amount =
      amountType === "fixed" ? Math.max(0, Number($("recurringAmount").value) || 0) : null;
    const frequency = $("recurringFrequency").value;
    const nextDue = $("recurringNextDue").value;
    const category = $("recurringCategory").value;
    const note = $("recurringNote").value.trim();
    const id = $("recurringId").value;
    if (!title || !nextDue) return;
    if (amountType === "fixed" && !Number.isFinite(amount)) return;

    const payload = {
      title,
      amountType,
      amount,
      frequency,
      nextDue,
      category,
      note,
      active: true,
    };

    if (id) {
      recurring = recurring.map((r) => (r.id === id ? { ...r, ...payload } : r));
    } else {
      recurring = [...recurring, { id: uid(), ...payload }];
    }
    persistAll();
    closeDialog("recurringDialog");
    setTab("recurring");
    renderAll();
  }

  /* ---------- Accounts ---------- */

  function openAccountCreate() {
    $("accountForm").reset();
    $("accountId").value = "";
    $("accountDialogTitle").textContent = "Νέα εγγραφή";
    $("deleteAccountBtn").hidden = true;
    document.querySelector('input[name="kind"][value="asset"]').checked = true;
    $("accountDialog").showModal();
  }

  function openAccountEdit(id) {
    const a = accounts.find((x) => x.id === id);
    if (!a) return;
    openAccountCreate();
    $("accountId").value = a.id;
    $("accountDialogTitle").textContent = "Επεξεργασία";
    $("deleteAccountBtn").hidden = false;
    $("accountName").value = a.name;
    document.querySelector(`input[name="kind"][value="${a.kind}"]`).checked = true;
    $("accountAmount").value = String(a.amount);
    $("accountNote").value = a.note || "";
  }

  function saveAccount(event) {
    event.preventDefault();
    const name = $("accountName").value.trim();
    const amount = Number($("accountAmount").value);
    const kind = document.querySelector('input[name="kind"]:checked').value;
    const note = $("accountNote").value.trim();
    const id = $("accountId").value;
    if (!name || !Number.isFinite(amount) || amount < 0) return;
    if (id) {
      accounts = accounts.map((a) =>
        a.id === id ? { ...a, name, amount, kind, note } : a
      );
    } else {
      accounts = [...accounts, { id: uid(), name, amount, kind, note }];
    }
    persistAll();
    closeDialog("accountDialog");
    renderAll();
  }

  /* ---------- Photo OCR ---------- */

  async function handleScan(file) {
    if (!file || !file.type.startsWith("image/")) {
      alert("Επίλεξε εικόνα λογαριασμού ή απόδειξης.");
      return;
    }
    try {
      $("ocrStatus").textContent = "Συμπίεση εικόνας…";
      openExpenseCreate({
        approve: true,
        date: todayStr(),
        paid: true,
        ocrNote: "Ανάγνωση φωτογραφίας…",
        receiptData: "",
      });
      const dataUrl = await window.IsozugioOcr.compressImage(file);
      $("expenseReceiptData").value = dataUrl;
      $("receiptImage").src = dataUrl;
      $("receiptPreview").hidden = false;
      $("ocrStatus").textContent = "OCR σε εξέλιξη… 0%";

      const text = await window.IsozugioOcr.recognize(dataUrl, (p) => {
        $("ocrStatus").textContent = `OCR σε εξέλιξη… ${p}%`;
      });
      const parsed = window.IsozugioOcr.parseFields(text, categories);
      if (parsed.title) $("expenseTitle").value = parsed.title;
      if (parsed.amount != null) $("expenseAmount").value = String(parsed.amount);
      if (parsed.date) $("expenseDate").value = parsed.date;
      if (parsed.category) $("expenseCategory").value = parsed.category;
      $("ocrStatus").textContent = parsed.amount
        ? "Προσυμπλήρωση έτοιμη — έλεγξε και ενέκρινε."
        : "Δεν βρέθηκε καθαρό ποσό. Συμπλήρωσε χειροκίνητα και ενέκρινε.";
    } catch (err) {
      $("ocrStatus").textContent =
        "Η αυτόματη ανάγνωση απέτυχε. Συμπλήρωσε τα πεδία και καταχώρησε.";
      console.warn(err);
    } finally {
      $("scanInput").value = "";
    }
  }

  /* ---------- Export / import ---------- */

  function exportData() {
    const payload = {
      app: "isozugio",
      version: 3,
      exportedAt: new Date().toISOString(),
      accounts,
      expenses: expenses.map(({ receiptData, ...rest }) => rest),
      recurring,
      categories,
      tasks,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `isozugio-${todayStr()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function importData(file) {
    try {
      const data = JSON.parse(await file.text());
      const nextAccounts = normalizeAccounts(data.accounts || data);
      const nextExpenses = normalizeExpenses(data.expenses || []);
      const nextRecurring = normalizeRecurring(data.recurring || []);
      const nextCategories = normalizeCategories(
        data.categories || DEFAULT_CATEGORIES
      );
      const nextTasks = normalizeTasks(data.tasks || []);
      if (
        !confirm(
          `Αντικατάσταση δεδομένων; Λογαριασμοί ${nextAccounts.length}, έξοδα ${nextExpenses.length}, εργασίες ${nextTasks.length}.`
        )
      ) {
        return;
      }
      accounts = nextAccounts;
      expenses = nextExpenses;
      recurring = nextRecurring;
      categories = nextCategories;
      tasks = nextTasks;
      localStorage.setItem(KEYS.taskDay, todayStr());
      persistAll();
      renderAll();
    } catch {
      alert("Μη έγκυρο αρχείο εξαγωγής Ισοζυγίου.");
    } finally {
      $("importInput").value = "";
    }
  }

  /* ---------- Events ---------- */

  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => setTab(btn.dataset.tab));
  });

  document.querySelectorAll("[data-task-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      taskFilter = btn.dataset.taskFilter;
      document.querySelectorAll("[data-task-filter]").forEach((b) => {
        b.classList.toggle("is-active", b === btn);
      });
      renderTasks();
    });
  });

  $("micBtn").addEventListener("click", toggleMic);
  $("taskQuickForm").addEventListener("submit", (event) => {
    event.preventDefault();
    addTask($("taskQuickInput").value, "text");
    $("taskQuickInput").value = "";
    $("taskQuickInput").focus();
  });

  if (!getSpeechRecognition()) {
    $("micHint").textContent =
      "Αυτός ο browser δεν υποστηρίζει αναγνώριση ομιλίας. Χρησιμοποίησε το πεδίο κειμένου.";
  }

  document.querySelectorAll("[data-expense-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      expenseFilter = btn.dataset.expenseFilter;
      document.querySelectorAll("[data-expense-filter]").forEach((b) => {
        b.classList.toggle("is-active", b === btn);
      });
      renderExpenses();
    });
  });

  document.querySelectorAll("[data-account-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      accountFilter = btn.dataset.accountFilter;
      document.querySelectorAll("[data-account-filter]").forEach((b) => {
        b.classList.toggle("is-active", b === btn);
      });
      renderAccounts();
    });
  });

  document.querySelectorAll("[data-close]").forEach((btn) => {
    btn.addEventListener("click", () => closeDialog(btn.dataset.close));
  });

  $("addExpenseBtn").addEventListener("click", () => openExpenseCreate());
  $("addRecurringBtn").addEventListener("click", openRecurringCreate);
  $("addAccountBtn").addEventListener("click", openAccountCreate);
  $("expenseForm").addEventListener("submit", saveExpense);
  $("recurringForm").addEventListener("submit", saveRecurring);
  $("accountForm").addEventListener("submit", saveAccount);

  $("deleteExpenseBtn").addEventListener("click", () => {
    const id = $("expenseId").value;
    if (!id || !confirm("Να διαγραφεί αυτό το έξοδο;")) return;
    expenses = expenses.filter((e) => e.id !== id);
    persistAll();
    closeDialog("expenseDialog");
    renderAll();
  });

  $("deleteRecurringBtn").addEventListener("click", () => {
    const id = $("recurringId").value;
    if (!id || !confirm("Να διαγραφεί το επαναλαμβανόμενο;")) return;
    recurring = recurring.map((r) =>
      r.id === id ? { ...r, active: false } : r
    );
    persistAll();
    closeDialog("recurringDialog");
    renderAll();
  });

  $("deleteAccountBtn").addEventListener("click", () => {
    const id = $("accountId").value;
    if (!id || !confirm("Να διαγραφεί η εγγραφή;")) return;
    accounts = accounts.filter((a) => a.id !== id);
    persistAll();
    closeDialog("accountDialog");
    renderAll();
  });

  $("addCategoryBtn").addEventListener("click", () => {
    const name = addCategoryInteractive();
    if (name) $("expenseCategory").value = name;
  });
  $("addCategoryBtnRecurring").addEventListener("click", () => {
    const name = addCategoryInteractive();
    if (name) $("recurringCategory").value = name;
  });

  document.querySelectorAll('input[name="amountType"]').forEach((el) => {
    el.addEventListener("change", syncRecurringAmountField);
  });

  $("exportBtn").addEventListener("click", exportData);
  $("importInput").addEventListener("change", () => {
    const f = $("importInput").files?.[0];
    if (f) importData(f);
  });
  $("scanInput").addEventListener("change", () => {
    const f = $("scanInput").files?.[0];
    if (f) handleScan(f);
  });

  ["expenseDialog", "recurringDialog", "accountDialog"].forEach((id) => {
    $(id).addEventListener("click", (e) => {
      if (e.target === $(id)) closeDialog(id);
    });
  });

  $("expenseDueDate").addEventListener("change", () => {
    if ($("expenseDueDate").value && !$("expenseId").value) {
      $("expensePaid").checked = false;
    }
  });

  initData();
  setTab("tasks");
  renderAll();
})();
