"use strict";
/* globals ExtensionCommon, ExtensionUtils, ChromeUtils, Services, Cc, Ci, IOUtils, PathUtils */

var taskPane = class extends ExtensionCommon.ExtensionAPI {
  getAPI(context) {
    const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
    const extension = context.extension;
    const TASK_TYPE = "text/x-tm-task";
    // Fenêtres about:3pane équipées, avec leur état : { filter, conversation, pressed, pending, listeners }.
    const panes = new Map();
    let tasks = [];
    let records = [];
    let settings = null;
    let search = "";
    // <store>
    const Store = (() => {
"use strict";
// Logique pure, sans API Thunderbird.
var Store = {
  DEFAULTS: {
    states: [
      { id: "info", name: "info", closed: false },
      { id: "todo", name: "à faire", closed: false },
      { id: "follow", name: "à suivre", closed: false },
      { id: "wait", name: "attente", closed: false },
      { id: "done", name: "fait", closed: true },
    ],
    defaultState: "todo",
    prioMin: 0,
    prioMax: 10,
    prioDefault: 5,
    highFirst: true,
    report: {
      to: "",
      cc: "",
      subject: "Tâches en cours au {date}",
      header: "Point sur les tâches au {date}",
      line: "- [{priorite}] {titre} ({etat}) {echeance}\n{detail}\n{mails}",
      footer: "Cordialement",
      states: ["todo", "follow", "wait"],
    },
  },

  settings(saved = {}) {
    const s = { ...structuredClone(this.DEFAULTS), ...saved };
    s.report = { ...this.DEFAULTS.report, ...saved.report };
    return s;
  },

  scope(value) {
    // Les deux élargissements peuvent être activés indépendamment.
    return ["person", "thread", "both"].includes(value) ? value : "linked";
  },

  color(value) {
    return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : "#64748b";
  },

  // Correspondants : seulement les expéditeurs/destinataires directs, hors identités propres.
  contacts(from, to, own) {
    const external = addresses => addresses.map(a => a.trim().toLowerCase()).filter(a => a && !own.has(a));
    const senders = external(from);
    return [...new Set(senders.length ? senders : external(to))];
  },

  BACKUP: { folder: "", keep: 30, id: "", last: "", file: "", hash: "", error: "" },

  // Contenu d'une sauvegarde : le même format que l'export, sans l'état plié ou déplié des fiches.
  backupText(tasks, settings, workspace = []) {
    return JSON.stringify({ tasks: tasks.map(t => ({ ...t, open: false })), settings, workspace: workspace.map(t => ({ ...t, open: false })) }, null, 2);
  },

  isClosed(task, s) {
    return !!s.states.find(x => x.id === task.state)?.closed;
  },

  // Complète les tâches d'une version précédente (1.0 : done, priorités 1 à 3).
  migrate(tasks, s) {
    const closed = s.states.find(x => x.closed)?.id;
    return tasks.map(t => {
      if (t.state !== undefined) {
        return t;
      }
      const { done, ...rest } = t;
      return { ...rest, desc: "", folder: "", state: done ? closed : s.defaultState,
        priority: { 1: 8, 2: 5, 3: 2 }[t.priority] ?? s.prioDefault };
    });
  },

  sort(tasks, s) {
    const way = s.highFirst ? -1 : 1;
    return [...tasks].sort((a, b) =>
      this.isClosed(a, s) - this.isClosed(b, s) || way * (a.priority - b.priority));
  },

  // view : all | folder | sub | sel | hot ; state : open | all | identifiant d'état
  filter(tasks, s, { view = "all", state = "open", folder = "", mids = [], text = "", today }) {
    const week = new Date(Date.parse(today) + 7 * 864e5).toISOString().slice(0, 10);
    const span = s.prioMax - s.prioMin;
    return tasks.filter(t => {
      if (state === "open" ? this.isClosed(t, s) : state !== "all" && t.state !== state) {
        return false;
      }
      if (text && !`${t.title} ${t.desc} ${t.mails.map(m => m.subject).join(" ")}`
        .toLowerCase().includes(text.toLowerCase())) {
        return false;
      }
      if (view === "folder") {
        return t.folder === folder;
      }
      if (view === "sub") {
        return t.folder === folder || t.folder.startsWith(`${folder}/`);
      }
      if (view === "sel") {
        return t.mails.some(m => mids.includes(m.mid));
      }
      if (view === "hot") {
        const rank = s.highFirst ? t.priority - s.prioMin : s.prioMax - t.priority;
        return !this.isClosed(t, s) && (rank >= 0.7 * span || (!!t.due && t.due <= week));
      }
      return true;
    });
  },

  apply(tasks, a, s, now = Date.now()) {
    const list = structuredClone(tasks);
    const task = list.find(t => t.id === a.id);
    const link = (t, mails) => {
      for (const m of mails || []) {
        if (!t.mails.some(x => x.mid === m.mid)) {
          t.mails.push(m);
        }
      }
    };
    if (a.type === "add") {
      const title = (a.title || a.mails?.[0]?.subject || "").trim() || "Nouvelle tâche";
      const t = { id: a.id || `${now}-${Math.random().toString(36).slice(2, 7)}`, title, desc: "",
        ...(a.parentId ? { parentId: a.parentId } : {}),
        priority: s.prioDefault, state: s.defaultState, due: "", folder: a.folder || "",
        scope: "linked", color: "#64748b", colorMails: false, open: false, mails: [], created: new Date(now).toLocaleDateString("sv-SE"), completed: "" };
      link(t, a.mails);
      list.push(t);
    } else if (a.type === "moved") {
      // La tâche suit ses mails si tous ceux qui sont liés quittent son dossier ensemble.
      for (const t of list) {
        if (t.folder === a.from && t.mails.length && t.mails.every(m => a.mids.includes(m.mid))) {
          t.folder = a.to;
        }
      }
    } else if (a.type === "folderMoved") {
      for (const t of list) {
        if (t.folder === a.from || t.folder.startsWith(`${a.from}/`)) {
          t.folder = a.to + t.folder.slice(a.from.length);
        }
      }
    } else if (a.type === "collapse") {
      for (const t of list) {
        t.open = false;
      }
    } else if (!task) {
      return list;
    } else if (a.type === "link") {
      link(task, a.mails);
    } else if (a.type === "unlink") {
      task.mails = task.mails.filter(m => m.mid !== a.mid);
    } else if (a.type === "delete") {
      return list.filter(t => t !== task);
    } else if (a.type === "update") {
      const wasClosed = this.isClosed(task, s);
      for (const key of ["title", "desc", "priority", "state", "due", "open", "folder", "parentId"]) {
        if (key in a) {
          task[key] = a[key];
        }
      }
      if ("scope" in a) task.scope = this.scope(a.scope);
      if ("color" in a) task.color = this.color(a.color);
      if ("colorMails" in a) task.colorMails = a.colorMails === true;
      // La date de réalisation et l'état « terminé » vont ensemble.
      if ("completed" in a) {
        task.completed = a.completed;
        if (a.completed && !this.isClosed(task, s)) {
          task.state = s.states.find(x => x.closed)?.id ?? task.state;
        } else if (!a.completed && this.isClosed(task, s)) {
          task.state = s.defaultState;
        }
      } else if (this.isClosed(task, s) !== wasClosed) {
        task.completed = wasClosed ? "" : new Date(now).toLocaleDateString("sv-SE");
      }
    } else if (a.type === "move" && a.before !== a.id) {
      const target = list.find(t => t.id === a.before);
      if (target) {
        list.splice(list.indexOf(task), 1);
        task.priority = target.priority;
        list.splice(list.indexOf(target), 0, task);
      }
    }
    return list;
  },

  // Les objets de production restent séparés des tâches historiques, notamment pour le rapport.
  kind(t) { return t.kind || "task"; },
  workspace(raw, s) {
    return (Array.isArray(raw) ? raw : []).filter(t => t && t.id && ["client", "project", "event"].includes(t.kind)).map(t => ({
      title: "Sans titre", desc: "", folder: "", priority: s.prioDefault, state: s.defaultState,
      parentId: "", open: false, mails: [], scope: "linked", color: "#64748b", colorMails: false,
      includeChildren: true, archived: false, eventType: "meeting", eventStatus: "option", start: "", end: "", allDay: true,
      location: "", calendarId: "", eventId: "", calendarRevision: 0, ...t,
      mails: Array.isArray(t.mails) ? t.mails : [],
    }));
  },
  workspaceApply(workspace, a, s, now = Date.now()) {
    const list = this.workspace(structuredClone(workspace), s);
    if (a.type === "workspaceAdd") {
      const kind = a.kind;
      if (!["client", "project", "event"].includes(kind)) return list;
      const parent = list.find(t => t.id === a.parentId);
      if ((kind === "project" && parent?.kind !== "client") || (kind === "event" && parent?.kind !== "project")) return list;
      const item = { id: a.id || `${kind}-${now}-${Math.random().toString(36).slice(2, 8)}`, kind,
        title: String(a.title || "").trim() || (kind === "event" ? "Nouvel événement" : kind === "client" ? "Nouveau client" : "Nouveau projet"),
        parentId: kind === "client" ? "" : parent.id, open: true, color: kind === "client" ? "#3b82f6" : kind === "project" ? "#22a06b" : "#d97706",
        start: a.start || "", end: a.end || "", mails: a.mails || [] };
      return this.workspace([...list, item], s);
    }
    const item = list.find(t => t.id === a.id);
    if (!item) return list;
    // Une lecture asynchrone de l'ancien agenda ne doit pas écraser un lien remplacé.
    if (a.expectedCalendar && ((item.calendarId || "") !== a.expectedCalendar.calendarId || (item.eventId || "") !== a.expectedCalendar.eventId || (item.calendarRevision || 0) !== a.expectedCalendar.calendarRevision)) return list;
    if (a.type === "update") {
      for (const k of ["title","desc","open","includeChildren","archived","eventType","eventStatus","start","end","allDay","location","calendarId","eventId","calendarRevision"]) {
        if (k in a) item[k] = a[k];
      }
      if ("parentId" in a) {
        const parent = list.find(t => t.id === a.parentId);
        if ((item.kind === "project" && parent?.kind === "client") || (item.kind === "event" && parent?.kind === "project")) item.parentId = parent.id;
      }
      if ("scope" in a) item.scope = this.scope(a.scope);
      if ("color" in a) item.color = this.color(a.color);
      if ("colorMails" in a) item.colorMails = a.colorMails === true;
    } else if (a.type === "link") {
      for (const m of a.mails || []) if (m.mid && !item.mails.some(x => x.mid === m.mid)) item.mails.push(m);
    } else if (a.type === "unlink") item.mails = item.mails.filter(m => m.mid !== a.mid);
    // Pas de suppression en cascade : archiver est réversible. Suppression des objets vides seulement.
    else if (a.type === "delete" && !item.mails.length && !item.eventId && !list.some(t => t.parentId === item.id)) return list.filter(t => t.id !== item.id);
    return list;
  },
  // Suppression explicite du sous-arbre de production. Les tâches deviennent indépendantes.
  workspaceSubtree(workspace, id) {
    const ids = new Set();
    const visit = key => {
      if (ids.has(key) || !workspace.some(t => t.id === key)) return;
      ids.add(key);
      for (const t of workspace) if (t.parentId === key) visit(t.id);
    };
    visit(id);
    return ids;
  },
  removeWorkspace(tasks, workspace, id) {
    const ids = this.workspaceSubtree(workspace, id);
    return { workspace: workspace.filter(t => !ids.has(t.id)),
      tasks: tasks.map(t => ids.has(t.parentId) ? { ...t, parentId: "" } : t) };
  },
  collect(records, id, include = true) {
    const visited = new Set(), mails = new Map();
    const walk = key => {
      if (visited.has(key)) return;
      visited.add(key);
      const item = records.find(t => t.id === key);
      if (!item) return;
      for (const m of item.mails || []) if (m.mid && !mails.has(m.mid)) mails.set(m.mid, m);
      if (include) for (const child of records.filter(t => t.parentId === key)) walk(child.id);
    };
    walk(id);
    return [...mails.values()];
  },
  filterRecords(records) {
    return records.map(t => ({ ...t, directMails: t.mails, mails: this.collect(records, t.id, this.kind(t) !== "task" && t.includeChildren !== false) }));
  },

  folderName(uri) {
    if (!uri) {
      return "Sans dossier";
    }
    const last = uri.split("/").pop();
    try {
      return decodeURIComponent(last);
    } catch {
      return last;
    }
  },

  // Événement d'agenda sur une journée (format iCalendar).
  ics({ uid, title, description, date, now = new Date() }) {
    const text = v => String(v).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,")
      .replace(/\r\n|\r|\n/g, "\\n").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "");
    const day = d => d.toISOString().slice(0, 10).replace(/-/g, "");
    const start = new Date(`${date}T00:00:00Z`);
    const end = new Date(start.getTime() + 86400000);
    // La norme limite les lignes à 75 octets : la suite commence par une espace.
    const fold = line => {
      let out = "", size = 0;
      for (const c of line) {
        const code = c.codePointAt(0);
        const bytes = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
        if (size + bytes > 75) {
          out += "\r\n ";
          size = 1;
        }
        out += c;
        size += bytes;
      }
      return out;
    };
    return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Taches et mails//FR", "BEGIN:VEVENT",
      `UID:${text(uid)}@taches-mails`, `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d+/g, "")}`,
      `DTSTART;VALUE=DATE:${day(start)}`, `DTEND;VALUE=DATE:${day(end)}`,
      `SUMMARY:${text(title)}`, `DESCRIPTION:${text(description)}`, "END:VEVENT", "END:VCALENDAR", ""]
      .map(fold).join("\r\n");
  },

  // Transfert d'une tâche à un collègue : objet, texte du mail et événement joint.
  transfer(task, s, mails, today, now = new Date()) {
    const fr = d => d.split("-").reverse().join("/");
    const esc = v => String(v).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
    const head = [
      `Tâche : ${task.title}`,
      `État : ${s.states.find(x => x.id === task.state)?.name || ""}`,
      `Priorité : ${task.priority}`,
      task.due ? `Échéance : ${fr(task.due)}` : `Sans échéance (événement placé le ${fr(today)})`,
    ];
    if (task.desc) {
      head.push("", task.desc);
    }
    const blocks = mails.map(m => [
      `--- Mail : ${m.subject}`,
      m.author ? `De : ${m.author}` : "",
      m.date ? `Date : ${m.date}` : "",
      "",
      m.missing ? "(mail introuvable : ni son texte ni sa pièce jointe ne sont inclus)"
        : m.text.length > 4000
          ? `${m.text.slice(0, 4000)}\n[… ${m.attached ? "suite dans le mail joint" : "texte coupé"}]` : m.text,
      m.missing || m.attached ? "" : "(le mail d'origine n'a pas pu être joint)",
    ].filter((line, i) => i === 3 || line).join("\n"));
    const full = [...head, "", ...blocks.flatMap(b => [b, ""])].join("\n").trim();
    return {
      subject: `Tâche : ${task.title}`,
      body: `<div style="white-space: pre-wrap">${esc(full)}</div>`,
      ics: this.ics({ uid: task.id, title: task.title, description: full, date: task.due || today, now }),
    };
  },

  // Rapport HTML : liste imbriquée suivant l'arborescence des dossiers.
  report(tasks, s, today) {
    const r = s.report;
    const fr = d => (d ? d.split("-").reverse().join("/") : "");
    const esc = v => String(v).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
    const fill = (text, values) =>
      text.replace(/\{(\w+)\}/g, (all, key) => (key in values ? values[key] : all));
    const html = text => esc(text).replace(/\n/g, "<br>");
    const root = { tasks: [], children: new Map() };
    for (const t of this.sort(tasks.filter(x => r.states.includes(x.state)), s)) {
      let node = root;
      // On ignore « imap://compte@serveur » pour ne garder que le chemin des dossiers.
      const parts = t.folder ? t.folder.split("/").slice(3) : [];
      for (const part of parts.length ? parts : [""]) {
        const name = this.folderName(part);
        if (!node.children.has(name)) {
          node.children.set(name, { tasks: [], children: new Map() });
        }
        node = node.children.get(name);
      }
      node.tasks.push(t);
    }
    const line = t => fill(r.line, {
      titre: t.title,
      priorite: t.priority,
      etat: s.states.find(x => x.id === t.state)?.name || "",
      echeance: t.due ? `échéance ${fr(t.due)}` : "",
      creation: fr(t.created),
      realisation: fr(t.completed),
      detail: t.desc,
      dossier: this.folderName(t.folder),
      mails: t.mails.map(m => `mail : ${m.subject}`).join("\n"),
    }).replace(/ +$/gm, "").replace(/\n{2,}/g, "\n").trim();
    const list = node => {
      const items = node.tasks.map(t => `<li>${html(line(t))}</li>`);
      for (const [name, child] of [...node.children].sort((a, b) => a[0].localeCompare(b[0]))) {
        items.push(`<li><b>${esc(name)}</b>${list(child)}</li>`);
      }
      return `<ul>${items.join("")}</ul>`;
    };
    const date = fr(today);
    return {
      subject: fill(r.subject, { date }),
      body: `<p>${html(fill(r.header, { date }))}</p>${list(root)}<p>${html(fill(r.footer, { date }))}</p>`,
    };
  },
};
return Store;
    })();
    // </store>
    // <css>
    const CSS = "/* Le panneau conserve le thème et le redimensionnement de Thunderbird. */\n#folderPane > #folderTree { flex: 1 1 0; min-height: 0; }\n#tm-split { flex: 0 0 7px; touch-action: none; cursor: ns-resize; border-top: 1px solid color-mix(in srgb, currentColor 20%, transparent); }\n#tm-panel { --tm-border: color-mix(in srgb, currentColor 15%, transparent); --tm-soft: color-mix(in srgb, currentColor 5%, transparent); flex: 0 1 auto; display: flex; flex-direction: column; min-height: 80px; overflow: hidden; font-size: .95em; gap: 5px; padding: 0 5px 5px; }\n#tm-panel .tm-head { display: flex; gap: 5px; align-items: center; padding: 0 2px; flex: none; }\n#tm-panel .tm-head input[type=text] { flex: 1; min-width: 0; }\n#tm-panel input:not([type=checkbox]), #tm-panel textarea { min-width: 0; border: 1px solid var(--tm-border); border-radius: 6px; background: var(--tm-soft); color: inherit; padding: 5px; font: inherit; box-sizing: border-box; }\n#tm-panel .tm-search { flex: none; margin: 0 2px; }\n#tm-panel .tm-list { flex: 1 1 0; min-height: 0; overflow: auto; padding: 0 1px 5px; }\n#tm-panel .tm-task { border: 1px solid transparent; border-inline-start: 4px solid var(--tm-task-color, #64748b); border-radius: 4px; padding: 0 3px; margin: 0 0 2px; }\n#tm-panel .tm-task.open { border-color: var(--tm-border); border-inline-start-color: var(--tm-task-color, #64748b); padding-bottom: 7px; margin: 4px 0; background: var(--tm-soft); }\n#tm-panel .tm-task.tm-active { background: color-mix(in srgb, var(--tm-task-color) 18%, transparent); }\n#tm-panel .tm-row { display: flex; align-items: center; gap: 5px; min-width: 0; }\n/* Une seule ligne par tâche repliée : mails, priorité, état, titre, échéance. */\n#tm-panel .tm-line { cursor: pointer; min-height: 25px; }\n#tm-panel .tm-line:hover { background: color-mix(in srgb, currentColor 10%, transparent); border-radius: 4px; }\n#tm-panel .tm-title { flex: 1; min-width: 3em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }\n#tm-panel .done .tm-title { text-decoration: line-through; opacity: .6; }\n#tm-panel .tm-btn { background: transparent; border: 1px solid transparent; border-radius: 5px; color: inherit; cursor: pointer; padding: 4px 5px; min-width: 0; margin: 0; font: inherit; }\n#tm-panel .tm-btn:hover { background: var(--tm-soft); border-color: var(--tm-border); }\n#tm-panel .tm-btn:focus-visible, #tm-panel .tm-swatch:focus-visible { outline: 2px solid #3b82f6; outline-offset: 1px; }\n#tm-panel .tm-filter { flex: none; min-width: 2.7em; padding: 1px 3px; text-align: center; }\n#tm-panel .tm-filter.on, #tm-panel .tm-banner { background: #2563a6; color: white; border-radius: 6px; }\n#tm-panel .tm-banner { flex: none; text-align: start; padding: 6px 8px; border: 0; margin: 0 2px; cursor: pointer; font: inherit; white-space: normal; }\n#tm-panel .tm-banner[hidden], #tm-panel .tm-warning[hidden], #tm-panel .tm-wide[hidden] { display: none; }\n#tm-panel .tm-warning { flex: none; margin: 0 2px; text-align: start; color: #e0393e; font-weight: bold; }\n#tm-panel .tm-wide { flex: none; display: flex; flex-wrap: wrap; gap: 1px 14px; padding: 3px 7px; border: 1px solid var(--tm-border); border-radius: 6px; margin: 0 2px; background: var(--tm-soft); }\n#tm-panel .tm-card-options { display: flex; flex-wrap: wrap; gap: 1px 14px; }\n#tm-panel .tm-card-options input { accent-color: var(--tm-task-color); }\n#tm-panel .tm-check { display: flex; align-items: center; gap: 6px; font-size: .92em; cursor: pointer; padding: 2px 0; }\n#tm-panel .tm-check input { flex: none; margin: 0; accent-color: #2563a6; }\n#tm-panel .tm-palette { display: flex; flex-wrap: wrap; gap: 5px; padding: 3px 0; }\n#tm-panel .tm-swatch { appearance: none !important; box-sizing: border-box !important; flex: 0 0 22px !important; width: 22px !important; min-width: 22px !important; max-width: 22px !important; height: 22px !important; min-height: 22px !important; max-height: 22px !important; display: inline-flex; align-items: center; justify-content: center; line-height: 1; border: 1px solid var(--tm-border); border-radius: 50%; color: white; font-weight: bold; cursor: pointer; margin: 0; padding: 0; }\n#tm-panel .tm-swatch[aria-pressed=true] { outline: 2px solid CanvasText; outline-offset: 2px; }\n#tm-panel .tm-badge { flex: none; min-width: 1.7em; text-align: center; color: white; font-weight: bold; border-radius: 3px; }\n#tm-panel .tm-state { flex: none; width: 4em; font-size: .88em; opacity: .85; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n#tm-panel .tm-date { flex: none; font-size: .88em; opacity: .85; }\n#tm-panel .soon, #tm-panel .late { opacity: 1; }\n#tm-panel .soon { color: #d97706; font-weight: bold; }\n#tm-panel .late { color: #e0393e; font-weight: bold; }\n#tm-panel .tm-field { margin: 5px 0; }\n#tm-panel .tm-field > span:first-child { width: 5.7em; flex: none; opacity: .8; font-size: .9em; }\n#tm-panel .tm-field > :last-child { flex: 1; min-width: 0; }\n#tm-panel .tm-views menulist { flex: 1; min-width: 0; margin: 0; }\n#tm-panel .tm-field menulist { min-width: 0; margin: 0; font-size: .9em; }\n#tm-panel .tm-desc { width: 100%; resize: vertical; font-size: .9em; }\n#tm-panel .tm-folder { font-size: .85em; opacity: .8; margin: 5px 0; }\n#tm-panel .tm-mail { display: flex; align-items: center; gap: 4px; padding: 3px 5px; margin: 3px 0; border-radius: 4px; background: var(--tm-soft); cursor: pointer; }\n#tm-panel .tm-mail span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n#tm-panel .tm-mail:hover span { text-decoration: underline; }\n#tm-panel .tm-transfer { font-size: .9em; }\n#tm-panel .tm-delete { font-size: .85em; color: #d54848; }\n#tm-panel .tm-drop { outline: 2px dashed #3b82f6; outline-offset: -2px; }\n#tm-panel .tm-empty { padding: 8px; opacity: .7; }\n/* Les lignes recyclées par Thunderbird sont recolorées selon leur index courant. */\n#threadTree [data-tm-colored] { box-shadow: inset 4px 0 var(--tm-mail-color); }\n#threadTree [data-tm-colored]:not(.selected):not([aria-selected=true]):not(:hover) { background-color: color-mix(in srgb, var(--tm-mail-color) 13%, transparent) !important; }\n#tm-panel .tm-heading { font-weight: 700; font-size: 1em; padding: 2px 3px; }\n#threadTree [data-tm-colored] > td:first-child { box-shadow: inset 3px 0 var(--tm-mail-color); }\n#tm-panel .tm-check[hidden] { display: none !important; }\n#tm-panel .tm-mail.tm-mail-painted { border-inline-start: 3px solid var(--tm-task-color); background: color-mix(in srgb, var(--tm-task-color) 13%, transparent); }\n#tm-panel .tm-scope-error { flex-basis: 100%; color: #e87979; font-size: .85em; white-space: normal; overflow-wrap: anywhere; }\n#tm-panel .tm-scope-error[hidden] { display: none; }\n/* V2 — panneau compact, couleurs adaptées au thème Thunderbird. */\n#tm-panel { gap: 7px; padding: 3px 7px 7px; }\n#tm-panel [hidden] { display: none !important; }\n#tm-panel .tm-heading { font-size: 1.15em; font-weight: 700; }\n#tm-panel .tm-tabs { display:flex; flex:none; gap:4px; }\n#tm-panel .tm-tab { flex:1; min-width:0; border:0; border-radius:6px; background:var(--tm-soft); color:inherit; font:inherit; padding:7px 2px; cursor:pointer; }\n#tm-panel .tm-tab[aria-pressed=true], #tm-panel .tm-primary { background:#255e9b; color:white; border-radius:6px; }\n#tm-panel .tm-primary { width:100%; margin-top:4px; padding:7px; }\n#tm-panel .tm-badge { color:inherit; background:var(--tm-soft); font-weight:normal; }\n#tm-panel .tm-workspace { display:flex; flex-direction:column; gap:7px; }\n#tm-panel .tm-work-card { display:flex; flex-direction:column; gap:6px; padding:8px; border:1px solid var(--tm-border); border-inline-start:3px solid var(--tm-task-color); border-radius:8px; background:var(--tm-soft); min-width:0; }\n#tm-panel .tm-work-card.tm-active { border-color:var(--tm-task-color); }\n#tm-panel .tm-work-card .tm-work-card { padding:7px 5px; }\n#tm-panel .tm-work-card .tm-title { text-align:start; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; padding:2px; }\n#tm-panel .tm-muted { opacity:.75; font-size:.86em; overflow-wrap:anywhere; }\n#tm-panel .tm-counts { display:flex; flex-wrap:wrap; gap:8px; font-size:.88em; opacity:.85; }\n#tm-panel .tm-status { font-size:.83em; background:color-mix(in srgb,#22a06b 18%,transparent); border-radius:8px; padding:3px 5px; white-space:nowrap; }\n#tm-panel .tm-section { display:flex; align-items:center; gap:4px; font-weight:600; border-top:1px solid var(--tm-border); padding-top:5px; flex-wrap:wrap; }\n#tm-panel .tm-section > span:first-child { flex:1; }\n#tm-panel .tm-section .tm-btn { font-weight:normal; }\n#tm-panel .tm-vfield { display:flex; flex-wrap:wrap; align-items:center; gap:4px; }\n#tm-panel .tm-vfield > span { flex:0 0 4.8em; }\n#tm-panel .tm-vfield > input, #tm-panel .tm-vfield > menulist { flex:1; min-width:0; }\n#tm-panel .tm-vfield > input[type=color] { flex:0 0 46px; height:26px; padding:1px; }\n#tm-panel .tm-work-card textarea { resize:vertical; width:100%; }\n#tm-panel .tm-work-mails { display:flex; flex-direction:column; border-radius:5px; padding:4px; background:var(--tm-soft); gap:3px; }\n#tm-panel .tm-work-mails .tm-card-options { display:flex; flex-direction:column; gap:0; }\n#tm-panel .tm-work-mails > .tm-btn { align-self:start; }\n#tm-panel .tm-task-row, #tm-panel .tm-event-line { display:flex; align-items:center; gap:4px; min-width:0; }\n#tm-panel .tm-task-row.done .tm-title { text-decoration:line-through; opacity:.65; }\n#tm-panel .tm-event-date { font-size:.85em; font-weight:600; padding:4px; border-radius:4px; background:var(--tm-soft); flex:none; }\n#tm-panel .tm-event-icon { font-size:1.15em; flex:none; }\n#tm-panel .tm-event-main { display:flex; flex-direction:column; flex:1; min-width:0; }\n#tm-panel .tm-event-main .tm-btn { text-align:start; }\n\n#tm-panel .tm-wrap { flex-wrap:wrap; }\n#tm-panel .tm-calendar-missing { color:inherit; border-inline-start:3px solid #d97706; padding:4px 6px; background:var(--tm-soft); font-size:.9em; }\n#tm-panel .tm-work-card .tm-delete { color: #d54848; }\n";
    // </css>
    const COLUMN = "tachesMails";
    const termId = `tachesmails#link-${Date.now()}`;
    let columns = null;
    let mfnListener = null;
    let fire = null;
    let timer = null;
    const colorCache = new Map();
    let colorJob = null;
    const pendingOptions = new Map();

    const send = action => fire?.async(action);
    const today = () => new Date().toLocaleDateString("sv-SE");
    const pref = (name, fallback) => Services.prefs.getStringPref(`extensions.tachesmails.${name}`, fallback);
    const setPref = (name, value) => Services.prefs.setStringPref(`extensions.tachesmails.${name}`, value);

    function addExtras() {
      // Filtre de la liste des mails : critère de recherche « lié à la tâche X ».
      MailServices.filters.addCustomTerm({
        id: termId,
        name: "Tâches et mails",
        needsBody: false,
        getEnabled: () => true,
        getAvailable: () => true,
        getAvailableOperators: () => [Ci.nsMsgSearchOp.Is],
        match: (hdr, taskId) =>
          !!tasks.find(t => t.id === taskId)?.mails.some(m => m.mid === hdr.messageId),
      });
      try {
        columns = ChromeUtils.importESModule("chrome://messenger/content/ThreadPaneColumns.mjs").ThreadPaneColumns;
        const titles = hdr => tasks
          .filter(t => t.mails.some(m => m.mid === hdr.messageId)).map(t => t.title).join(", ");
        columns.addCustomColumn(COLUMN, { name: "Tâches", sortable: true, textCallback: titles });
      } catch (error) {
        console.error("Colonne Tâches indisponible", error);
      }
      // Les tâches suivent les mails et les dossiers déplacés ou renommés.
      const trash = 0x100;
      mfnListener = {
        msgsMoveCopyCompleted(isMove, hdrs, dest) {
          if (!isMove || !hdrs.length || dest.getFlag(trash)) {
            return;
          }
          send({ type: "moved", mids: [...hdrs].map(h => h.messageId),
            from: hdrs[0].folder.URI, to: dest.URI });
        },
        folderRenamed(before, after) {
          send({ type: "folderMoved", from: before.URI, to: after.URI });
        },
        folderMoveCopyCompleted(isMove, source, dest) {
          const child = isMove && !dest.getFlag(trash) && dest.getChildNamed(source.name);
          if (child) {
            send({ type: "folderMoved", from: source.URI, to: child.URI });
          }
        },
      };
      const mfn = MailServices.mfn;
      mfn.addListener(mfnListener,
        mfn.msgsMoveCopyCompleted | mfn.folderRenamed | mfn.folderMoveCopyCompleted);
    }

    // Dossiers où chercher : le dossier affiché d'abord, les archives (doublons possibles) en dernier.
    function searchedFolders(current) {
      const { Trash, Junk, Drafts, Templates, Queue, Virtual, Archive } = Ci.nsMsgFolderFlags;
      const rank = f => (f === current ? 0 : f.isSpecialFolder(Archive, true) ? 2 : 1);
      return MailServices.accounts.allServers
        .filter(server => !["nntp", "rss", "im"].includes(server.type))
        .flatMap(server => [...server.rootFolder.descendants])
        .filter(f => !f.isSpecialFolder(Trash | Junk, true) && !f.getFlag(Virtual) &&
          !f.getFlag(Drafts) && !f.getFlag(Templates) && !f.getFlag(Queue))
        .sort((a, b) => rank(a) - rank(b));
    }

    function addresses(value) {
      try {
        return MailServices.headerParser.parseEncodedHeader(value || "", "UTF-8")
          .map(a => a.email?.trim().toLowerCase()).filter(Boolean);
      } catch {
        return [];
      }
    }

    function ownAddresses() {
      return new Set([...MailServices.accounts.allIdentities].map(i => i.email?.trim().toLowerCase()).filter(Boolean));
    }

    // Tous les échanges avec les correspondants d'une tâche, y compris dans les autres dossiers.
    async function findConversations(win, task, current, view) {
      const ids = new Set(task.mails.map(m => m.mid));
      const own = ownAddresses();
      const contacts = new Set();
      const threadIds = new Set(ids);
      const mode = Store.scope(task.scope);
      const withPeople = mode === "person" || mode === "both";
      const withThread = mode === "thread" || mode === "both";
      const refs = hdr => {
        const out = [];
        try { for (let i = 0; i < hdr.numReferences; i++) out.push(hdr.getStringReference(i)); } catch {}
        return out.filter(Boolean);
      };
      const folders = searchedFolders(current);
      const open = folder => {
        try {
          return folder.msgDatabase;
        } catch {
          return null; // dossier jamais ouvert, sans index
        }
      };
      const wasOpen = new Set(folders.filter(f => f.databaseOpen));
      const pause = () => new Promise(resolve => win.setTimeout(resolve, 0));
      // 1. Relever les correspondants des mails liés, où qu'ils soient rangés.
      const missing = new Set(ids);
      for (const folder of folders) {
        if (!missing.size || view.stopped) {
          break;
        }
        const db = open(folder);
        for (const mid of db ? [...missing] : []) {
          const hdr = db.getMsgHdrForMessageID(mid);
          if (hdr) {
            missing.delete(mid);
            if (withPeople) Store.contacts(addresses(hdr.author), addresses(hdr.recipients), own).forEach(a => contacts.add(a));
            if (withThread) refs(hdr).forEach(id => threadIds.add(id));
          }
        }
        await pause();
      }
      // Les anciens liens conservent au moins l'expéditeur si le message a disparu.
      for (const mail of task.mails.filter(m => missing.has(m.mid))) {
        if (withPeople) Store.contacts(addresses(mail.author), [], own).forEach(a => contacts.add(a));
      }
      // 2. Parcourir les dossiers par petits lots, pour ne pas figer Thunderbird.
      const found = new Map();
      for (const folder of folders) {
        const db = view.stopped ? null : open(folder);
        if (!db) {
          continue;
        }
        let used = false;
        let start = Date.now();
        for (const hdr of db.enumerateMessages()) {
          if (!found.has(hdr.messageId) && !(hdr.flags & Ci.nsMsgMessageFlags.IMAPDeleted) &&
              (ids.has(hdr.messageId) ||
                (withPeople && [...addresses(hdr.author), ...addresses(hdr.recipients)].some(a => contacts.has(a))) ||
                (withThread && (threadIds.has(hdr.messageId) || refs(hdr).some(id => threadIds.has(id)))))) {
            found.set(hdr.messageId, hdr);
            used = true;
          }
          if (Date.now() - start > 30) {
            await pause();
            if (view.stopped) {
              break;
            }
            start = Date.now();
          }
        }
        if (!used && !wasOpen.has(folder)) {
          folder.msgDatabase = null; // libère la mémoire
        }
      }
      return [...found.values()];
    }

    // Vue « synthétique » de Thunderbird : une liste de mails venant de plusieurs dossiers.
    const scopeKey = task => JSON.stringify([Store.scope(task.scope), task.mails.map(m => [m.mid, m.author])]);

    // Couleurs locales : aucun tag IMAP, aucune modification du message.
    function colorRows(win) {
      const tree = win.threadTree || win.document.getElementById("threadTree");
      if (!tree?.querySelectorAll) return;
      const colored = Store.sort(tasks.filter(t => t.colorMails === true), settings);
      for (const row of tree.querySelectorAll('tr, [is="thread-card"], [is="thread-row"]')) {
        const index = row.index ?? (row.hasAttribute("data-index") ? Number(row.getAttribute("data-index")) : -1);
        let hdr;
        if (Number.isInteger(index) && index >= 0) {
          try { hdr = win.gDBView?.getMsgHdrAt(index); } catch {}
        }
        const direct = hdr && colored.find(t => t.mails.some(m => m.mid === hdr.messageId));
        const expanded = hdr && colored.find(t => {
          const cached = colorCache.get(t.id);
          return Store.scope(t.scope) !== "linked" && cached?.key === scopeKey(t) && cached.ids.has(hdr.messageId);
        });
        const task = direct || expanded;
        if (task) {
          const color = Store.color(task.color);
          if (row.style.getPropertyValue("--tm-mail-color") !== color) row.style.setProperty("--tm-mail-color", color);
          if (!row.hasAttribute("data-tm-colored")) row.setAttribute("data-tm-colored", "");
        } else if (row.hasAttribute("data-tm-colored")) {
          row.removeAttribute("data-tm-colored");
          row.style.removeProperty("--tm-mail-color");
        }
      }
    }

    function cacheColors(id, key, found) {
      // Une recherche plus ancienne peut se terminer après un changement de mode.
      if (!tasks.some(t => t.id === id && t.colorMails && scopeKey(t) === key)) return;
      colorCache.set(id, { key, ids: new Set(found.map(h => h.messageId)), until: Date.now() + 120000 });
    }

    function refreshColors(win) {
      if (!settings) return;
      colorRows(win);
      if (colorJob) return;
      const now = Date.now();
      const task = tasks.find(t => {
        if (!t.colorMails || Store.scope(t.scope) === "linked" || !t.mails.length) return false;
        const key = scopeKey(t);
        const cached = colorCache.get(t.id);
        if (cached?.key === key && cached.until >= now) return false;
        // La recherche de la vue active fournira aussi les couleurs.
        for (const { conversation } of panes.values()) {
          if (conversation?.taskId === t.id && conversation.key === key &&
              conversation.view.listener && !conversation.view.found) return false;
        }
        return true;
      });
      if (!task) return;
      const job = { stopped: false };
      colorJob = job;
      const key = scopeKey(task);
      findConversations(win, task, currentFolder(win), job).then(found => {
        if (!job.stopped) cacheColors(task.id, key, found);
      }).catch(error => {
        console.error("Tâches et mails : couleurs", error);
        if (!job.stopped) cacheColors(task.id, key, []);
      }).finally(() => {
        if (colorJob === job) colorJob = null;
        if (!job.stopped) for (const pane of panes.keys()) colorRows(pane);
      });
    }

    function conversationView(win, task, current) {
      // about:3pane prépare les colonnes AVANT de créer son nouveau DBViewWrapper.
      // Sans état fourni, restoreDefaultColumns() tente de les enregistrer via
      // gViewWrapper.isSynthetic. Conserver une copie locale, jamais dans le dossier.
      const currentColumns = win.threadPane?.columns;
      const source = currentColumns?.length ? currentColumns : columns?.getDefaultColumns?.(null, true);
      let columnState = source?.length ? Object.fromEntries(Array.from(source, (c, index) => [
        c.id, { visible: !c.hidden || c.id === "locationCol", ordinal: c.ordinal ?? index },
      ])) : null;
      return {
        customColumns: [],
        found: null,
        stopped: false,
        search(listener, whenDone) {
          this.stopped = false;
          this.listener = listener;
          this.whenDone = whenDone;
          listener.onNewSearch();
          (this.found ? Promise.resolve(this.found) : findConversations(win, task, current, this))
            .catch(error => {
              console.error("Tâches et mails : correspondants", error);
              const state = panes.get(win);
              if (state?.conversation?.taskId === task.id && state.conversation.mode === Store.scope(task.scope)) {
                state.error = `Recherche interrompue : ${error.message || error}`;
                render(win);
              }
              return [];
            })
            .then(found => {
              if (this.listener !== listener) {
                return;
              }
              this.found = found;
              cacheColors(task.id, scopeKey(task), found);
              found.forEach(hdr => listener.onSearchHit(hdr, hdr.folder));
              this.finish();
              if (panes.get(win)?.conversation?.taskId === task.id &&
                  panes.get(win)?.conversation?.mode === Store.scope(task.scope)) {
                win.threadPaneHeader?.updateMessageCount?.(win.gDBView?.numMsgsInView ?? found.length);
                colorRows(win);
              }
            });
        },
        finish() {
          const { listener, whenDone } = this;
          this.listener = this.whenDone = null;
          listener?.onSearchDone(0);
          whenDone?.();
        },
        abortSearch() {
          this.stopped = true;
          this.finish();
        },
        getMsgHdrForMessageID(mid) {
          return this.found?.find(hdr => hdr.messageId === mid) || null;
        },
        getPersistedSetting(name) {
          return name === "columns" ? columnState : undefined;
        },
        setPersistedSetting(name, value) {
          if (name === "columns" && value) columnState = value;
        },
      };
    }

    // Les versions de Thunderbird n'exposent pas toutes les mêmes méthodes du panneau.
    // Ne pas dépendre de folderPane._onSelect pour activer la vue synthétique.
    function folderByURI(uri) {
      if (!uri) return null;
      try { return MailServices.folderLookup.getFolderForURL(uri); } catch { return null; }
    }

    const currentFolder = win => panes.get(win)?.conversation?.folder || win.gFolder ||
      win.gViewWrapper?.displayedFolder || win.folderTree?.selectedRow?.folder ||
      folderByURI(win.folderTree?.selectedRow?.uri);

    // TB 162 : gDBView est un getter et close() reçoit un objet d'options.
    // Les versions antérieures utilisent une variable et un argument booléen.
    function modernView(win) {
      const descriptor = Object.getOwnPropertyDescriptor(win, "gDBView");
      return (!!descriptor?.get && !descriptor.set) ||
        Number.parseInt(Services.appinfo?.version || "0", 10) >= 162;
    }

    function closeWithoutLeaving(win, wrapper = win.gViewWrapper) {
      if (!wrapper?.close) return;
      if (modernView(win)) wrapper.close({ leavingFolder: false });
      else wrapper.close(true);
    }

    function setLegacyDBView(win, view) {
      if (!modernView(win)) win.gDBView = view;
    }

    function showConversations(win, mode) {
      const state = panes.get(win);
      const original = tasks.find(t => t.id === state.filter);
      const task = original && { ...original, scope: mode };
      const folder = currentFolder(win) || folderByURI(task?.folder);
      const wrapper = win.gViewWrapper;
      const direct = typeof wrapper?.openSynthetic === "function";
      const nativeRestore = typeof win.restoreState === "function";
      const canReturn = typeof wrapper?.open === "function" ||
        typeof win.folderPane?._onSelect === "function" ||
        typeof win.folderTree?.dispatchEvent === "function" || nativeRestore;
      if (!task || !folder || (!direct && !nativeRestore) || !canReturn) {
        const version = Services.appinfo?.version || "?";
        state.error = `Vue élargie indisponible (TB ${version} : dossier ${folder ? "OK" : "absent"}, vue ${direct ? "OK" : "absente"}, restauration ${canReturn ? "OK" : "absente"}).`;
        render(win);
        return false;
      }
      const previous = state.conversation;
      const view = conversationView(win, task, folder);
      const restoreWithColumns = nativeRestore && !!view.getPersistedSetting("columns");
      if (!restoreWithColumns && !direct) {
        state.error = "Les colonnes ne sont pas encore disponibles. Sélectionnez un dossier de courrier.";
        render(win);
        return false;
      }
      const { byDate } = Ci.nsMsgViewSortType;
      view.defaultSort = [[byDate, wrapper?.primarySortType === byDate
        ? wrapper.primarySortOrder : Ci.nsMsgViewSortOrder.descending]];
      const title = `${mode === "linked" ? "Mails" : mode === "thread" ? "Conversations" : "Mails élargis"} : ${task.title}`;
      const layout = win.paneLayout;
      const saved = previous?.saved || {
        title: win.document.title,
        folderPaneVisible: !layout?.folderPaneSplitter?.isCollapsed,
        messagePaneVisible: !layout?.messagePaneSplitter?.isCollapsed,
      };
      state.conversation = { taskId: task.id, folder, mode, saved, view, key: scopeKey(task) };
      state.transitioning = true;
      state.error = "";
      try {
        if (!previous) win.threadPane?.saveSelection?.();
        win.messagePane?.clearAll?.();
        state.appliedFilter = null;
        closeWithoutLeaving(win, wrapper);
        win.gFolder = null;
        // Garder le wrapper fermé en place jusqu'à son remplacement par
        // restoreState(). Le mettre à null ici casse la préparation des colonnes.
        if (restoreWithColumns) {
          setLegacyDBView(win, null);
          win.restoreState({ ...saved, syntheticView: view, title });
          if (layout?.folderPaneSplitter) layout.folderPaneSplitter.isDisabled = false;
        } else {
          wrapper.openSynthetic(view);
          setLegacyDBView(win, wrapper.dbView);
        }
        if (!win.gDBView || !win.gViewWrapper?.isSynthetic) {
          throw new Error("Thunderbird n'a pas créé la vue de messages.");
        }
        if (win.threadTree) win.threadTree.currentIndex = 0;
        win.document.title = title;
        win.threadPane?.restoreSortIndicator?.();
        const active = win.gViewWrapper;
        win.threadPane?.updateListRole?.(!active?.showThreaded && !active?.showGroupedBySort);
        win.threadPaneHeader?.onFolderSelected?.();
        return true;
      } catch (error) {
        console.error("Tâches et mails : vue élargie", error);
        state.error = `Impossible d'élargir : ${error.message || error}`;
        state.transitioning = false;
        leaveConversations(win);
        return false;
      } finally {
        state.transitioning = false;
        render(win);
      }
    }

    function leaveConversations(win, then, uri) {
      const state = panes.get(win);
      if (!state?.conversation || state.transitioning) return;
      const { folder, saved } = state.conversation;
      const target = uri || folder?.URI;
      const selected = win.folderTree?.selectedRow;
      const targetFolder = target === folder?.URI ? folder :
        (selected?.uri === target ? selected.folder : null) || folderByURI(target);
      const wrapper = win.gViewWrapper;
      state.transitioning = true;
      state.conversation = null;
      state.appliedFilter = null;
      try {
        if (win.paneLayout?.folderPaneSplitter) win.paneLayout.folderPaneSplitter.isDisabled = false;
        closeWithoutLeaving(win, wrapper);
        setLegacyDBView(win, null);
        win.gFolder = null;
        if (target && selected?.uri !== target && typeof win.displayFolder === "function") {
          win.gViewWrapper = null;
          win.displayFolder(target);
        } else if (typeof win.folderPane?._onSelect === "function") {
          win.gViewWrapper = null;
          win.folderPane._onSelect();
        } else if (typeof win.folderTree?.dispatchEvent === "function" && win.Event) {
          // displayFolder() ignore un dossier déjà sélectionné. Réémettre
          // son événement natif provoque la reconstruction de la vue du dossier.
          win.gViewWrapper = null;
          win.folderTree.dispatchEvent(new win.Event("select"));
        } else if (targetFolder && typeof wrapper?.open === "function") {
          // Alternative sans méthode privée : le wrapper conserve ses écouteurs natifs.
          win.gFolder = targetFolder;
          win.gViewWrapper = wrapper;
          win.threadPane?.restoreColumns?.();
          wrapper.open(targetFolder);
          setLegacyDBView(win, wrapper.dbView);
          win.document.title = targetFolder.prettyName || saved?.title || "";
          win.threadPane?.restoreSortIndicator?.();
          win.threadPaneHeader?.onFolderSelected?.();
        } else if (typeof win.restoreState === "function") {
          win.gViewWrapper = null;
          win.restoreState({ ...saved, folderURI: target });
        } else {
          throw new Error("Retour au dossier non pris en charge.");
        }
        if (!win.gViewWrapper && !win.gFolder?.isServer) throw new Error("Thunderbird n'a pas restauré le dossier.");
      } catch (error) {
        console.error("Tâches et mails : retour au dossier", error);
        state.error = `Retour au dossier impossible : ${error.message || error}`;
      } finally {
        state.transitioning = false;
      }
      if (then) then(win);
      else {
        applyFilter(win);
        render(win);
      }
    }

    function applyFilter(win) {
      const wrapper = win.gViewWrapper;
      const state = panes.get(win);
      const id = state.filter;
      if (!wrapper?.search || state.conversation || state.transitioning) return;
      const task = tasks.find(t => t.id === id);
      const key = id ? JSON.stringify([id, task?.mails.map(m => m.mid)]) : "";
      // Ne pas recréer la recherche native pour une couleur, un état, un titre,
      // ou un rafraîchissement qui ne change pas les mails liés.
      if (state.appliedFilter?.wrapper === wrapper && state.appliedFilter.key === key) return;
      if (!id) {
        if (state.appliedFilter?.wrapper === wrapper) wrapper.search.userTerms = null;
        state.appliedFilter = { wrapper, key };
        return;
      }
      const term = wrapper.search.session.createTerm();
      term.attrib = Ci.nsMsgSearchAttrib.Custom;
      const value = term.value;
      value.attrib = term.attrib;
      value.str = id;
      term.value = value;
      term.customId = termId;
      term.op = Ci.nsMsgSearchOp.Is;
      term.booleanAnd = true;
      // Avant l'affectation : la vue peut déclencher un événement de sélection synchrone.
      state.appliedFilter = { wrapper, key };
      try {
        wrapper.search.userTerms = [term];
      } catch (error) {
        state.appliedFilter = null;
        throw error;
      }
    }

    function saveOption(win, task, field, value) {
      // Ne pas laisser un ancien retour du stockage annuler un clic récent.
      // Les deux réglages peuvent être sauvegardés indépendamment.
      const id = task.id;
      const key = id + "/" + field;
      const old = pendingOptions.get(key);
      if (old) old.win.clearTimeout(old.timer);
      const pending = { id, field, value, until: Date.now() + 10000, win };
      pending.timer = win.setTimeout(() => {
        if (pendingOptions.get(key) !== pending) return;
        pendingOptions.delete(key);
        const state = panes.get(win);
        if (state?.filter === id) {
          state.error = "Enregistrement du réglage non confirmé. Réessayez.";
          render(win);
        }
      }, 10000);
      pendingOptions.set(key, pending);
      task[field] = value;
      const record = records.find(t => t.id === id);
      if (record) record[field] = value;
      const active = panes.get(win)?.conversation;
      if (field === "colorMails" && value && active?.taskId === id && active.view.found) {
        cacheColors(id, active.key, active.view.found);
      }
      send({ type: "update", id, [field]: value });
      for (const pane of panes.keys()) {
        render(pane);
        refreshColors(pane);
      }
    }

    function updatePaint(win, id, checked) {
      const task = tasks.find(t => t.id === id);
      if (!task) return;
      const state = panes.get(win);
      if (state?.filter === id) state.error = "";
      saveOption(win, task, "colorMails", checked);
    }

    function setScope(win, id, mode) {
      const state = panes.get(win);
      const task = tasks.find(t => t.id === id);
      if (!state || state.transitioning || !task) return;
      // Sur les autres fiches, mémoriser le choix pour le prochain clic sur ✉.
      // Seul le filtre déjà actif doit remplacer la liste des messages.
      if (state.filter === id && task.mails.length) {
        state.error = "";
        if (mode === "linked" && Store.kind(task) === "task") {
          if (state.conversation) leaveConversations(win);
          else applyFilter(win);
        } else if (!showConversations(win, mode)) {
          render(win);
          return;
        }
      }
      saveOption(win, task, "scope", mode);
    }

    function toggleFilter(win, id) {
      const state = panes.get(win);
      if (!state || state.transitioning || !id) return;
      state.error = "";
      const active = state.filter === id;
      state.filter = active ? "" : id;
      if (active) {
        if (state.conversation) leaveConversations(win);
        else applyFilter(win);
      } else {
        const task = tasks.find(t => t.id === id);
        const mode = Store.scope(task?.scope);
        if (task?.mails.length && (mode !== "linked" || Store.kind(task) !== "task")) {
          if (!showConversations(win, mode)) { if (state.conversation) leaveConversations(win); else applyFilter(win); }
        } else if (state.conversation) {
          leaveConversations(win);
        } else {
          applyFilter(win);
        }
      }
      render(win);
    }

    function droppedMails(dt) {
      const mails = [];
      for (let i = 0; i < dt.mozItemCount; i++) {
        const uri = dt.mozGetDataAt("text/x-moz-message", i);
        if (!uri) {
          continue;
        }
        const hdr = MailServices.messageServiceFromURI(uri).messageURIToMsgHdr(uri);
        const m = extension.messageManager.convert(hdr);
        mails.push({ mid: m.headerMessageId, subject: m.subject || "(sans objet)", author: m.author });
      }
      return mails;
    }

    // Rend un élément capable de recevoir des mails (et, au besoin, des tâches).
    function dropZone(el, onMails, onTask) {
      const accepts = e =>
        e.dataTransfer.types.includes("text/x-moz-message") ||
        (onTask && e.dataTransfer.types.includes(TASK_TYPE));
      el.addEventListener("dragover", e => {
        if (!accepts(e)) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = e.dataTransfer.types.includes(TASK_TYPE) ? "move" : "copy";
        el.classList.add("tm-drop");
      });
      el.addEventListener("dragleave", () => el.classList.remove("tm-drop"));
      el.addEventListener("drop", e => {
        if (!accepts(e)) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        el.classList.remove("tm-drop");
        const id = e.dataTransfer.getData(TASK_TYPE);
        if (id) {
          onTask(id);
        } else {
          onMails(droppedMails(e.dataTransfer));
        }
      });
    }

    function make(doc, tag, props = {}, ...children) {
      const el = doc.createElement(tag);
      for (const [key, value] of Object.entries(props)) {
        if (key.startsWith("on")) {
          el.addEventListener(key.slice(2), value);
        } else {
          el[key] = value;
        }
      }
      el.append(...children);
      return el;
    }

    // Liste déroulante XUL : les <select> HTML ne s'ouvrent pas toujours ici.
    function menu(doc, items, value, onPick, props = {}) {
      const list = doc.createXULElement("menulist");
      const popup = doc.createXULElement("menupopup");
      for (const [itemValue, label] of items) {
        const item = doc.createXULElement("menuitem");
        item.setAttribute("value", itemValue);
        item.setAttribute("label", label);
        popup.append(item);
      }
      list.append(popup);
      list.setAttribute("value", value);
      list.setAttribute("label", items.find(i => String(i[0]) === String(value))?.[1] ?? value);
      list.setAttribute("native", "true");
      for (const [key, v] of Object.entries(props)) {
        list.setAttribute(key, v);
      }
      popup.addEventListener("command", e => onPick(e.target.getAttribute("value")));
      return list;
    }

    // Mêmes actions et mêmes libellés accessibles dans le bandeau et les fiches.
    function mailOptions(win, task = null) {
      const doc = win.document;
      const taskId = () => task ? task.id : panes.get(win)?.filter;
      const check = (name, label, full, onChange) => {
        const input = make(doc, "input", { type: "checkbox", className: name,
          onchange: e => { e.stopPropagation(); onChange(e.target.checked); } });
        input.setAttribute("aria-label", full);
        return make(doc, "label", { className: "tm-check", title: full }, input, label);
      };
      const options = make(doc, "div", {
        className: task ? "tm-card-options" : "tm-wide",
        onclick: e => e.stopPropagation(),
      },
        check("tm-thread", "Élargir aux conversations", "Inclure les réponses des conversations liées", checked => {
          const person = ["person", "both"].includes(Store.scope(tasks.find(t => t.id === taskId())?.scope));
          setScope(win, taskId(), checked ? (person ? "both" : "thread") : (person ? "person" : "linked"));
        }),
        check("tm-person", "Tous les correspondants", "Afficher tous les mails échangés avec les correspondants", checked => {
          const thread = ["thread", "both"].includes(Store.scope(tasks.find(t => t.id === taskId())?.scope));
          setScope(win, taskId(), checked ? (thread ? "both" : "person") : (thread ? "thread" : "linked"));
        }),
        check("tm-paint", "Colorer", "Colorer les mails de la tâche dans la liste",
          checked => updatePaint(win, taskId(), checked)));
      options.setAttribute("role", "group");
      options.setAttribute("aria-label", task ? "Mails de " + task.title : "Options du filtre actif");
      return options;
    }

    function syncOptions(group, task, state) {
      const active = task && state.filter === task.id && (task.mails.length || state.conversation);
      const scope = active ? state.conversation?.mode || "linked" : Store.scope(task?.scope);
      group.querySelector(".tm-thread").checked = scope === "thread" || scope === "both";
      group.querySelector(".tm-person").checked = scope === "person" || scope === "both";
      group.querySelector(".tm-paint").checked = task?.colorMails === true;
    }

    const eventTypes = [["meeting","Réunion"],["shoot","Tournage"],["location","Repérage"],["edit","Postproduction"],["delivery","Livraison"],["other","Autre"]];
    const eventIcons = {meeting:"♟",shoot:"▣",location:"⌖",edit:"▤",delivery:"✓",other:"◷"};
    const eventColors = {meeting:"#438fe2",shoot:"#d97706",location:"#16a085",edit:"#9258d7",delivery:"#22a06b",other:"#64748b"};
    const projectLabel = p => `${records.find(r=>r.id===p.parentId)?.title || "Client"} · ${p.title}`;
    function askName(win, title) {
      const answer = {value:""};
      return Services.prompt.prompt(win,"Tâches & Mails",title,answer,null,{value:false}) ? answer.value.trim() : "";
    }
    function addEntry(win, kind, parentId="") {
      const title=askName(win,kind==="client"?"Nom du client":kind==="project"?"Nom du projet":"Titre de l’événement");
      if(title) send({type:"workspaceAdd",kind,parentId,title,start:kind==="event"?today():"",end:kind==="event"?today():""});
    }
    function updateEntry(id, change) { send({type:"update",id,...change}); }
    function deleteEntry(win,t) {
      const workspace = records.filter(r=>Store.kind(r)!=="task");
      const ids=Store.workspaceSubtree(workspace,t.id);
      if(!ids.size) return;
      const children=workspace.filter(r=>ids.has(r.id)&&r.id!==t.id);
      const projects=children.filter(r=>r.kind==="project").length;
      const events=children.filter(r=>r.kind==="event").length;
      const kept=records.filter(r=>Store.kind(r)==="task"&&ids.has(r.parentId)).length;
      const label={client:"le client",project:"le projet",event:"l’événement"}[t.kind];
      const detail=[projects?`${projects} projet(s) associé(s)`:"",events?`${events} événement(s) du module`:""].filter(Boolean).join(" et ");
      const msg=`Supprimer ${label} « ${t.title} »${detail?" et "+detail:""} ?\n\nLes associations de mails et les notes des fiches supprimées seront perdues.${kept?`\n${kept} tâche(s) seront conservées en tant que tâches indépendantes.`:""}\nAucun mail ni événement de l’agenda Thunderbird ou Google ne sera supprimé.`;
      if(Services.prompt.confirm(win,"Tâches & Mails",msg))send({type:"workspaceDelete",id:t.id});
    }
    function calendarApi() {
      return ChromeUtils.importESModule("resource:///modules/calendar/calUtils.sys.mjs").cal;
    }
    function calendarList() {
      try { return calendarApi().manager.getCalendars().filter(c=>!c.readOnly&&!c.getProperty("disabled")&&c.getProperty("capabilities.events.supported")!==false); }
      catch(error) { console.error("Tâches & Mails : agenda",error); return []; }
    }
    function dateValue(cal, value, allDay, end=false) {
      if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(value)) throw new Error("Date ou heure manquante.");
      const [date, time="00:00"]=value.split("T");
      const [y,m,d]=date.split("-").map(Number), [h,min]=time.split(":").map(Number);
      if (!allDay&&!value.includes("T")) throw new Error("Indiquez les heures de début et de fin.");
      const dt=cal.createDateTime();
      dt.resetTo(y,m-1,d,h,min,0,cal.dtz.defaultTimezone);
      dt.isDate=allDay;
      if(allDay&&end) dt.day+=1; // fin exclusive de VEVENT
      return dt;
    }
    const calendarJobs=new Set();
    const missingCalendarEvents=new Map();
    const calendarIdentity=t=>({calendarId:t.calendarId||"",eventId:t.eventId||"",calendarRevision:t.calendarRevision||0});
    const identityKey=t=>JSON.stringify(calendarIdentity(t));
    const sameCalendar=(a,b)=>a&&b&&identityKey(a)===identityKey(b);
    const isCalendarMissing=t=>missingCalendarEvents.get(t.id)===identityKey(t);
    const setCalendarMissing=(t,missing)=>{
      const current=records.find(r=>r.id===t.id);
      if(current&&!sameCalendar(current,t))return;
      const before=isCalendarMissing(t);
      if(missing)missingCalendarEvents.set(t.id,identityKey(t));
      else missingCalendarEvents.delete(t.id);
      if(before!==missing)for(const win of panes.keys())render(win);
    };
    function updateCalendar(t,change) {updateEntry(t.id,{expectedCalendar:calendarIdentity(t),...change});}
    function unlinkCalendar(win,t) {
      if(calendarJobs.has(t.id))return;
      if(!Services.prompt.confirm(win,"Agenda","Délier cet événement du calendrier ?\nLa fiche et ses mails sont conservés. Si l’événement existe encore dans le calendrier, il n’est pas supprimé."))return;
      updateCalendar(t,{eventId:"",calendarRevision:(t.calendarRevision||0)+1});
      setCalendarMissing(t,false);
    }
    async function publishEvent(win,t,calendarId,recreate=false) {
      if(calendarJobs.has(t.id)) return;
      calendarJobs.add(t.id);
      try {
        const cal=calendarApi(), calendar=calendarList().find(c=>c.id===calendarId);
        if(!calendar) throw new Error("Aucun agenda modifiable sélectionné.");
        if(recreate) {
          if(!t.eventId||t.calendarId!==calendarId)throw new Error("Le lien a changé. Actualisez la fiche.");
          if(Services.io?.offline||calendar.getProperty("disabled"))throw new Error("Agenda indisponible : réessayez après synchronisation.");
          const old=await calendar.getItem(t.eventId);
          if(old){setCalendarMissing(t,false);throw new Error("L’événement existe encore dans l’agenda : aucun doublon créé.");}
          if(!Services.prompt.confirm(win,"Agenda","L’événement est introuvable. Le recréer dans l’agenda avec les informations de cette fiche ?"))return;
        } else if(t.eventId) throw new Error("Cet événement est déjà lié à un agenda.");
        const start=dateValue(cal,t.start,t.allDay), end=dateValue(cal,t.end,t.allDay,true);
        if(start.compare(end)>=0) throw new Error("La fin doit être après le début.");
        const revision=(t.calendarRevision||0)+(recreate?1:0);
        const uid=`${t.id}${revision?`-r${revision}`:""}@taches-mails`;
        let saved=await calendar.getItem(uid);
        if(!saved) {
          const item=typeof cal.createEvent==="function" ? cal.createEvent() : new (ChromeUtils.importESModule("resource:///modules/CalEvent.sys.mjs").CalEvent)(); item.id=uid; item.calendar=calendar; item.title=t.title;
          item.startDate=start; item.endDate=end;
          item.setProperty("DESCRIPTION",t.desc||""); item.setProperty("LOCATION",t.location||"");
          item.setProperty("STATUS",t.eventStatus==="option"?"TENTATIVE":"CONFIRMED");
          saved=await calendar.addItem(item);
        }
        updateCalendar(t,{calendarId:calendar.id,eventId:saved?.id||uid,calendarRevision:revision});
        setCalendarMissing(t,false);
      } catch(error) { Services.prompt.alert(win,"Agenda",String(error.message||error)); }
      finally { calendarJobs.delete(t.id); }
    }
    async function readEvent(win,t,edit=false) {
      try {
        const cal=calendarApi(), calendar=cal.manager.getCalendarById(t.calendarId);
        if(!calendar||calendar.getProperty("disabled")||Services.io?.offline)throw new Error("Agenda indisponible. Le lien est conservé.");
        const item=await calendar.getItem(t.eventId);
        setCalendarMissing(t,!item);
        if(!item) return; // il est possible de recréer ou délier depuis la fiche
        if(edit) {
          const main=Services.wm.getMostRecentWindow("mail:3pane");
          if(typeof main?.modifyEventWithDialog!=="function") throw new Error("Éditeur indisponible : ouvrez l’événement dans l’agenda Thunderbird.");
          main.modifyEventWithDialog(item,true); return;
        }
        const patch=eventSnapshot(cal,item,t);
        if(Object.keys(patch).some(k=>patch[k]!==t[k]))updateCalendar(t,patch);
      } catch(error) { Services.prompt.alert(win,"Agenda",String(error.message||error)); }
    }
    function eventSnapshot(cal,item,t) {
      const iso=(dt,exclusive=false)=>{
        const d=dt.isDate?dt.clone():dt.getInTimezone(cal.dtz.defaultTimezone); if(d.isDate&&exclusive)d.day-=1;
        const pad=n=>String(n).padStart(2,"0");
        return `${d.year}-${pad(d.month+1)}-${pad(d.day)}${d.isDate?"":`T${pad(d.hour)}:${pad(d.minute)}`}`;
      };
      const status=item.getProperty("STATUS");
      return {title:item.title,desc:item.getProperty("DESCRIPTION")||"",location:item.getProperty("LOCATION")||"",start:iso(item.startDate),end:iso(item.endDate,true),allDay:item.startDate.isDate,eventStatus:status==="CANCELLED"?"cancelled":t.eventStatus==="done"?"done":status==="TENTATIVE"?"option":"confirmed"};
    }
    let lastCalendarSync=0, syncingCalendars=false;
    async function syncCalendarLinks() {
      if(syncingCalendars||Date.now()-lastCalendarSync<60000||!records.some(t=>t.kind==="event"&&t.eventId))return;
      syncingCalendars=true;lastCalendarSync=Date.now();
      try {
        const cal=calendarApi();
        for(const t of records.filter(r=>r.kind==="event"&&r.eventId)) {
          try {
            const calendar=cal.manager.getCalendarById(t.calendarId);
            if(!calendar||calendar.getProperty("disabled")||Services.io?.offline)continue;
            const item=await calendar.getItem(t.eventId);
            setCalendarMissing(t,!item);
            if(!item)continue; // seul un choix explicite retire ou recrée le lien
            const patch=eventSnapshot(cal,item,t);
            if(Object.keys(patch).some(k=>patch[k]!==t[k]))updateCalendar(t,patch);
          } catch(error) { console.warn("Tâches & Mails : actualisation agenda",error); }
        }
      } catch(error) { console.warn("Tâches & Mails : agenda indisponible",error); }
      finally { syncingCalendars=false; }
    }
    async function linkExistingEvent(win,t,calendarId) {
      try {
        const cal=calendarApi(),calendar=calendarList().find(c=>c.id===calendarId);
        if(!calendar)throw new Error("Choisissez un agenda.");
        const date=t.start?.slice(0,10)||today();
        const from=dateValue(cal,date,true),to=from.clone(); to.day+=31;
        const items=(await calendar.getItemsAsArray(Ci.calICalendar.ITEM_FILTER_TYPE_EVENT,100,from,to))
          .filter(i=>i.startDate&&i.endDate&&!i.recurrenceInfo&&!records.some(r=>r.eventId===i.id&&r.calendarId===calendarId));
        if(!items.length)throw new Error("Aucun événement non lié sur les 31 jours à partir de la date de début.");
        const chosen={value:0};
        const labels=items.map(i=>`${i.startDate.icalString.slice(0,8)} · ${i.title}`);
        if(Services.prompt.select(win,"Associer un événement","Événement existant",labels,chosen)) {
          const item=items[chosen.value];
          updateCalendar(t,{calendarId,eventId:item.id,...eventSnapshot(cal,item,t)});
          setCalendarMissing(t,false);
        }
      } catch(error) { Services.prompt.alert(win,"Agenda",String(error.message||error)); }
    }
    function renderWorkspace(win,list) {
      const doc=win.document,state=panes.get(win),scroll=list.scrollTop;
      // Pendant une saisie, ne pas détruire le formulaire à cause d'un autre événement de stockage.
      if(doc.activeElement?.closest?.(".tm-workspace") && ["text","textarea"].includes(doc.activeElement.type)) return;
      const el=(tag,props,...children)=>make(doc,tag,props,...children);
      const btn=(text,action,title="",cls="")=>el("button",{className:`tm-btn ${cls}`,textContent:text,title,onclick:e=>{e.stopPropagation();action(e);}});
      const div=(cls,...children)=>el("div",{className:cls},...children);
      const text=(value,cls="")=>el("span",{className:cls,textContent:value});
      const update=(t,change)=>updateEntry(t.id,change);
      const record=id=>records.find(x=>x.id===id);
      const children=(id,kind)=>records.filter(t=>t.parentId===id&&Store.kind(t)===kind);
      const input=(t,key,type="text",disabled=false)=>el("input",{type,value:t[key]||"",disabled,onchange:e=>update(t,{[key]:e.target.value})});
      const field=(label,control)=>div("tm-vfield",text(label,"tm-muted"),control);
      const filter=t=>btn(`✉ ${tasks.find(r=>r.id===t.id)?.mails.length||0}`,()=>toggleFilter(win,t.id),"Filtrer les mails",`tm-filter${state.filter===t.id?" on":""}`);
      const card=(t,...body)=>{const box=div("tm-work-card",...body);box.style.setProperty("--tm-task-color",Store.color(t.color));box.classList.toggle("tm-active",state.filter===t.id);dropZone(box,mails=>send({type:"link",id:t.id,mails}), t.kind==="project"?id=>{if(Store.kind(record(id)||{})==="task"&&record(id))updateEntry(id,{parentId:t.id});}:null);return box;};
      const color=t=>{ const x=input(t,"color","color"); x.title="Couleur du bloc";return x; };
      const mailDetails=t=>{
        const aggregate=tasks.find(r=>r.id===t.id)||t;
        const options=mailOptions(win,aggregate);syncOptions(options,aggregate,state);
        if(t.kind!=="event") options.append(el("label",{className:"tm-check"},el("input",{type:"checkbox",checked:t.includeChildren!==false,onchange:e=>update(t,{includeChildren:e.target.checked})}),"Inclure les mails des éléments enfants"));
        const mails=div("tm-work-mails",options);
        for(const m of t.mails) mails.append(div("tm-mail",btn(m.subject,()=>send({type:"open",mid:m.mid}),m.author,"tm-title"),btn("✕",()=>send({type:"unlink",id:t.id,mid:m.mid}),"Délier ce mail")));
        mails.append(btn("+ Associer la sélection",()=>{const hdrs=win.gDBView?.getSelectedMsgHdrs?.()||[];if(hdrs.length)send({type:"link",id:t.id,mails:Array.from(hdrs,h=>({mid:h.messageId,subject:h.mime2DecodedSubject||h.subject||"(sans objet)",author:h.mime2DecodedAuthor||h.author}))});},"Associer les mails sélectionnés sans les déplacer"));
        return mails;
      };
      const notes=t=>el("textarea",{value:t.desc||"",rows:2,placeholder:"Dernières informations / notes de suivi",onchange:e=>update(t,{desc:e.target.value})});
      const rowTask=t=>{
        const closed=Store.isClosed(t,settings), closedState=settings.states.find(x=>x.closed)?.id;
        const row=div("tm-task-row",btn(closed?"✓":"○",()=>update(t,{state:closed?settings.defaultState:closedState||t.state}),closed?"Rouvrir":"Terminer"),btn(t.title,()=>{state.tab="tasks";setPref("view","all");setPref("state","all");search=t.title;doc.querySelector("#tm-panel .tm-search").value=search;update(t,{open:true});render(win);},"Ouvrir la tâche","tm-title"),filter(t));
        row.classList.toggle("done",closed);row.draggable=true;row.addEventListener("dragstart",e=>{e.dataTransfer.setData(TASK_TYPE,t.id);e.dataTransfer.effectAllowed="move";});
        dropZone(row,mails=>send({type:"link",id:t.id,mails}));return row;
      };
      const eventCard=t=>{
        const project=record(t.parentId), icon=text(eventIcons[t.eventType]||"◷","tm-event-icon");icon.style.color=eventColors[t.eventType]||"#64748b";
        const day=t.start?.slice(0,10), date=day?day.slice(8,10)+"/"+day.slice(5,7):"–";
        const status={option:"Option",confirmed:"Confirmé",done:"Réalisé",cancelled:"Annulé"}[t.eventStatus]||"Option";
        const summary=div("tm-event-line",text(date,"tm-event-date"),icon,div("tm-event-main",btn(t.title,()=>update(t,{open:!t.open}),"Ouvrir l’événement","tm-title"),text(`${eventTypes.find(x=>x[0]===t.eventType)?.[1]||"Événement"} · ${status}${state.tab==="planning"&&project?" · "+project.title:""}`,"tm-muted"),text(t.allDay?(t.end&&t.end!==t.start?`Jusqu’au ${t.end.slice(0,10)}`:"Journée entière"):`${t.start?.slice(11)||"?"} – ${t.end?.slice(11)||"?"}`,"tm-muted")),filter(t));
        const box=card(t,summary);if(!t.open)return box;
        const linked=!!t.eventId;
        const dateInput=key=>el("input",{type:t.allDay?"date":"datetime-local",value:t[key]||"",disabled:linked,onchange:e=>update(t,{[key]:e.target.value})});
        box.append(field("Type",menu(doc,eventTypes,t.eventType,v=>update(t,{eventType:v}))),field("État",menu(doc,linked?[["option","Option"],["confirmed","Confirmé"],["done","Réalisé"]]:[["option","Option"],["confirmed","Confirmé"],["done","Réalisé"]],t.eventStatus,v=>update(t,{eventStatus:v}))),
          field("Titre",input(t,"title","text",linked)),field("Lieu",input(t,"location","text",linked)),
          el("label",{className:"tm-check"},el("input",{type:"checkbox",checked:t.allDay,disabled:linked,onchange:e=>{const allDay=e.target.checked;update(t,{allDay,start:allDay?t.start.slice(0,10):t.start.slice(0,10)+"T09:00",end:allDay?t.end.slice(0,10):t.end.slice(0,10)+"T10:00"});}}),"Journée entière"),
          field("Début",dateInput("start")),field("Fin",dateInput("end")),el("textarea",{rows:2,value:t.desc||"",disabled:linked,placeholder:"Notes",onchange:e=>update(t,{desc:e.target.value})}),mailDetails(t));
        if(linked) {
          const missing=isCalendarMissing(t);
          if(missing)box.append(text("Événement introuvable dans l’agenda. La fiche est conservée.","tm-calendar-missing"),btn("Réajouter à l’agenda",()=>publishEvent(win,t,t.calendarId,true),"Recréer après vérification de l’ancien lien","tm-primary"));
          box.append(div("tm-row tm-wrap",...(missing?[]:[btn("Ouvrir dans l’agenda",()=>readEvent(win,t,true))]),btn("↻ Actualiser",()=>readEvent(win,t)),btn("Délier de l’agenda",()=>unlinkCalendar(win,t),"Conserver la fiche sans liaison au calendrier")));
        }
        else {const cals=calendarList();const selected=cals.find(c=>c.id===t.calendarId)?.id||cals[0]?.id||"";
          if(cals.length) box.append(field("Agenda",menu(doc,cals.map(c=>[c.id,c.name]),selected,v=>update(t,{calendarId:v}))),btn("Ajouter à l’agenda",()=>publishEvent(win,records.find(r=>r.id===t.id)||t,selected),"Créer un événement dans l’agenda choisi","tm-primary"),btn("Associer un événement existant",()=>linkExistingEvent(win,t,selected),"Chercher les événements du mois à partir de la date de début"));
          else box.append(text("Aucun agenda modifiable. Configurez un agenda dans Thunderbird, puis revenez ici.","tm-muted"));}
        box.append(btn("Supprimer l’événement",()=>deleteEntry(win,t),"Supprimer uniquement la fiche du module","tm-delete"));
        return box;
      };
      const projectCard=t=>{
        const tt=children(t.id,"task"),ee=children(t.id,"event");
        const head=div("tm-row",btn(t.open?"▾":"▸",()=>update(t,{open:!t.open})),btn(t.title,()=>update(t,{open:!t.open}),"Déplier le projet","tm-title"),text(t.archived?"Archivé":"En cours","tm-status"),filter(t));
        const box=card(t,head,div("tm-counts",text(`${tt.filter(x=>Store.isClosed(x,settings)).length}/${tt.length} tâches`),text(`${ee.length} événements`)));
        if(!t.open)return box;
        box.append(div("tm-row",text(projectLabel(t).split(" · ")[0],"tm-muted tm-title"),btn("⚙",()=>{state.editId=state.editId===t.id?"":t.id;render(win);},"Modifier le projet")),...(state.editId===t.id?[field("Titre",input(t,"title")),field("Couleur",color(t)),notes(t)]:t.desc?[text(t.desc,"tm-muted")]:[]),mailDetails(t),div("tm-section",text("Tâches"),btn("+ Tâche",()=>{const title=askName(win,"Titre de la tâche");if(title)send({type:"add",title,parentId:t.id,folder:currentFolder(win)?.URI||""});})),...tt.map(rowTask),div("tm-section",text("Planning du projet"),btn("+ Événement",()=>addEntry(win,"event",t.id))),...ee.sort((a,b)=>a.start.localeCompare(b.start)).map(eventCard),btn("Filtrer les mails du projet",()=>toggleFilter(win,t.id),"","tm-primary"),div("tm-row tm-wrap",btn(t.archived?"Réactiver le projet":"Archiver le projet",()=>update(t,{archived:!t.archived})),btn("Supprimer le projet",()=>deleteEntry(win,t),"Les tâches restent indépendantes","tm-delete")));
        return box;
      };
      const q=search.trim().toLowerCase();const matches=t=>!q||`${t.title} ${t.desc} ${t.mails.map(m=>m.subject).join(" ")}`.toLowerCase().includes(q);
      const body=div("tm-workspace");list.replaceChildren(body);
      if(state.tab==="planning") {
        const events=records.filter(t=>t.kind==="event"&&matches(t)).sort((a,b)=>a.start.localeCompare(b.start));
        body.append(div("tm-section",text("Planning des projets"),btn("+ Événement",()=>{const projects=records.filter(r=>r.kind==="project"&&!r.archived);if(!projects.length){Services.prompt.alert(win,"Tâches & Mails","Créez d’abord un projet.");return;}const selected={value:0};if(Services.prompt.select(win,"Nouvel événement","Projet",projects.map(projectLabel),selected))addEntry(win,"event",projects[selected.value].id);})));
        if(!events.length)body.append(text("Aucun événement. Ajoutez-en depuis un projet.","tm-empty"));else body.append(...events.map(eventCard));
      } else {
        body.append(div("tm-section",text("Clients et projets"),btn("+ Client",()=>addEntry(win,"client")),btn(state.archived?"Actifs":"Archives",()=>{state.archived=!state.archived;render(win);})));
        const clients=records.filter(t=>t.kind==="client");
        if(!clients.length)body.append(text("Créez un client pour organiser vos projets et leurs mails.","tm-empty"));
        for(const c of clients){const all=children(c.id,"project"),pp=all.filter(p=>!!p.archived===!!state.archived&&(matches(c)||matches(p)||records.some(t=>t.parentId===p.id&&matches(t))));if(q&&!matches(c)&&!pp.length)continue;
          const client=card(c,div("tm-row",btn(c.open?"▾":"▸",()=>update(c,{open:!c.open})),btn(c.title,()=>update(c,{open:!c.open}),"Déplier le client","tm-title"),filter(c),btn("+ Projet",()=>addEntry(win,"project",c.id))));
          if(c.open||q){client.append(div("tm-row",btn("⚙ Client",()=>{state.editId=state.editId===c.id?"":c.id;render(win);}),btn("Mails et filtres",()=>{state.mailId=state.mailId===c.id?"":c.id;render(win);})),...(state.editId===c.id?[field("Client",input(c,"title")),field("Couleur",color(c)),notes(c),btn("Supprimer le client",()=>deleteEntry(win,c),"Supprimer le client et ses projets du module","tm-delete")]:[]),...(state.mailId===c.id?[mailDetails(c)]:[]),...pp.map(projectCard));}
          body.append(client);
        }
      }
      list.scrollTop=scroll;
    }

    function render(win) {
      const doc = win.document;
      const list = doc.querySelector("#tm-panel .tm-list");
      if (!list || !settings) {
        return;
      }
      // Redessiner pendant un clic ferait disparaître le bouton visé, et le clic serait perdu.
      const state = panes.get(win);
      if (state.pressed) {
        state.pending = true;
        return;
      }
      const view = pref("view", "all");
      const stateFilter = pref("state", "open");
      const folder = currentFolder(win)?.URI || "";
      const mids = view === "sel" ? (win.gDBView?.getSelectedMsgHdrs() || []).map(h => h.messageId) : [];
      const stateItems = settings.states.map(x => [x.id, x.name]);
      const numbers = [];
      for (let p = settings.prioMin; p <= settings.prioMax; p++) {
        numbers.push([String(p), String(p)]);
      }

      doc.querySelector("#tm-panel .tm-views").replaceChildren(
        menu(doc, [["all", "Tous les dossiers"], ["folder", "Ce dossier"], ["sub", "Dossier et sous-dossiers"],
          ["sel", "Mail sélectionné"], ["hot", "Urgentes"]], view,
          v => { setPref("view", v); [...panes.keys()].forEach(render); }),
        menu(doc, [["open", "En cours"], ["all", "Tous états"], ...stateItems], stateFilter,
          v => { setPref("state", v); [...panes.keys()].forEach(render); }));

      const banner = doc.querySelector("#tm-panel .tm-banner");
      const filtered = tasks.find(t => t.id === state.filter);
      banner.hidden = !filtered;
      banner.textContent = filtered
        ? `${state.conversation ? "Correspondants" : "Mails"} de « ${filtered.title} » — tout afficher ✕` : "";
      const wide = doc.querySelector("#tm-panel .tm-wide");
      wide.hidden = !filtered?.mails.length && !state.conversation;
      syncOptions(wide, filtered, state);
      const error = wide.querySelector(".tm-scope-error");
      error.textContent = state.error || "";
      error.hidden = !state.error;
      if (filtered) wide.style.setProperty("--tm-task-color", Store.color(filtered.color));

      const warning = doc.querySelector("#tm-panel .tm-warning");
      warning.hidden = !settings.backupError;
      warning.title = settings.backupError || "";

      const tab = state.tab || "tasks";
      doc.querySelectorAll("#tm-panel .tm-tab").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.tab === tab)));
      doc.querySelector("#tm-panel .tm-head").hidden = tab !== "tasks";
      doc.querySelector("#tm-panel .tm-views").hidden = tab !== "tasks";
      doc.querySelector("#tm-panel .tm-search").placeholder = tab === "tasks" ? "Filtrer les tâches…" : "Rechercher un client, un projet…";
      if (tab !== "tasks") { renderWorkspace(win, list); return; }
      const visible = Store.sort(
        Store.filter(records.filter(t => Store.kind(t) === "task"), settings, { view, state: stateFilter, folder, mids, text: search, today: today() }), settings);
      const focused = doc.activeElement;
      const focusedTask = focused?.closest?.(".tm-card-options")?.closest(".tm-task")?.dataset.taskId;
      const scroll = list.scrollTop;
      let refocus;
      list.replaceChildren();
      if (!visible.length) {
        list.append(make(doc, "div", { className: "tm-empty",
          textContent: "Aucune tâche ici. Glissez un mail pour en créer une." }));
      }
      const soon = new Date(Date.parse(today()) + 7 * 864e5).toISOString().slice(0, 10);
      const fr = d => d.split("-").reverse().join("/");
      for (const t of visible) {
        const update = change => send({ type: "update", id: t.id, ...change });
        const closed = Store.isClosed(t, settings);
        const badge = make(doc, "span", { className: "tm-badge", title: "Priorité", textContent: String(t.priority) });
        const sub = view !== "all" && folder && t.folder.startsWith(`${folder}/`);
        const due = t.due && !closed ? (t.due < today() ? " late" : t.due <= soon ? " soon" : "") : "";
        const options = mailOptions(win, t);
        syncOptions(options, t, state);
        if (focusedTask === t.id) {
          refocus = [...options.querySelectorAll("input")].find(input => input.className === focused.className);
        }
        const row = make(doc, "div", { className: "tm-row tm-line", draggable: true,
          title: [t.title, `Priorité ${t.priority}`, t.due && `Échéance ${fr(t.due)}`, Store.folderName(t.folder)]
            .filter(Boolean).join("\n"),
          onclick: () => update({ open: !t.open }) },
          make(doc, "button", { className: `tm-btn tm-filter${state.filter === t.id ? " on" : ""}`,
            textContent: t.mails.length ? `✉${t.mails.length}` : "–",
            title: Store.scope(t.scope) === "person"
              ? "Afficher tous les mails des correspondants de cette tâche" : "N'afficher que les mails de cette tâche",
            onclick: e => {
              e.stopPropagation();
              toggleFilter(win, t.id);
            } }),
          badge,
          make(doc, "span", { className: "tm-state",
            textContent: settings.states.find(x => x.id === t.state)?.name || "" }),
          make(doc, "span", { className: "tm-title", textContent: `${sub ? "└ " : ""}${t.title}` }),
          // Date courte pour laisser la place au titre ; l'année complète est dans l'info-bulle.
          make(doc, "span", { className: `tm-date${due}`, textContent: t.due ? fr(t.due).slice(0, 5) : "" }));
        row.addEventListener("dragstart", e => {
          e.dataTransfer.setData(TASK_TYPE, t.id);
          e.dataTransfer.effectAllowed = "move";
        });
        const box = make(doc, "div", { className: `tm-task${closed ? " done" : ""}${t.open ? " open" : ""}` }, row);
        box.dataset.taskId = t.id;
        box.style.setProperty("--tm-task-color", Store.color(t.color));
        box.classList.toggle("tm-active", state.filter === t.id);
        if (t.open) {
          const field = (label, control) =>
            make(doc, "div", { className: "tm-row tm-field" }, make(doc, "span", { textContent: label }), control);
          box.append(
            field("Mails", options),
            field("Couleur", make(doc, "div", { className: "tm-palette" },
              ...[
                ["#64748b", "Gris ardoise"], ["#94a3b8", "Gris clair"], ["#475569", "Gris foncé"],
                ["#3b82f6", "Bleu"], ["#1d4ed8", "Bleu royal"], ["#0ea5e9", "Bleu ciel"],
                ["#93c5fd", "Bleu pastel"], ["#14b8a6", "Turquoise"], ["#0f766e", "Sarcelle"],
                ["#22c55e", "Vert"], ["#15803d", "Vert forêt"], ["#84cc16", "Vert citron"],
                ["#86efac", "Vert pastel"], ["#eab308", "Jaune"], ["#fde68a", "Jaune pastel"],
                ["#d97706", "Ambre"], ["#f97316", "Orange"], ["#ef4444", "Rouge"],
                ["#b91c1c", "Rouge foncé"], ["#fb7185", "Corail"], ["#ec4899", "Rose"],
                ["#f9a8d4", "Rose pastel"], ["#a855f7", "Violet"], ["#7c3aed", "Indigo"],
              ].map(([color, name]) => {
                const b = make(doc, "button", { className: "tm-swatch", title: name,
                  textContent: Store.color(t.color) === color ? "✓" : "", onclick: () => update({ color }) });
                b.style.backgroundColor = color;
                const rgb = color.slice(1).match(/../g).map(x => parseInt(x, 16));
                const light = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2] > 170;
                b.style.color = light ? "#17202a" : "#ffffff";
                b.setAttribute("aria-label", `Couleur ${name}`);
                b.setAttribute("aria-pressed", String(Store.color(t.color) === color));
                return b;
              }))),
            field("Projet", menu(doc, [["", "Indépendante"], ...records.filter(r => r.kind === "project").map(r => [r.id, projectLabel(r)])], t.parentId || "", v => update({ parentId: v }))),
            field("Titre", make(doc, "input", { type: "text", value: t.title, className: "tm-name",
              onchange: e => e.target.value.trim() && update({ title: e.target.value.trim() }) })),
            make(doc, "textarea", { value: t.desc, rows: 3, placeholder: "Descriptif",
              className: "tm-desc", onchange: e => update({ desc: e.target.value }) }),
            field("État", menu(doc, stateItems, t.state, v => update({ state: v }))),
            field("Priorité", menu(doc, numbers, String(t.priority), v => update({ priority: Number(v) }))),
            field("Création", make(doc, "span", { textContent: t.created ? fr(t.created) : "–" })),
            field("Échéance", make(doc, "input", { type: "date", value: t.due,
              onchange: e => update({ due: e.target.value }) })),
            field("Réalisation", make(doc, "input", { type: "date", value: t.completed || "",
              onchange: e => update({ completed: e.target.value }) })),
            make(doc, "div", { className: "tm-row tm-folder" },
              make(doc, "span", { className: "tm-title", textContent: `📁 ${Store.folderName(t.folder)}` }),
              make(doc, "button", { className: "tm-btn", textContent: "ranger ici",
                title: "Rattacher la tâche au dossier affiché", hidden: !folder || folder === t.folder,
                onclick: () => update({ folder }) })));
          for (const m of t.mails) {
            box.append(make(doc, "div", { className: `tm-mail${t.colorMails === true ? " tm-mail-painted" : ""}`, title: `${m.author}\n${m.subject}`,
              onclick: () => send({ type: "open", mid: m.mid }) },
              make(doc, "span", { textContent: m.subject }),
              make(doc, "button", { className: "tm-btn", textContent: "✕", title: "Délier ce mail",
                onclick: e => {
                  e.stopPropagation();
                  send({ type: "unlink", id: t.id, mid: m.mid });
                } })));
          }
          box.append(make(doc, "button", { className: "tm-btn tm-transfer", textContent: "✉ Transférer à un collègue",
            title: "Brouillon avec l'événement d'agenda et les mails liés",
            onclick: () => send({ type: "transfer", id: t.id }) }));
          box.append(make(doc, "button", { className: "tm-btn tm-delete", textContent: "Supprimer la tâche",
            onclick: () => {
              if (Services.prompt.confirm(win, "Tâches et mails", `Supprimer la tâche « ${t.title} » ?`)) {
                send({ type: "delete", id: t.id });
              }
            } }));
        }
        dropZone(box, mails => send({ type: "link", id: t.id, mails }),
          id => send({ type: "move", id, before: t.id }));
        list.append(box);
      }
      if (focusedTask) {
        list.scrollTop = scroll;
        refocus?.focus({ preventScroll: true });
      }
    }

    function removePanel(doc) {
      for (const id of ["tm-pane", "tm-panel", "tm-split", "tm-style"]) {
        doc.getElementById(id)?.remove();
      }
    }

    function inject(win) {
      const doc = win.document;
      const folderPane = doc.getElementById("folderPane");
      if (!folderPane || panes.has(win)) {
        return;
      }
      removePanel(doc); // reste éventuel d'une version précédente
      // Les écouteurs posés sur la fenêtre doivent disparaître avec le module : sinon, après une
      // mise à jour sans redémarrage, l'ancienne version redessine le panneau de la nouvelle.
      const listeners = new win.AbortController();
      const { signal } = listeners;
      const state = { filter: "", conversation: null, transitioning: false, appliedFilter: null, error: "", pressed: 0, pending: false, listeners };
      // La politique de sécurité de cette page autorise les styles en ligne.
      (doc.head || doc.documentElement).append(make(doc, "style", { id: "tm-style", textContent: CSS }));
      const pane = make(doc, "div", { id: "tm-panel" });
      pane.style.height = `${Services.prefs.getIntPref("extensions.tachesmails.panelHeight", 340)}px`;

      const split = make(doc, "div", { id: "tm-split", title: "Glisser pour redimensionner" });
      split.addEventListener("pointerdown", start => {
        const height = pane.getBoundingClientRect().height;
        split.setPointerCapture(start.pointerId);
        const move = e => {
          const max = folderPane.getBoundingClientRect().height - 100;
          pane.style.height = `${Math.max(80, Math.min(max, height + start.clientY - e.clientY))}px`;
        };
        split.addEventListener("pointermove", move);
        split.addEventListener("pointerup", () => {
          split.removeEventListener("pointermove", move);
          Services.prefs.setIntPref("extensions.tachesmails.panelHeight",
            Math.round(pane.getBoundingClientRect().height));
        }, { once: true });
      });

      const add = extra => send({ type: "add", folder: currentFolder(win)?.URI || "", ...extra });
      const input = make(doc, "input", { type: "text", placeholder: "Nouvelle tâche + Entrée" });
      input.addEventListener("keydown", e => {
        if (e.key === "Enter" && input.value.trim()) {
          add({ title: input.value.trim() });
          input.value = "";
        }
      });
      const head = make(doc, "div", { className: "tm-head" }, input,
        make(doc, "button", { className: "tm-btn tm-collapse", textContent: "⊟", title: "Tout replier",
          onclick: () => send({ type: "collapse" }) }),
        make(doc, "button", { className: "tm-btn tm-report", textContent: "📄", title: "Rapport des tâches",
          onclick: () => send({ type: "report" }) }),
        make(doc, "button", { className: "tm-btn", textContent: "⚙", title: "Réglages",
          onclick: () => send({ type: "settings" }) }));
      const views = make(doc, "div", { className: "tm-head tm-views" });
      const banner = make(doc, "button", { className: "tm-banner", hidden: true,
        onclick: () => {
          toggleFilter(win, state.filter);
        } });
      const wide = mailOptions(win);
      wide.hidden = true;
      wide.append(make(doc, "div", { className: "tm-scope-error", hidden: true }));
      const title = make(doc, "div", { className: "tm-heading tm-row" }, make(doc,"span", {className:"tm-title",textContent:"Tâches & Mails"}),
        make(doc,"button",{className:"tm-btn",textContent:"⚙",title:"Réglages",onclick:()=>send({type:"settings"})}));
      const tabs = make(doc,"div",{className:"tm-tabs"});
      for (const [tab,label] of [["tasks","Tâches"],["projects","Projets"],["planning","Planning"]]) {
        const b=make(doc,"button",{className:"tm-tab",textContent:label,onclick:()=>{state.tab=tab; render(win);}});
        b.dataset.tab=tab; tabs.append(b);
      }
      const list = make(doc, "div", { className: "tm-list" });
      // Déposer dans le vide ou sur la barre du haut crée une nouvelle tâche.
      dropZone(head, mails => add({ mails }));
      dropZone(list, mails => { if (!state.tab || state.tab === "tasks") add({ mails }); });
      const filterText = make(doc, "input", { type: "search", placeholder: "Filtrer les tâches…",
        className: "tm-search", value: search,
        oninput: e => {
          search = e.target.value;
          [...panes.keys()].forEach(render);
        } });
      const warning = make(doc, "button", { className: "tm-btn tm-warning", hidden: true,
        textContent: "⚠ Sauvegarde automatique en échec", onclick: () => send({ type: "settings" }) });
      pane.append(title, tabs, head, warning, views, filterText, banner, wide, list);
      // Le panneau suit le dossier et la sélection ; le filtre reste actif d'un dossier à l'autre.
      win.addEventListener("folderURIChanged", () => win.setTimeout(() => {
        if (!panes.has(win)) {
          return;
        }
        if (state.filter) {
          applyFilter(win);
        }
        render(win);
      }, 300), { signal });
      // Une sélection de dossier quitte la vue élargie sans changer d'onglet.
      // Le clic sur le dossier déjà sélectionné est aussi pris en charge.
      const returnToSelected = uri => {
        if (uri && state.conversation && !state.transitioning) { state.filter=""; leaveConversations(win, null, uri); }
      };
      win.folderTree?.addEventListener("select", () => {
        const uri = win.folderTree.selectedRow?.uri;
        if (uri !== state.conversation?.folder?.URI) returnToSelected(uri);
      }, { signal });
      win.folderTree?.addEventListener("click", e => {
        if (e.button === 0 && !e.target.closest(".twisty")) returnToSelected(e.target.closest("li")?.uri);
      }, { signal });
      const tree = win.threadTree || doc.getElementById("threadTree");
      const recolor = () => {
        if (state.colorScheduled || !win.requestAnimationFrame) return;
        state.colorScheduled = true;
        win.requestAnimationFrame(() => {
          state.colorScheduled = false;
          if (panes.has(win)) colorRows(win);
        });
      };
      tree?.addEventListener("scroll", recolor, { signal, capture: true });
      if (tree && win.MutationObserver) {
        const observer = new win.MutationObserver(recolor);
        observer.observe(tree, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-index", "index", "aria-rowindex"] });
        signal.addEventListener("abort", () => observer.disconnect(), { once: true });
      }
      win.threadTree?.addEventListener("select", () => {
        if (pref("view", "all") === "sel") {
          render(win);
        }
      }, { signal });
      // Les raccourcis clavier de Thunderbird ne doivent pas agir pendant la saisie.
      for (const type of ["keydown", "keypress"]) {
        pane.addEventListener(type, e => e.stopPropagation());
      }
      const release = () => {
        win.clearTimeout(state.pressed);
        state.pressed = 0;
        if (state.pending && panes.has(win)) {
          state.pending = false;
          render(win);
        }
      };
      // Le délai sert de secours si le relâchement n'arrive pas (menu ouvert, glisser-déposer).
      pane.addEventListener("pointerdown", () => {
        win.clearTimeout(state.pressed);
        state.pressed = win.setTimeout(release, 700);
      }, true);
      win.addEventListener("pointerup", () => state.pressed && win.setTimeout(release, 0), { capture: true, signal });
      folderPane.append(split, pane);
      panes.set(win, state);
      win.addEventListener("unload", () => panes.delete(win), { once: true, signal });
      render(win);
    }

    // Équipe les onglets courrier, y compris ceux ouverts plus tard.
    function scan() {
      syncCalendarLinks();
      for (const main of Services.wm.getEnumerator("mail:3pane")) {
        for (const tab of main.gTabmail?.tabInfo || []) {
          const win = tab.mode.name === "mail3PaneTab" ? tab.chromeBrowser?.contentWindow : null;
          if (win?.document.readyState === "complete") {
            try {
              inject(win);
              refreshColors(win);
            } catch (error) {
              console.error("Tâches et mails : panneau", error);
            }
          }
        }
      }
    }

    this.cleanup = () => {
      timer?.cancel();
      if (colorJob) colorJob.stopped = true;
      colorCache.clear();
      for (const pending of pendingOptions.values()) pending.win.clearTimeout(pending.timer);
      pendingOptions.clear();
      if (mfnListener) {
        MailServices.mfn.removeListener(mfnListener);
      }
      try {
        columns?.removeCustomColumn(COLUMN);
      } catch (error) {
        console.error("Tâches et mails : colonne", error);
      }
      for (const [win, state] of panes) {
        // Une fenêtre en échec ne doit pas empêcher de nettoyer les autres.
        try {
          state.listeners.abort();
          const tree = win.threadTree || win.document.getElementById("threadTree");
          for (const row of tree?.querySelectorAll?.("[data-tm-colored]") || []) {
            row.removeAttribute("data-tm-colored");
            row.style.removeProperty("--tm-mail-color");
          }
          state.filter = "";
          if (state.conversation) leaveConversations(win);
          else applyFilter(win);
          removePanel(win.document);
        } catch (error) {
          console.error("Tâches et mails : nettoyage", error);
        }
      }
      panes.clear();
    };

    return {
      taskPane: {
        async show(newTasks, newSettings) {
          // Copie dans ce contexte pour ne pas dépendre de celui de l'arrière-plan.
          records = JSON.parse(JSON.stringify(newTasks));
          tasks = records;
          for (const [key, pending] of pendingOptions) {
            const task = tasks.find(t => t.id === pending.id);
            if (!task || task[pending.field] === pending.value || Date.now() > pending.until) {
              pending.win.clearTimeout(pending.timer);
              pendingOptions.delete(key);
            } else task[pending.field] = pending.value;
          }
          tasks = Store.filterRecords(records);
          for (const [id,key] of missingCalendarEvents) if (!records.some(r=>r.id===id&&identityKey(r)===key)) missingCalendarEvents.delete(id);
          for (const id of colorCache.keys()) if (!tasks.some(t => t.id === id && t.colorMails)) colorCache.delete(id);
          settings = JSON.parse(JSON.stringify(newSettings));
          if (!timer) {
            try {
              addExtras();
            } catch (error) {
              console.error("Tâches et mails : filtre ou suivi des déplacements indisponible", error);
            }
            timer = Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
            timer.initWithCallback(scan, 1000, Ci.nsITimer.TYPE_REPEATING_SLACK);
          }
          scan();
          try {
            columns?.refreshCustomColumn(COLUMN);
          } catch (error) {
            console.error("Tâches et mails : colonne", error);
          }
          for (const [win, state] of [...panes]) {
            if (state.conversation && !tasks.some(t => t.id === state.filter)) {
              state.filter = "";
              leaveConversations(win);
              continue;
            }
            if (state.conversation) {
              const filtered = tasks.find(t => t.id === state.filter);
              if (filtered && state.conversation.key !== scopeKey(filtered)) {
                showConversations(win, Store.scope(filtered.scope));
              }
            }
            if (state.filter) {
              // Tâche supprimée : sans cela, la liste des mails resterait vide.
              if (!tasks.some(t => t.id === state.filter)) {
                state.filter = "";
                state.error = "";
              }
              applyFilter(win);
            }
            render(win);
            refreshColors(win);
          }
        },
        async chooseFolder(title) {
          const win = Services.wm.getMostRecentWindow("mail:3pane");
          const picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
          picker.init(win.browsingContext, title, Ci.nsIFilePicker.modeGetFolder);
          const result = await new Promise(resolve => picker.open(resolve));
          return result === Ci.nsIFilePicker.returnOK ? picker.file.path : null;
        },
        async writeBackup(folder, file, text, keep) {
          const match = /^taches-mails-\d{4}-\d\d-\d\d-([a-z0-9]{4})(-avant-restauration-\d{6})?\.json$/.exec(file);
          const { ExtensionError } = ExtensionUtils;
          if (!match) {
            throw new ExtensionError("Nom de sauvegarde invalide");
          }
          // Le dossier n'est jamais créé : un disque débranché doit se voir, pas être remplacé.
          if (!(await IOUtils.exists(folder))) {
            throw new ExtensionError(`Dossier introuvable : ${folder}`);
          }
          const path = PathUtils.join(folder, file);
          try {
            // Écrit à côté puis renomme : une coupure ne laisse pas de fichier à moitié écrit.
            await IOUtils.writeUTF8(path, text, { tmpPath: `${path}.tmp`, flush: true });
          } catch (error) {
            console.error("Tâches et mails : sauvegarde", error);
            throw new ExtensionError(`Écriture impossible dans ${folder}`);
          }
          // Ne supprime que les plus anciens fichiers de cette installation.
          try {
            const own = new RegExp(`^taches-mails-\\d{4}-\\d\\d-\\d\\d-${match[1]}(-avant-restauration-\\d{6})?\\.json$`);
            const files = (await IOUtils.getChildren(folder)).filter(p => own.test(PathUtils.filename(p))).sort();
            for (const old of files.slice(0, Math.max(0, files.length - Math.max(3, keep)))) {
              await IOUtils.remove(old);
            }
          } catch (error) {
            console.error("Tâches et mails : anciennes sauvegardes", error);
          }
        },
        onAction: new ExtensionCommon.EventManager({
          context,
          name: "taskPane.onAction",
          register: handler => {
            fire = handler;
            return () => {
              fire = null;
            };
          },
        }).api(),
      },
    };
  }

  onShutdown(isAppShutdown) {
    if (isAppShutdown) {
      return;
    }
    this.cleanup?.();
    Services.obs.notifyObservers(null, "startupcache-invalidate");
  }
};
